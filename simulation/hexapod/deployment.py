"""Offline sim-to-servo target conversion. No serial port or hardware writes.
The real driver must add measured-state feedback, watchdog and board-specific protocol.
"""
import argparse
import json
import math
from pathlib import Path
from locomotion import model_hash


def servo_targets(robot, angles, calibration, previous=None, dt=.02):
    if not robot.get('calibrated') or not calibration.get('verified'):
        raise ValueError('Measured robot model and verified joint calibration are required')
    if len(angles)!=18 or not all(math.isfinite(float(q)) for q in angles):
        raise ValueError('18 finite joint angles required')
    required=('jointIds','zeroTicks','direction','ticksPerRad','minTicks','maxTicks')
    if any(len(calibration.get(name,[]))!=18 for name in required): raise ValueError('incomplete calibration')
    if len(set(calibration['jointIds']))!=18: raise ValueError('servo IDs must be unique')
    if not math.isfinite(dt) or not 0<dt<=.1: raise ValueError('invalid control interval')
    if previous is not None and (len(previous)!=18 or not all(math.isfinite(float(q)) for q in previous)): raise ValueError('invalid previous joint state')
    rows=[]
    for i,q in enumerate(angles):
        values=[calibration[name][i] for name in required]
        if any(v is None or not math.isfinite(float(v)) for v in values): raise ValueError('unmeasured calibration value')
        servo,zero,direction,scale,minimum,maximum=values
        if direction not in (-1,1) or scale<=0 or minimum>=maximum: raise ValueError('invalid joint calibration')
        lo,hi=robot['actuators']['limitsRad'][i%3]
        if not lo<=q<=hi: raise ValueError(f'joint {i} outside measured angular limit')
        if previous is not None and abs(q-previous[i])>robot['actuators']['maxSpeedRadS'][i%3]*dt+1e-9:
            raise ValueError(f'joint {i} exceeds calibrated speed')
        ticks=round(zero+direction*scale*q)
        if not minimum<=ticks<=maximum: raise ValueError(f'joint {i} outside servo tick limits')
        rows.append({'id':int(servo),'positionTicks':ticks,'durationMs':round(dt*1000)})
    return rows


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--trajectory',required=True,help='JSONL with time, modelHash, targets[18]')
    p.add_argument('--model',required=True,help='measured robot.json; do not mark estimates calibrated')
    p.add_argument('--calibration',required=True);p.add_argument('--output',required=True)
    a=p.parse_args();robot=json.loads(Path(a.model).read_text(encoding='utf-8'))
    calibration=json.loads(Path(a.calibration).read_text(encoding='utf-8'));previous=None;last=None;rows=[]
    for line in Path(a.trajectory).read_text(encoding='utf-8').splitlines():
        frame=json.loads(line)
        if frame['modelHash']!=model_hash(robot): raise ValueError('trajectory model mismatch; retrain with measured model')
        dt=.02 if last is None else frame['time']-last
        targets=servo_targets(robot,frame['targets'],calibration,previous,dt)
        rows.append(json.dumps({'time':frame['time'],'targets':targets,'dryRun':True}))
        previous=frame['targets'];last=frame['time']
    Path(a.output).write_text('\n'.join(rows)+'\n',encoding='utf-8')
    print(f'{len(rows)} offline frames validated. Nothing was sent to hardware.')

if __name__=='__main__': main()
