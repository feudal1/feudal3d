import json, sys
path = sys.argv[1] if len(sys.argv) > 1 else 'runs/r218reach-trace.jsonl'
t0, t1 = float(sys.argv[2]), float(sys.argv[3])
rows = [json.loads(l) for l in open(path, encoding='utf-8') if l.strip()]
keys = rows[0].keys() if rows else []
print('keys:', sorted(keys))
for r in rows:
    t = r.get('t', r.get('time', r.get('sim_t', 0)))
    if t0 <= t <= t1:
        print(' '.join(f'{k}={r[k]}' for k in sorted(r) if k in ('t','time','x','z','pitch','active','warm_index','seg','step')))
