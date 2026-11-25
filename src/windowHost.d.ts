declare global {
  interface Window {
    __pageState?: { tab: string; view: string };
    __feudal3d?: {
      renderOnce?: () => void;
      getSheetDebug?: () => Record<string, unknown>;
      loadSheetDemo?: () => void;
      selectFeature?: (id: number) => void;
      clearFeatureSelection?: () => void;
      fitFeature?: (id?: number) => void;
      applyDocument?: (doc: unknown, note?: string) => void;
    };
    __feudal3dAssembly?: {
      getInterferenceReport?: () => unknown;
      /** 外部脚本逐帧摆位：{组件 id: transformSI}，只写场景节点，不改快照不落盘 */
      setTransforms?: (byId: Record<string, number[]>) => void;
      /** 显隐 / 透视 / 高亮；传 [] 全清（恢复快照里的隐藏状态传 null） */
      setHidden?: (ids: readonly string[] | null) => void;
      setGhost?: (ids: readonly string[]) => void;
      setHighlight?: (ids: readonly string[]) => void;
      setPersp?: (on: boolean) => void;
      setStudio?: (on: boolean) => void;
      fit?: () => void;
    };
    __feudal3dR3f?: {
      renderOnce: () => void;
      /** 当前相机、控制器、场景和装配根节点（外部摆相机 / 投影锚点用） */
      view?: () => { camera: unknown; controls: any; scene: any; root: any };
    };
  }
}

export {};
