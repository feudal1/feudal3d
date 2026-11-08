"""Physical telescopic-leg alternative. 18 linear axes; NOT the CAD servo robot.

Same 250/180 mm open stairs and 600 mm landing. Contacts move a free torso;
only force-limited position actuators act on joints. No body forces/teleports.
"""
import json, math
from pathlib import Path
import mujoco as mj
import numpy as np

ROOT=Path(__file__).parent
AXES=np.array([[.12,-.16],[0,-.16],[-.12,-.16],[.12,.16],[0,.16],[-.12,.16]])
ORDER=(0,3,1,4,2,5)

def xml():
    terrain=''.join(f'<geom name="step{i}" type="box" pos="{i*.18+(.18+(.6 if i==2 else 0))/2} 0 {(i+1)*.25-.01}" size="{(.18+(.6 if i==2 else 0))/2} 1.2 .01"/>' for i in range(3))
    legs=[];acts=[]
    for i,(x,y) in enumerate(AXES):
        legs.append(f'''<body pos="{x} {y} 0"><joint name="x{i}" type="slide" axis="1 0 0" range="-.28 .28"/><geom type="box" size=".025 .025 .025" mass=".12" contype="0" conaffinity="0"/>
        <body><joint name="y{i}" type="slide" axis="0 1 0" range="-.12 .12"/><geom type="box" size=".02 .02 .02" mass=".08" contype="0" conaffinity="0"/>
        <body><joint name="z{i}" type="slide" axis="0 0 1" range="-.65 -.05"/><geom name="foot{i}" type="sphere" size=".025" mass=".20" friction="1.1 .02 .002"/></body></body></body>''')
        for a in 'xyz':acts.append(f'<position joint="{a}{i}" kp="3000" kv="90" forcerange="-180 180"/>')
    return f'''<mujoco><compiler angle="radian"/><option timestep=".002" integrator="implicitfast"/><default><joint damping="2" armature=".01"/><geom solref=".008 1" friction="1.1 .02 .002"/></default><worldbody><light pos="0 -2 4"/><geom name="ground" type="plane" size="20 5 .1" pos="0 0 -.02"/>{terrain}<body name="torso" pos="-.42 0 .35"><freejoint/><geom name="chassis" type="box" size=".16 .10 .035" mass="4.2"/>{''.join(legs)}</body></worldbody><actuator>{''.join(acts)}</actuator></mujoco>'''

def height(x):
    return -.02 if x<0 else min(3,int(x/.18)+1)*.25

