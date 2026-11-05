"""Terrain-aware crawl gait, tuned by CEM; not a hardware controller.

Uses the known simulation height map and analytic inverse kinematics. The
MuJoCo joints, servo gains, torque limits and robot mass remain unchanged.
"""
import math
import numpy as np


NAMES = ('speed_m_s', 'swing_seconds', 'body_height_m', 'clearance_m',
         'foot_spread', 'pitch_gain', 'body_lead_m', 'foreaft_bias_m',
         'rise_anticipation', 'hip_offset_rad', 'knee_offset_rad', 'swing_outward_m')
MEAN = np.array([.045, .65, .32, .055, .95, 1., .045, .015, .7, .03, 0., .13])
SCALE = np.array([.02, .18, .04, .025, .12, .25, .02, .035, .2, .08, .1, .05])
LOW = np.array([.012, .25, .22, .025, .7, .35, .012, -.08, 0., -.12, -.18, 0.])
HIGH = np.array([.10, 1.2, .38, .14, 1.18, 1.4, .10, .10, 1., .20, .20, .23])


def smooth(x):
    x = max(0., min(1., x))
    return x*x*(3.-2.*x)


def inverse_kinematics(points, legs, hip_travel=.9, knee_travel=.8):
    """Feet in torso coordinates -> the CAD's yaw/hip/knee coordinates."""
    result = np.zeros(18)
    l1, l2 = math.hypot(.175, .041), math.hypot(.147, -.263)
    phi1, phi2 = math.atan2(.041, .175), math.atan2(-.263, .147)
    for i, (ax, ay, home, _) in enumerate(legs):
        dx, dy = points[i, 0]-ax, points[i, 1]-ay
        yaw = (math.atan2(dy, dx)-home+math.pi) % (2*math.pi)-math.pi
        r, z = math.hypot(dx, dy)-.060, points[i, 2]-.005
        cosine = (r*r+z*z-l1*l1-l2*l2)/(2*l1*l2)
        elbow = -math.acos(max(-1., min(1., cosine)))
        alpha = math.atan2(z, r)-math.atan2(l2*math.sin(elbow), l1+l2*math.cos(elbow))
        result[3*i:3*i+3] = (max(-.9, min(.9, yaw)),
                              max(-hip_travel, min(hip_travel, phi1-alpha)),
                              max(-knee_travel, min(knee_travel, phi2-phi1-elbow)))
    return result


