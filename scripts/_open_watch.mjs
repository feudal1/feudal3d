const fs = require("fs");
const path = "E:\\my_data\\feudal3d_projects\\莉莉.f3d.json";
const snap = fs.readFileSync(path, "utf8");
const ports = [8794, 8787];
const push = () => Promise.all(ports.map(p =>
  fetch(`http://127.0.0.1:${p}/api/feudal3d-assembly-open`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ path, snapshot: JSON.parse(snap) }),
  }).then(r => r.json()).then(j => `${p}:${j.success}`).catch(e => `${p}:ERR ${e.message}`)
)).then(r => console.log("push", r.join(" ")));
const status = async () => {
  for (const p of ports) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${p}/api/feudal3d-open`)).json();
      const win = (j.windows || []).find(w => w.kind === "assembly" && /莉莉/.test(w.name || w.path || ""));
      if (win) return `${p} opened by ${win.instance}`;
      if (j.pending) return `${p} pending, windows=${(j.windows||[]).map(w=>w.kind+ (w.focused?"+f":"")).join(",")||"none"}`;
      return `${p} no-pending windows=${(j.windows||[]).length}`;
    } catch (e) { return `${p} ERR`; }
  }
};
(async () => {
  await push();
  const deadline = Date.now() + 6 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 50_000));
    const s = await status();
    console.log(new Date().toLocaleTimeString(), s);
    if (/opened by/.test(s)) { console.log("DONE"); return; }
    if (/no-pending/.test(s)) await push();
  }
  console.log("TIMEOUT no window opened it");
})();
