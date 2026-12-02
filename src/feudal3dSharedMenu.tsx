/**
 * 零件页(建模/零件文档)与装配页「更多」菜单的共用按钮构建器。
 * 两边语义相同的按钮（窗口 / 复制粘贴 / 参考站点 / 手绘转3D / 最近项目 / 外购清单 /
 * 视图类）只在这里定义一次；各页面传自己的回调，页面专属按钮仍写在各自文件里。
 * 建模页的手写菜单用 <Feudal3dMenuItems> 把这里的条目渲染成同样的按钮样式。
 */
import { Fragment, useState, type CSSProperties } from "react";
import type { Feudal3dOverflowItem } from "./feudal3dOverflowMenu";
import { anotherFeudal3dWindowUrl } from "./instanceScope";
import { isLocalOnlyProjectPath } from "./feudal3dLocalStore";
import { feudal3dWindowMenuLabel, type Feudal3dLiveWindow } from "./feudal3dOpenSession";
import { MODEL_REF_SITES, type ModelRefSite } from "./Feudal3dReferencePanel";
import { FEUDAL3D_JLC_BROWSER_EVENT, FEUDAL3D_LAZY_BROWSER_EVENT, type ModelLibrarySource } from "./Feudal3dLazyBrowser";
import { FEUDAL3D_OPEN_VIEWS } from "./Feudal3dViewOrientation";

type SharedItem = Feudal3dOverflowItem & {
  /** 点完不关菜单（建模页 复制/粘贴 习惯留着菜单看提示） */
  keepOpen?: boolean;
};

/** 「窗口」一节：新窗口 + 各已开窗口。装配页把手柄菜单的窗口组也用它（includeNewWindow:false）。 */
export function sharedWindowOverflowItems(o: {
  windows: Feudal3dLiveWindow[];
  selfInstance: string;
  /** 判断某行是不是本窗口这份文档（零件页按 ?doc= 档比对，装配页按项目路径比对） */
  sameDoc: (row: Feudal3dLiveWindow) => boolean;
  /** 点开某行窗口（跳项目 / 切文档），行是当前窗口时不会被调（disabled） */
  openWindow: (row: Feudal3dLiveWindow) => void;
  /** 整个窗口列表都禁用（如装配页 busy） */
  rowsDisabled?: boolean;
  includeNewWindow?: boolean;
  newWindowTitle?: string;
  section?: string;
}): SharedItem[] {
  const section = o.section ?? "窗口";
  const rows = [...o.windows].sort((a, b) =>
    a.instance === o.selfInstance ? -1 : b.instance === o.selfInstance ? 1 : 0,
  );
  const items: SharedItem[] = [];
  if (o.includeNewWindow !== false) {
    items.push({
      id: "new-window",
      section,
      label: "新窗口",
      title: o.newWindowTitle ?? "开一个装配页新窗口（不带当前项目），在本标签页打开",
      hrefOnClick: anotherFeudal3dWindowUrl,
      run: () => undefined,
    });
  }
  for (const row of rows) {
    if (!row.path) continue;
    const self = row.instance === o.selfInstance;
    const same = !self && o.sameDoc(row);
    items.push({
      id: `win-${row.instance}`,
      section,
      label: feudal3dWindowMenuLabel(row, o.selfInstance, same),
      title: self ? "这个窗口" : same ? "同一份文档，修改会写到这一份文件" : row.path,
      disabled: self || !!o.rowsDisabled,
      run: () => o.openWindow(row),
    });
  }
  return items;
}

/** 复制模型 / 粘贴模型：零件页和装配页调的是同一对动作（装配页的按钮本来就回调零件页的函数）。 */
export function sharedClipboardOverflowItems(o: {
  onCopy: () => void;
  onPaste: () => void;
  copyDisabled?: boolean;
  pasteDisabled?: boolean;
  copyTitle?: string;
  pasteTitle?: string;
  keepOpen?: boolean;
  section?: string;
}): SharedItem[] {
  return [
    {
      id: "copy",
      section: o.section,
      label: "复制模型",
      title: o.copyTitle ?? "把当前模型复制到剪贴板，另一台 Feudal3D 可粘贴",
      disabled: o.copyDisabled,
      keepOpen: o.keepOpen,
      run: o.onCopy,
    },
    {
      id: "paste",
      section: o.section,
      label: "粘贴模型",
      title: o.pasteTitle ?? "从剪贴板粘贴另一台复制的 Feudal3D 模型",
      disabled: o.pasteDisabled,
      keepOpen: o.keepOpen,
      run: o.onPaste,
    },
  ];
}

