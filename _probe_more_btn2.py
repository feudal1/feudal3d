# -*- coding: utf-8 -*-
"""探测建模页「更多」按钮：先进装配→返回建模，再点更多。"""
import sys, io, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5183"

def hit(page, box):
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    return page.evaluate("""([x, y]) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return null;
        const path = [];
        let n = el;
        while (n && path.length < 6) { path.push(n.tagName + (n.id ? '#'+n.id : '') + (typeof n.className === 'string' && n.className ? '.'+n.className : '')); n = n.parentElement; }
        return {tag: el.tagName, text: (el.innerText||'').slice(0,60), path};
    }""", [cx, cy])

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    errors = []
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.goto(URL, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(8000)

    # 在装配页点「返回建模」
    page.locator("button", has_text="更多").first.click()
    page.wait_for_timeout(400)
    back = page.locator("[role=menuitem]", has_text="返回建模").first
    if back.count():
        back.click()
        page.wait_for_timeout(800)
    else:
        print("没找到返回建模")
    page.wait_for_timeout(1500)

    btns = page.locator("button", has_text="更多")
    print("更多按钮数量:", btns.count())
    for i in range(btns.count()):
        b = btns.nth(i)
        box = b.bounding_box()
        vis = b.is_visible()
        print(f"  #{i} visible={vis} box={box}")
        if box and vis:
            print("    命中:", json.dumps(hit(page, box), ensure_ascii=False))

    # 点可见的那个（建模页）
    target = None
    for i in range(btns.count()):
        if btns.nth(i).is_visible():
            target = btns.nth(i)
    if target is None:
        print("没有可见的更多按钮")
        browser.close(); sys.exit(1)
    try:
        target.click(timeout=5000)
        print("click ok")
    except Exception as e:
        print("click fail:", e)
    page.wait_for_timeout(600)
    menus = page.locator("[role=menu]")
    print("菜单数:", menus.count())
    for i in range(menus.count()):
        if menus.nth(i).is_visible():
            print("可见菜单前300字:", menus.nth(i).inner_text()[:300])
            ibox = menus.nth(i).locator("[role=menuitem]").first.bounding_box()
            if ibox:
                print("首项命中:", json.dumps(hit(page, ibox), ensure_ascii=False))
    print("=== errors ===")
    for e in errors[:30]:
        print(e)
    browser.close()
