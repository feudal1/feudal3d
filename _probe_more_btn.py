# -*- coding: utf-8 -*-
"""探测 feudal3d 页面「更多」按钮为什么点不了。"""
import sys, io, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5183"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    errors = []
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.goto(URL, wait_until="networkidle", timeout=60000)
    page.wait_for_timeout(3000)

    btn = page.locator("button", has_text="更多").first
    print("=== 更多按钮数量:", page.locator("button", has_text="更多").count())
    if not btn.count():
        print("没找到按钮，页面文本:", page.inner_text("body")[:800])
        browser.close()
        sys.exit(1)

    box = btn.bounding_box()
    print("按钮位置:", box)
    if box:
        cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        top_el = page.evaluate("""([x, y]) => {
            const el = document.elementFromPoint(x, y);
            if (!el) return null;
            return {
                tag: el.tagName, cls: el.className, text: (el.innerText || '').slice(0, 60),
                pe: getComputedStyle(el).pointerEvents,
                rect: el.getBoundingClientRect().toJSON(),
            };
        }""", [cx, cy])
        print("按钮中心点命中的元素:", json.dumps(top_el, ensure_ascii=False))

    try:
        btn.click(timeout=5000)
        print("click() 成功")
    except Exception as e:
        print("click() 失败:", e)
        # force click 试试
        try:
            btn.click(force=True, timeout=3000)
            print("force click 成功")
        except Exception as e2:
            print("force click 也失败:", e2)

    page.wait_for_timeout(600)
    menu = page.locator("[role=menu]").first
    print("菜单是否出现:", menu.count() > 0 and menu.is_visible())
    if menu.count() and menu.is_visible():
        print("菜单前 500 字:", menu.inner_text()[:500])
        # 试点第一个菜单项
        item = page.locator("[role=menuitem]").first
        ibox = item.bounding_box()
        if ibox:
            cx, cy = ibox["x"] + ibox["width"] / 2, ibox["y"] + ibox["height"] / 2
            top_el = page.evaluate("""([x, y]) => {
                const el = document.elementFromPoint(x, y);
                return el ? {tag: el.tagName, text: (el.innerText||'').slice(0,60)} : null;
            }""", [cx, cy])
            print("第一个菜单项中心命中:", json.dumps(top_el, ensure_ascii=False))

    print("=== console 消息 ===")
    for e in errors[:40]:
        print(e)
    browser.close()
