"""24-axis design experiment: existing rotary joints plus 6 lower-leg slides.
Physical force-limited telescopes, no attachment constraints or external forces.
"""
import json, math, re
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import mujoco
import numpy as np
import train_stairs as ts
import terrain_gait as tg

ROOT=Path(__file__).parent
_ORIGINAL_XML=ts.xml_model
_ORIGINAL_IK=tg.inverse_kinematics
_ORIGINAL_POSE=tg.TerrainGait.pose_control
EXTENSION=np.zeros(6)


def adaptive_xml(*args,**kwargs):
    xml=_ORIGINAL_XML(*args,**kwargs)
    for i in range(6):
        pattern=rf'<geom name="foot{i}"[^>]*/>'
        old=re.search(pattern,xml).group()
        pos=re.search(r'pos="([^"]+)"',old).group(1)
        foot=re.sub(r'pos="[^"]+"','pos="0 0 0"',old)
        xml=re.sub(pattern,f'<body name="telescope{i}" pos="{pos}"><joint name="extension{i}" type="slide" axis="{ts.LOWER_HORIZONTAL/ts.LOWER} 0 {ts.LOWER_VERTICAL/ts.LOWER}" range="0 .18" damping="8" armature=".015"/>{foot}</body>',xml)
    actuators=''.join(f'<position name="extend{i}" joint="extension{i}" kp="2000" kv="70" ctrlrange="0 .18" forcerange="-160 160"/>' for i in range(6))
    return xml.replace('</actuator>',actuators+'</actuator>')


def adaptive_ik(points,legs,hip_travel=.9,knee_travel=.8,upper_length=.175,lower_length=ts.LOWER,horizontal_scale=1.):
    global EXTENSION
    lengths=[]
    for i,(ax,ay,home,side) in enumerate(legs):
        radius=math.hypot(points[i,0]-ax,points[i,1]-ay)-.060*horizontal_scale
        distance=math.hypot(radius,points[i,2]-.005)
        lengths.append(np.clip(distance-math.hypot(upper_length*horizontal_scale,.041)-lower_length+.045,0.,.18))
    blend=tg.smooth((float(ENV.data.qpos[0])-.10)/.18)
    EXTENSION=np.array(lengths)*blend
    result=np.zeros(18)
    for i,(ax,ay,home,side) in enumerate(legs):
        l1=math.hypot(upper_length,.041);l2=lower_length+EXTENSION[i]
        phi1,phi2=math.atan2(.041,upper_length),math.atan2(ts.LOWER_VERTICAL,ts.LOWER_HORIZONTAL)
        dx,dy=points[i,0]-ax,points[i,1]-ay
        yaw=(math.atan2(dy,dx)-home+math.pi)%(2*math.pi)-math.pi
        r,z=math.hypot(dx,dy)-.060,points[i,2]-.005
        elbow=-math.acos(np.clip((r*r+z*z-l1*l1-l2*l2)/(2*l1*l2),-1.,1.))
        alpha=math.atan2(z,r)-math.atan2(l2*math.sin(elbow),l1+l2*math.cos(elbow))
        result[3*i:3*i+3]=[np.clip(yaw,-.9,.9),np.clip(phi1-alpha,-hip_travel,hip_travel),np.clip(phi2-phi1-elbow,-knee_travel,knee_travel)]
    return result


def adaptive_pose(self,supports,dt):
    base=_ORIGINAL_POSE(self,supports,dt)
    return np.concatenate((base,EXTENSION.copy()))


def install():
    ts.xml_model=adaptive_xml
    tg.inverse_kinematics=adaptive_ik
    tg.TerrainGait.pose_control=adaptive_pose


def init(seconds):
    global ENV
    install()
    ENV=ts.StairEnv(.18,.25,3,seconds,landing=.6,efforts=(6,25,25),travel=(1.5,2.2),low_reach_cap=.5,pitch_limit=1.05,open_risers=True,contact_gait=True)


def trial(params):
    score,info=ENV.rollout(params,True)
    return score,params,info


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser();parser.add_argument('--policy');parser.add_argument('--generations',type=int,default=40);parser.add_argument('--seconds',type=float,default=180);args=parser.parse_args()
    source=Path(args.policy or ROOT/'runs/summit-contact-1423.json')
    p=json.loads(source.read_text())
    mean=np.array(p['parameters']+tg.STAGE_DEFAULT[len(p['parameters'])-12:].tolist())
    mean[12]=.08;mean[21]=.08;mean[22]=1.3;mean[23]=1.8;mean[26]=.8
    rng=np.random.default_rng(1500);scale=tg.STAGE_SCALE.copy();scale[:12]=0
    best=None;rows=[]
    with ProcessPoolExecutor(max_workers=10,initializer=init,initargs=(args.seconds,)) as pool:
        for generation in range(args.generations):
            candidates=np.clip(mean+rng.normal(size=(32,len(mean)))*scale,tg.STAGE_LOW,tg.STAGE_HIGH)
            candidates[:,:12]=mean[:12]
            candidates[0]=best[1] if best else mean
            outcomes=list(pool.map(trial,candidates));outcomes.sort(key=lambda x:x[0],reverse=True)
            if best is None or outcomes[0][0]>best[0]:best=outcomes[0]
            elite=np.array([x[1] for x in outcomes[:6]])
            mean=elite.mean(axis=0);scale=np.maximum(.6*scale+.4*elite.std(axis=0),tg.STAGE_SCALE*.15);scale[:12]=0
            row=dict(generation=generation+1,score=best[0],**best[2]);rows.append(row)
            result=dict(architecture='24 axes: 18 rotary joints + 6 force-limited .18m lower-leg telescopes',parameters=best[1].tolist(),info=best[2],history=rows,efforts_Nm=[6,25,25],extension_force_limit_N=160,extension_stroke_m=.18,terrain=dict(rise=.25,tread=.18,steps=3,landing=.6,open_risers=True),success=best[2]['success'])
            (ROOT/'runs/adaptive-lower-policy.json').write_text(json.dumps(result,indent=2))
            print(row,flush=True)
            if best[2]['success']:break
