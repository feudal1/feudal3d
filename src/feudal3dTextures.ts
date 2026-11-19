import * as THREE from "three";

/** 导入体（importedBody）贴图缓存：data URL → Texture，同一张图只解码一次。
 *  uvs 按 glTF 约定存（v 原点在上），所以 flipY=false。 */
const cache = new Map<string, THREE.Texture>();

export function feudal3dBodyTexture(dataUrl: string): THREE.Texture {
  let tex = cache.get(dataUrl);
  if (!tex) {
    tex = new THREE.TextureLoader().load(dataUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    cache.set(dataUrl, tex);
  }
  return tex;
}

/** data URL 里的贴图尺寸（没解码出图片前返回 null）。 */
export function feudal3dBodyTextureSize(dataUrl: string): { w: number; h: number } | null {
  const img = cache.get(dataUrl)?.image as { width?: number; height?: number } | undefined;
  return img?.width && img?.height ? { w: img.width, h: img.height } : null;
}