/** 模型参考站点二级菜单：站点清单两边一样，点开行为由各页面定（零件页可内嵌参考面板，装配页一律弹窗）。 */
export function sharedRefSitesOverflowItem(o: {
  onOpenSite: (site: ModelRefSite) => void;
  /** 参考面板开着时高亮父项（零件页 refPanelOpen；装配页不传） */
  active?: boolean;
  /** 当前打开的站点高亮子项（零件页 refSiteId） */
  activeSiteId?: string;
  title?: string;
  /** 追加的子项（如零件页的「关闭参考面板」）排在站点前面 */
  extraChildren?: SharedItem[];
  section?: string;
}): SharedItem {
  return {
    id: "ref-sites",
    section: o.section,
    label: "模型参考站点",
    title: o.title ?? "3D 模型/图纸参考网页：懒石网等，在右半屏新窗口打开",
    primary: o.active,
    children: [
      ...(o.extraChildren ?? []),
      ...MODEL_REF_SITES.map((site): SharedItem => ({
        id: `ref-site-${site.id}`,
        label: site.label,
        title: `${site.tip || site.url}；在右半屏新窗口打开`,
        primary: site.id === o.activeSiteId,
        run: () => o.onOpenSite(site),
      })),
    ],
    run: () => undefined,
  };
}

/** 懒石/嘉立创模型库：两页同一对入口，弹层挂在 Feudal3dPage（Feudal3dLazyBrowser 听各自事件开）。 */
export function sharedLazyBrowserOverflowItem(o: { section?: string; source?: ModelLibrarySource }): SharedItem {
  const source = o.source ?? "lazystones";
  const jlc = source === "jlc";
  return {
    id: jlc ? "jlc-browser" : "lazy-browser",
    section: o.section,
    label: jlc ? "嘉立创机电工坊" : "懒石模型库",
    title: `直接浏览${jlc ? "嘉立创机电工坊" : "懒石网"}项目列表，点项目把查看器网格提取成 GLB 并打开为 Feudal3D 新项目（三角网格零件，非可编辑参数化实体）`,
    run: () => window.dispatchEvent(new Event(jlc ? FEUDAL3D_JLC_BROWSER_EVENT : FEUDAL3D_LAZY_BROWSER_EVENT)),
  };
}

/** 手绘转 3D：两页同一个开关。 */
export function sharedSketchTo3dOverflowItem(o: {
  open: boolean;
  onToggle: () => void;
  labelOpen?: string;
  labelOff?: string;
  section?: string;
}): SharedItem {
  return {
    id: "sketch-to-3d",
    section: o.section,
    label: o.open ? (o.labelOpen ?? "关闭手绘转 3D") : (o.labelOff ?? "手绘转 3D"),
    title: "手绘转 3D：白板画封闭外形，AI（或几何回退）拉伸成实体；生成后回到建模查看",
    primary: o.open,
    run: o.onToggle,
  };
}

/** AI 对话 Devin：两页同一个开关，右侧弹 Devin 对话窗（可发截图）。 */
export function sharedDevinChatOverflowItem(o: {
  open: boolean;
  onToggle: () => void;
  labelOpen?: string;
  labelOff?: string;
  section?: string;
}): SharedItem {
  return {
    id: "devin-chat",
    section: o.section,
    label: o.open ? (o.labelOpen ?? "关闭 AI 对话 Devin") : (o.labelOff ?? "AI 对话 Devin"),
    title: "AI 对话连本机 Devin：右侧对话窗，可截图发给 Devin；Devin 能在仓库里读写文件、跑命令",
    primary: o.open,
    run: o.onToggle,
  };
}