class TerrainGait:
    ORDER = (0, 3, 1, 4, 2, 5)

    def __init__(self, env, params, legs):
        self.env, self.p, self.legs = env, params, legs
        self.feet = env.data.geom_xpos[env.foot_ids].copy()
        self.home = self.feet[:, :2]-env.data.qpos[:2]
        self.home[:, 1] *= params[4]
        self.reference_x = float(env.data.qpos[0])
        self.reference_z = float(env.data.qpos[2])
        self.pitch = 0.
        self.slot = -1
        self.start = self.feet[0].copy()
        self.target = self.start.copy()
        self.last_t = 0.
        self.placed_levels = np.zeros(6, dtype=int)
        self.active = None
        self.jacobian = np.zeros((3, env.model.nv))

    def height(self, x, y=0.):
        if x < 0 or abs(y) > 1.2:
            return -.02
        end = self.env.steps*self.env.tread + self.env.landing
        if x >= end:
            return -.02
        return min(self.env.steps, int(x/self.env.tread)+1)*self.env.rise

    def control(self, t):
        p = self.p
        dt = max(.003, t-self.last_t)
        self.last_t = t
        if t < 1.2:
            return self.pose_control(self.feet, dt)
        t -= 1.2
        # A short lead supplies stance motion without winding up against a riser.
        self.reference_x = min(self.reference_x+p[0]*dt, float(self.env.data.qpos[0])+p[6])
        slot = int(t/p[1])
        active = self.ORDER[slot % 6]
        self.active = active
        if slot != self.slot:
            if self.slot >= 0:
                old_active = self.ORDER[self.slot % 6]
                self.feet[old_active] = self.target.copy()
                self.placed_levels[old_active] = max(0, round((self.target[2]-.032)/self.env.rise))
            self.slot = slot
            self.start = self.feet[active].copy()
            target_x = self.reference_x+self.home[active, 0]+p[0]*p[1]*3+p[7]
            # Placement margins scale with tread: they were hand-tuned on a
            # 0.30 m tread (half-tread lookahead, 65 mm edge margin, one-tread step).
            tread = self.env.tread
            # Hook feet override the margin: hanging the toe over the slab
            # edge is the whole point, so they may sit within 12 mm of it.
            margin = getattr(self.env, 'edge_margin', None)
            if margin is None:
                margin = .065*tread/.30
            # Lookahead for level assignment must not shrink below the rear
            # leg's home offset (~0.13 m) or it keeps the hind feet on the ground.
            lookahead = max(tread/2, .15)
            target_x = min(target_x, self.start[0]+tread)
            if target_x >= -lookahead:
                level = min(self.env.steps-1, max(0, int((target_x+lookahead)/tread)))
                edge = level*tread
                if target_x < edge+margin:
                    target_x = edge+margin
            # Do not request a leap over two vertical risers.
            old_level = max(0, round((self.start[2]-.032)/self.env.rise))
            if self.height(target_x) > (old_level+1)*self.env.rise+1e-6:
                target_x = (old_level+1)*tread-margin
            # Front feet wait for the middle pair; the middle pair waits for
            # the rear pair. This prevents front legs climbing out of reach
            # while the hind legs are still on the ground.
            followers = (1, 4) if active in (0, 3) else (2, 5) if active in (1, 4) else (0, 3)
            allowed_level = 1+int(np.min(self.placed_levels[list(followers)]))
            if self.height(target_x) > allowed_level*self.env.rise+1e-6:
                target_x = allowed_level*tread-margin
            self.target = np.array([target_x, self.home[active, 1],
                                    self.height(target_x, self.home[active, 1])+getattr(self.env, 'foot_clearance', .032)])
        u = (t/p[1]) % 1.
        foot = self.start.copy()
        xy_progress = smooth((u-.28)/.44)
        foot[:2] = self.start[:2]+xy_progress*(self.target[:2]-self.start[:2])
        # With these hip limits a high vertical lift at the home radius is
        # unreachable. Sweep outwards first, then retract over the tread.
        if self.target[2] > self.start[2]+.05:
            foot[1] += math.copysign(p[11]*(1.-xy_progress)*math.sin(math.pi*u), foot[1])
        peak = max(self.start[2], self.target[2])+p[3]
        if u < .3:
            foot[2] = self.start[2]+smooth(u/.3)*(peak-self.start[2])
        elif u > .72:
            foot[2] = peak+smooth((u-.72)/.28)*(self.target[2]-peak)
        else:
            foot[2] = peak
        self.feet[active] = foot
        # Anticipate the next support height, and pitch along the support plane.
        supports = self.feet.copy()
        supports[active, 2] = self.start[2]+p[8]*(self.target[2]-self.start[2])
        control = self.pose_control(supports, dt)
        # Save the fully placed foot when the next slot starts.
        if u > .97:
            self.feet[active] = self.target.copy()
        return control

    def pose_control(self, supports, dt):
        p = self.p
        heights = supports[:, 2]-.032
        x = supports[:, 0]-np.mean(supports[:, 0])
        slope = float(x @ (heights-np.mean(heights)) / max(1e-5, x @ x))
        desired_pitch = max(-getattr(self.env, 'pitch_limit', .72), min(.15, -math.atan(slope)*p[5]))
        desired_z = float(np.mean(heights))+p[2]
        # Keep the low stance legs within their link reach until they
        # have followed onto the next tread. This changes only the IK target.
        desired_z = min(desired_z, float(np.min(heights))+getattr(self.env, 'low_reach_cap', .40))
        blend = 1-math.exp(-dt/.3)
        self.reference_z += blend*(desired_z-self.reference_z)
        self.pitch += blend*(desired_pitch-self.pitch)
        c, s = math.cos(self.pitch), math.sin(self.pitch)
        rotation = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        relative = (self.feet-np.array([self.reference_x, 0., self.reference_z])) @ rotation
        control = inverse_kinematics(relative, self.legs, *getattr(self.env, 'travel', (.9, .8)))
        control[1::3] = np.clip(control[1::3]+p[9], -.9, .9)
        control[2::3] = np.clip(control[2::3]+p[10], -.8, .8)
        # Compensate the load through the existing position servo's setpoint.
        # This supplies only joint effort, through the existing 6/15 Nm limits.
        import mujoco
        d, m = self.env.data, self.env.model
        stance = [i for i in range(6) if i != self.active]
        force = np.array([0., 0., float(m.body_mass.sum())*9.81/len(stance)])
        for i in stance:
            self.jacobian[:] = 0.
            mujoco.mj_jac(m, d, self.jacobian, None,
                          d.geom_xpos[self.env.foot_ids[i]], int(m.geom_bodyid[self.env.foot_ids[i]]))
            indices = self.env.qvel[3*i:3*i+3]
            torque = -self.jacobian[:, indices].T @ force
            control[3*i:3*i+3] += torque/30.
        control = np.clip(control, -.9, .9)
        return control
