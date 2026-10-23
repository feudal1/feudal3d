import { createServer } from "node:http";
import { handleFeudal3dApi } from "./feudalApi.mjs";

const port = Number(process.env.PORT || 8794);
const host = (process.env.HOST || "0.0.0.0").trim() || "0.0.0.0";

createServer(async (req, res) => {
  try {
    if (await handleFeudal3dApi(req, res)) return;
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ success: false, message: "not found" }));
  } catch (err) {
    if (res.headersSent) return;
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ success: false, message: err instanceof Error ? err.message : String(err) }));
  }
}).listen(port, host, () => {
  console.log(`feudal3d api http://127.0.0.1:${port}`);
});
