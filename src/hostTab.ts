declare global {
  interface Window {
    __requestRootTab?: (tab: string) => void;
  }
}

/** 嵌在工作助手里时由宿主挂上，用来从终末地等页面切到 Feudal3D。单独打开时没有页签可切。 */
export function requestRootTab(tab: string): void {
  window.__requestRootTab?.(tab);
}
