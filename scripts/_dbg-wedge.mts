import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const trys: [string, number[][]][] = [
  ["五边形原样", [[-47,-8],[-38,-8],[-38,4],[-42.5,6],[-47,6]]],
  ["三角", [[-47,-8],[-38,-8],[-47,6]]],
  ["四边形", [[-47,-8],[-38,-8],[-38,4],[-47,6]]],
  ["反序五边形", [[-47,-8],[-38,-8],[-38,4],[-42.5,6],[-47,6]].reverse()],
];
for (const [name, loop] of trys) {
  try {
    const ev = evaluateNativeBody(kernel as never, { type: "extrusion", name, loops: [loop], depth: 38, origin: [0, 19, 0], color: "#000", x: [1, 0, 0], y: [0, 0, 1], axis: [0, -1, 0] });
    console.log(name, "OK vol=", ev.volumeMm3.toFixed(1));
  } catch (e) { console.log(name, "FAIL", String(e).slice(0, 120)); }
}