class Telescopic:
    def __init__(self,speed=.10,swing=3.,clearance=.07,body_height=.34):
        self.m=mj.MjModel.from_xml_string(xml());self.d=mj.MjData(self.m)
        self.speed,self.swing,self.clearance,self.body_height=speed,swing,clearance,body_height
        self.feet=np.column_stack((AXES[:,0]-.42,AXES[:,1],np.full(6,.005)))
        self.ref=np.array([-.42,0,.35]);self.slot=-1;self.target=None;self.start=None
        self.q=[self.m.joint(f'{a}{i}').qposadr[0] for i in range(6) for a in 'xyz']
        self.d.qpos[self.q]=np.tile([0,0,-.345],6);mj.mj_forward(self.m,self.d)
        self.footids=np.array([self.m.geom(f'foot{i}').id for i in range(6)])
        self.max_level=0;self.max_x=-.42;self.hold=0.;self.success=False
    def support(self):
        out={}
        for k,c in enumerate(self.d.contact):
            names=[self.m.geom(int(g)).name for g in (c.geom1,c.geom2)]
            step=next((n for n in names if n and n.startswith('step')),None)
            foot=next((n for n in names if n and n.startswith('foot')),None)
            if step and foot and abs(c.frame[2])>.9 and abs(c.pos[2]-(int(step[4:])+1)*.25)<.012:
                f=np.zeros(6);mj.mj_contactForce(self.m,self.d,k,f)
                if f[0]>1:out[int(foot[4:])]=int(step[4:])+1
        return out
    def control(self,t):
        if t<1:return self.commands(self.feet)
        slot=int((t-1)/self.swing);active=ORDER[slot%6];u=((t-1)/self.swing)%1
        if slot!=self.slot:
            if self.slot>=0:self.feet[ORDER[self.slot%6]]=self.target
            self.slot=slot;self.start=self.feet[active].copy()
            # Small strides, one riser at a time, with slab-edge clearance.
            target_x=self.start[0]+self.speed*self.swing*6
            old=max(0,round((self.start[2]-.025)/.25))
            min_level=max(0,round((np.min(self.feet[:,2])-.025)/.25))
            target_x=min(target_x,(min_level+1)*.18-.045, .98)
            if target_x>=-.10:
                level=min(2,min_level,max(0,int((target_x+.10)/.18)))
                target_x=level*.18+.09+AXES[active,0]*.375
            self.target=np.array([target_x,AXES[active,1],height(target_x)+.025])
        u=np.clip((u-.25)/.65,0.,1.)
        s=lambda v:(lambda w:w*w*(3-2*w))(np.clip(v,0,1))
        xy=s((u-.3)/.4);foot=self.start+(self.target-self.start)*xy
        peak=max(self.start[2],self.target[2])+self.clearance
        foot[2]=self.start[2]+s(u/.3)*(peak-self.start[2]) if u<.3 else peak+s((u-.7)/.3)*(self.target[2]-peak) if u>.7 else peak
        self.feet[active]=foot
        stance=[i for i in range(6) if i!=active]
        desired_x=float(np.mean(self.feet[stance,0]))
        desired_y=float(np.mean(self.feet[stance,1]))
        desired_z=max(float(np.max(self.feet[stance,2]))+.24,float(np.min(self.feet[stance,2]))+self.body_height)
        desired_z=min(desired_z,float(np.min(self.feet[stance,2]))+.59)
        self.ref+=(1-math.exp(-.002/.12))*(np.array([desired_x,desired_y,desired_z])-self.ref)
        return self.commands(self.feet)
    def commands(self,feet):
        # Desired world feet relative to a level torso at ref. Physical foot
        # contacts react against servo forces and determine actual torso motion.
        q=np.zeros((6,3));q[:,:2]=feet[:,:2]-self.ref[:2]-AXES;q[:,2]=feet[:,2]-self.ref[2]
        q += (self.d.qpos[:3]-self.ref)*1.5
        rot=np.empty(9);mj.mju_quat2Mat(rot,self.d.qpos[3:7]);rot=rot.reshape(3,3)
        pitch=math.asin(float(np.clip(-rot[2,0],-1,1)))
        roll=math.atan2(rot[2,1],rot[2,2])
        stance=[i for i in range(6) if self.slot<0 or i!=ORDER[self.slot%6]]
        center=np.mean(self.d.geom_xpos[self.footids[stance],:2],axis=0)
        levers=self.d.geom_xpos[self.footids[stance],:2]-center
        moment=np.array([-80*roll-12*self.d.qvel[3],-80*pitch-12*self.d.qvel[4]])
        for j,i in enumerate(stance):
            fz=self.m.body_mass.sum()*9.81/len(stance)
            fz+=moment[0]*levers[j,1]/max(.005,float(levers[:,1]@levers[:,1]))
            fz-=moment[1]*levers[j,0]/max(.005,float(levers[:,0]@levers[:,0]))
            q[i,2]-=np.clip(fz,0,160)/3000
        q[:,0]=np.clip(q[:,0],-.28,.28);q[:,1]=np.clip(q[:,1],-.12,.12);q[:,2]=np.clip(q[:,2],-.65,-.05)
        return q.ravel()
    def run(self,seconds=120):
        for k in range(round(seconds/.002)):
            self.d.ctrl[:]=self.control(k*.002);mj.mj_step(self.m,self.d)
            if k%15==0:
                support=self.support();feet=self.d.geom_xpos[self.footids];self.max_x=max(self.max_x,float(self.d.qpos[0]))
                self.max_level=max(self.max_level,max(support.values(),default=0))
                ok=len(support)==6 and min(support.values())==3 and np.min(feet[:,0])>.40 and np.max(feet[:,0])<1.10
                self.hold=self.hold+.03 if ok else 0
                if self.hold>=3:self.success=True;break
            rot=np.empty(9);mj.mju_quat2Mat(rot,self.d.qpos[3:7])
            if self.d.qpos[2]<.1 or rot[8]<.6:break
        return dict(success=self.success,seconds=round(k*.002,2),base=self.d.qpos[:3].tolist(),max_base_x=self.max_x,max_contact_level=self.max_level,top_hold_s=self.hold,support=self.support(),mass_kg=float(self.m.body_mass.sum()),linear_force_peak_limit_N=180,architecture='18 linear axes; independent redesign, not CAD rotary-servo robot')

if __name__=='__main__':
    rows=[]
    for speed in (.012,.018,.025):
        e=Telescopic(speed=speed);row=e.run(180);row['speed']=speed;rows.append(row);print(row,flush=True)
        (ROOT/'runs/telescopic-screen.json').write_text(json.dumps(rows,indent=2))
