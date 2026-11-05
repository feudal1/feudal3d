"""Screen morphology / known-policy combinations before local gait optimization."""
import json,itertools
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from train_stairs import StairEnv, LOWER

def trial(spec):
    policy,upper,lower,mode,rear,height_scale=spec
    result=json.loads(Path(policy).read_text(encoding='utf-8'))
    p=np.array(result['parameters'])
    p[2]*=height_scale
    env=StairEnv(.18,.25,3,120,landing=.6,upper_length=upper,lower_length=lower,travel=(1.3,1.4),low_reach_cap=.8,pitch_limit=1.05,open_risers=True,summit_gait=mode>0,contact_gait=mode==2,rear_home_scale=rear)
    try:
        score,info=env.rollout(p,True)
        return dict(score=score,info=info,parameters=p.tolist(),policy=policy,upper=upper,lower=lower,mode=mode,rear=rear,height_scale=height_scale)
    finally:env.close()

if __name__=='__main__':
    policies=[str(Path('E:/code/feudal3d/simulation/hexapod/runs')/n) for n in ('curriculum-r15-s1306-20261104.json','curriculum-r20-s1307-20261104.json','curriculum-r235-s1312-20261104.json','curriculum-r25-land60-50s-s1320-20261104.json')]
    specs=[(p,u,l,m,r,h) for p,(u,l,h),(m,r) in itertools.product(policies,[(.19,.32,1),(.22,.38,1.15),(.26,.45,1.4)],[(0,1),(1,.7),(2,1),(2,.7)])]
    output=Path(__file__).parent/'runs/morphology-screen.json'
    rows=[]
    with ProcessPoolExecutor(max_workers=8) as pool:
        for row in pool.map(trial,specs):
            rows.append(row);output.write_text(json.dumps(sorted(rows,key=lambda x:x['score'],reverse=True),indent=2),encoding='utf-8')
            print(row['upper'],row['lower'],row['mode'],row['rear'],Path(row['policy']).stem,'score',round(row['score'],2),row['info'],flush=True)