/** 最近项目：零件页点它进装配页的最近项目，装配页开自己的对话框。 */
export function sharedRecentOverflowItem(o: {
  onRecent: () => void;
  disabled?: boolean;
  title?: string;
  section?: string;
}): SharedItem {
  return {
    id: "recent",
    section: o.section,
    label: "最近项目",
    title: o.title ?? "打开最近打开过的 .f3d.json，以及项目目录里的文件",
    disabled: o.disabled,
    run: o.onRecent,
  };
}

/** 在系统文件管理器里打开项目文件所在文件夹（两页同一个动作；browser-feudal3d/ 虚拟路径没磁盘文件，禁用）。 */
export function sharedRevealFolderOverflowItem(o: {
  filePath: string;
  onReveal: () => void;
  disabled?: boolean;
  keepOpen?: boolean;
  section?: string;
}): SharedItem {
  const path = o.filePath.trim();
  const local = isLocalOnlyProjectPath(path);
  return {
    id: "reveal-folder",
    section: o.section,
    label: "打开所在文件夹",
    title: !path
      ? "还没有项目文件路径，先保存或打开项目"
      : local
        ? "本地项目存在应用内部，没有磁盘文件夹"
        : `${path}；在系统文件管理器里打开它所在的文件夹并选中`,
    disabled: o.disabled || !path || local,
    keepOpen: o.keepOpen,
    run: o.onReveal,
  };
}

/** 外购清单：装配页带数量，零件页纯入口（点过去开装配页的外购清单）。 */
export function sharedPurchasedOverflowItem(o: {
  onToggle: () => void;
  open?: boolean;
  count?: number;
  disabled?: boolean;
  title?: string;
  section?: string;
}): SharedItem {
  return {
    id: "purchased",
    section: o.section,
    label: o.open
      ? "关闭外购清单"
      : o.count != null
        ? `外购清单（${o.count}）`
        : "外购清单",
    title: o.title ?? "写下螺丝、轴承、电机等外购件，记在当前项目里",
    primary: o.open,
    disabled: o.disabled,
    run: o.onToggle,
  };
}

/** 视图类共用按钮：适应窗口 / 视图定向 / 正交透视 / 影棚渲染 / 移动模式 / 透明所选 / 恢复全部。给了回调才出对应项。 */
export function sharedViewOverflowItems(o: {
  section?: string;
  onFit?: () => void;
  /** 给了才出「视图定向」项（一次调用只出一遍） */
  views?: boolean;
  proj?: { persp: boolean; onToggle: () => void };
  studio?: { on: boolean; onToggle: () => void };
  move?: { on: boolean; onToggle: () => void; disabled?: boolean };
  ghost?: { active: boolean; disabled?: boolean; onToggle: () => void };
  ghostClear?: { onClear: () => void };
}): SharedItem[] {
  const items: SharedItem[] = [];
  if (o.onFit) {
    items.push({ id: "fit", section: o.section, label: "适应窗口", run: o.onFit });
  }
  if (o.views) {
    items.push({
      id: "views",
      section: o.section,
      label: "视图定向",
      title: "空格。前视、上视、等轴测、正视于",
      run: () => window.dispatchEvent(new Event(FEUDAL3D_OPEN_VIEWS)),
    });
  }
  if (o.proj) {
    items.push({
      id: "proj",
      section: o.section,
      label: o.proj.persp ? "正交" : "透视",
      title: o.proj.persp ? "当前透视投影，点击切换正交" : "当前正交投影，点击切换透视",
      run: o.proj.onToggle,
    });
  }
  if (o.studio) {
    items.push({
      id: "studio",
      section: o.section,
      label: "影棚渲染",
      title: "深色影棚渲染：渐变背景 + 环境反射 + 轮廓光，适合展示截图；与建模页共用开关",
      primary: o.studio.on,
      run: o.studio.onToggle,
    });
  }
  if (o.move) {
    items.push({
      id: "move",
      section: o.section,
      label: "移动模式",
      title: "进入后点选可动零件按住拖动，或用右上角 XYZ 按钮精确平移/旋转；青绿色可动、灰色已固定；Esc 退出",
      primary: o.move.on,
      disabled: o.move.disabled,
      run: o.move.onToggle,
    });
  }
  if (o.ghost) {
    items.push({
      id: "ghost",
      section: o.section,
      label: o.ghost.active ? "取消透明" : "透明所选",
      title: "把选中的零件或子装配画成半透明，方便看内部；选中子装配会连同下级一起透明，再点一次恢复",
      disabled: o.ghost.disabled,
      primary: o.ghost.active,
      run: o.ghost.onToggle,
    });
  }
  if (o.ghostClear) {
    items.push({
      id: "ghost-clear",
      section: o.section,
      label: "恢复全部",
      title: "取消所有零件的透明",
      run: o.ghostClear.onClear,
    });
  }
  return items;
}

