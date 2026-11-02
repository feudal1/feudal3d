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
    };
    __feudal3dR3f?: { renderOnce: () => void };
  }
}

export {};
