import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const defaultProject = 'E:/my_data/feudal3d_projects/六足蜘蛛机器人 · 300mm楼梯版.f3d.json';
export async function loadHexapodProcurement() {
  const quote = JSON.parse(await fs.readFile(new URL('./hexapod-procurement.json', import.meta.url), 'utf8'));
  const ids = new Set();
  for (const item of quote.items) {
    assert(!ids.has(item.id), `Duplicate item: ${item.id}`); ids.add(item.id);
    assert(Number.isFinite(item.qty) && item.qty > 0, `Invalid quantity: ${item.id}`);
    assert(item.unitPrice === null || (Number.isFinite(item.unitPrice) && item.unitPrice > 0), `Invalid price: ${item.id}`);
    assert(['CNY', 'USD'].includes(item.priceCurrency), `Unknown currency: ${item.id}`);
    if (item.unitPrice !== null) assert(item.sources.length > 0, `Missing price source: ${item.id}`);
  }
  return quote;
}
export function quoteSummary(quote) {
  const priced = quote.items.filter(item => item.unitPrice !== null);
  const amount = item => item.qty * item.unitPrice * (item.priceCurrency === 'USD' ? quote.fx.USD_CNY : 1);
  return { priced: priced.length, unpriced: quote.items.length - priced.length, pricedSubtotalCny: Number(priced.reduce((sum,item) => sum + amount(item), 0).toFixed(2)), wholeRobotTotalCny: null };
}
export function toPurchasedItems(quote) {
  return quote.items.map(item => {
    const rate = item.priceCurrency === 'USD' ? quote.fx.USD_CNY : 1;
    const price = item.unitPrice === null ? '待询价，未计入参考小计' : item.priceCurrency === 'USD'
      ? `US$${item.unitPrice}/只；折算¥${(item.unitPrice * rate).toFixed(2)}/只，小计¥${(item.qty * item.unitPrice * rate).toFixed(2)}；海外参考不含运税`
      : `¥${item.unitPrice}/${item.unit}，小计¥${(item.qty * item.unitPrice).toFixed(2)}`;
    const source = item.sources.length ? ` 来源：${item.sources[0]}` : '';
    const note = `${quote.asOf} ${price}。${item.note}${source}`;
    const row = {id:item.id,name:item.name,spec:item.spec,qty:String(item.qty),unit:item.unit,vendor:item.vendor,note};
    for (const [key,limit] of Object.entries({id:48,name:80,spec:120,qty:24,unit:16,vendor:80,note:240})) assert(row[key].length <= limit, `${item.id}.${key} exceeds panel limit`);
    return row;
  });
}
export async function applyProcurement(projectPath = defaultProject) {
  const quote = await loadHexapodProcurement();
  const beforeText = await fs.readFile(projectPath, 'utf8');
  const before = JSON.parse(beforeText);
  assert.equal(before.format, 'feudal3d-assembly-2');
  assert.equal(before.name, quote.projectName, 'Refusing to edit a different project');
  assert.equal(before.components.filter(item => item.name.endsWith('舵机')).length, 18);
  assert.equal(before.components.filter(item => item.name.includes('舱支柱')).length, 8);
  const purchased = toPurchasedItems(quote);
  if (JSON.stringify(before.purchased) === JSON.stringify(purchased)) return {projectPath,changed:false,...quoteSummary(quote)};
  const backup = `${projectPath}.before-procurement-${quote.asOf}-${Date.now()}.bak`;
  await fs.writeFile(backup, beforeText, {flag:'wx'});
  const updated = {...before,purchased};
  const temp = `${projectPath}.procurement-${process.pid}.tmp`;
  await fs.writeFile(temp,JSON.stringify(updated),'utf8');
  await fs.rename(temp, projectPath);
  const reread = JSON.parse(await fs.readFile(projectPath,'utf8'));
  assert.deepEqual(reread.purchased,purchased);
  const {purchased:oldBuy,...oldRest}=before;
  const {purchased:newBuy,...newRest}=reread;
  assert.deepEqual(newRest,oldRest,'Unexpected edit outside purchased');
  return {projectPath,backup,changed:true,rows:purchased.length,...quoteSummary(quote)};
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  console.log(JSON.stringify(await applyProcurement(process.argv[2] || defaultProject),null,2));
}