/** 测量：零件页「测量 ✓」开零件测量；装配页「测量 / 完成测量」开点面测量。 */
export function sharedMeasureOverflowItem(o: {
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
  labelOn?: string;
  labelOff?: string;
  title?: string;
  section?: string;
}): SharedItem {
  return {
    id: "measure",
    section: o.section,
    label: o.on ? (o.labelOn ?? "完成测量") : (o.labelOff ?? "测量"),
    title: o.title ?? "点面测量。单个圆柱面显示直径；打开「选线」后改为选边线（快捷键 K，再按退出）",
    disabled: o.disabled,
    primary: o.on,
    run: o.onToggle,
  };
}

/** 框选截图：两边各弹各的截图层。 */
export function sharedShotOverflowItem(o: {
  onShot: () => void;
  section?: string;
}): SharedItem {
  return { id: "shot", section: o.section, label: "框选截图", run: o.onShot };
}

export type Feudal3dMenuItemStyles = {
  item: CSSProperties;
  itemPrimary?: CSSProperties;
  section?: CSSProperties;
  subGroup?: CSSProperties;
};

/** 把 SharedItem 渲染成普通按钮：建模页的手写「更多」菜单用它嵌共用项；item.keepOpen 时不关菜单。 */
export function Feudal3dMenuItems({
  items,
  styles,
  onDone,
}: {
  items: SharedItem[];
  styles: Feudal3dMenuItemStyles;
  onDone: () => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const renderLeaf = (item: SharedItem) =>
    item.hrefOnClick ? (
      <a
        role="menuitem"
        href="#new-window"
        title={item.title}
        style={{ ...styles.item, textDecoration: "none" }}
        onMouseDown={(event) => {
          event.currentTarget.href = item.hrefOnClick?.() || event.currentTarget.href;
        }}
        onClick={() => {
          if (!item.keepOpen) onDone();
        }}
      >
        {item.label}
      </a>
    ) : (
      <button
        type="button"
        role="menuitem"
        disabled={item.disabled}
        title={item.title}
        style={item.primary && !item.disabled && styles.itemPrimary ? styles.itemPrimary : styles.item}
        onClick={() => {
          if (!item.keepOpen) onDone();
          item.run();
        }}
      >
        {item.label}
      </button>
    );
  return (
    <>
      {items.map((item, index) => (
        <Fragment key={item.id}>
          {item.section && item.section !== items[index - 1]?.section ? (
            <div style={styles.section}>{item.section}</div>
          ) : null}
          {item.children?.length ? (
            <>
              <button
                type="button"
                role="menuitem"
                aria-expanded={expanded === item.id}
                title={item.title}
                style={expanded === item.id || (item.primary && !item.disabled) ? (styles.itemPrimary ?? styles.item) : styles.item}
                onClick={() => setExpanded((v) => (v === item.id ? null : item.id))}
              >
                {item.label}
                {expanded === item.id ? "▴" : "▾"}
              </button>
              {expanded === item.id ? (
                <div role="group" aria-label={item.label} style={styles.subGroup}>
                  {item.children.map((child) => (
                    <Fragment key={child.id}>{renderLeaf(child)}</Fragment>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            renderLeaf(item)
          )}
        </Fragment>
      ))}
    </>
  );
}
