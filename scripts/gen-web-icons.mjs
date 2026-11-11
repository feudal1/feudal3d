/**
 * 生成 Web/PWA 图标：安卓自适应前景（蓝 X）合成到白底网格上。
 * 用法：node scripts/gen-web-icons.mjs
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fgPath = path.join(root, "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png");
const outDir = path.join(root, "public/icons");

/** 前景 PNG 里 logo 约占画布 62%；安卓桌面图标里 logo 约占 55%，按此把前景缩到目标尺寸 */
const FG_SCALE = 0.55 / 0.62;

const gridSvg = (size) => {
  const step = Math.round(size / 7);
  const lines = [];
  for (let i = -size; i <= size * 2; i += step) {
    lines.push(`<line x1="${i}" y1="0" x2="${i - size}" y2="${size}"/>`);
    lines.push(`<line x1="${i}" y1="0" x2="${i + size}" y2="${size}"/>`);
  }
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<rect width="${size}" height="${size}" fill="#ffffff"/>` +
      `<g stroke="#e6eef8" stroke-width="${Math.max(1, size / 340)}">` +
      lines.join("") +
      `</g></svg>`,
  );
};

const fg = await sharp(fgPath).png().toBuffer();

for (const size of [192, 512]) {
  const fgSize = Math.round(size * FG_SCALE);
  const fgBuf = await sharp(fg).resize(fgSize, fgSize).png().toBuffer();
  await sharp(gridSvg(size))
    .composite([{ input: fgBuf, gravity: "center" }])
    .png()
    .toFile(path.join(outDir, `icon-${size}.png`));
  console.log(`icon-${size}.png`);
}
