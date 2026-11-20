import { readFileSync } from 'fs';
const j = JSON.parse(readFileSync('./examples/quadruped/quadruped.f3d.json','utf8'));
for (const c of j.components) {
  if ((c.name||'').includes('”“«∞') && ((c.part||'').includes('–°Õ»') || (c.part||'').includes('Ω≈’∆'))) {
    console.log(c.name, '|', c.part);
    console.log('  keys:', Object.keys(c).join(','));
    console.log('  transform:', JSON.stringify(c.transform||c.matrix||c.placement||null));
  }
}
