# 渲染六足机器人接线图为 PNG（对应 examples/hexapod/接线表.md）
# 用法: python scripts/render-hexapod-wiring.py [out.png]
import sys, math
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "examples/hexapod/接线图.png"
W, H = 1760, 1160
img = Image.new("RGB", (W, H), (245, 247, 250))
d = ImageDraw.Draw(img)

FONT = "C:/Windows/Fonts/msyh.ttc"
fT = ImageFont.truetype(FONT, 32)
fM = ImageFont.truetype(FONT, 22)
fS = ImageFont.truetype(FONT, 18)
fL = ImageFont.truetype(FONT, 17)

C_PWR = (196, 60, 45); C_5V = (222, 122, 34); C_DAT = (40, 96, 170); C_SIG = (46, 130, 90); C_GND = (110, 118, 128)

def box(x, y, w, h, title, subs=(), fill=(255, 255, 255), line=(70, 82, 94), dash=False, tcol=(30, 38, 48)):
    d.rounded_rectangle([x, y, x + w, y + h], 10, fill=fill, outline=line, width=2 if dash else 3)
    if dash:
        for i in range(-h, w, 16):
            d.line([x + i, y + h, min(x + i + h, x + w), max(y, y + i + h - (x + i + h - x - w))], fill=(238, 242, 246), width=5)
        d.rounded_rectangle([x, y, x + w, y + h], 10, outline=line, width=2)
    tw = d.textlength(title, font=fM)
    d.text((x + (w - tw) / 2, y + 10), title, font=fM, fill=tcol)
    for k, s in enumerate(subs):
        sw = d.textlength(s, font=fS)
        d.text((x + (w - sw) / 2, y + 44 + k * 24), s, font=fS, fill=(95, 106, 118))

def head(x1, y1, x2, y2, color, width):
    a = math.atan2(y2 - y1, x2 - x1)
    for s in (-0.42, 0.42):
        d.line([x2, y2, x2 - 15 * math.cos(a + s), y2 - 15 * math.sin(a + s)], fill=color, width=width)

def arrow(pts, color, width=5, label=None, lseg=0, lpos=0.5, ldy=-18):
    d.line(pts, fill=color, width=width, joint="curve")
    head(pts[-2][0], pts[-2][1], pts[-1][0], pts[-1][1], color, width)
    if label:
        (x1, y1), (x2, y2) = pts[lseg], pts[lseg + 1]
        lx = x1 + (x2 - x1) * lpos; ly = y1 + (y2 - y1) * lpos + ldy
        lw = d.textlength(label, font=fL)
        d.rectangle([lx - 4, ly - 3, lx + lw + 6, ly + 22], fill=(245, 247, 250))
        d.text((lx, ly), label, font=fL, fill=color)

def dashline(pts, color, width=3):
    for i in range(len(pts) - 1):
        (x1, y1), (x2, y2) = pts[i], pts[i + 1]
        L = math.hypot(x2 - x1, y2 - y1); n = int(L / 15) or 1
        for k in range(0, n, 2):
            d.line([x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n,
                    x1 + (x2 - x1) * (k + 1) / n, y1 + (y2 - y1) * (k + 1) / n], fill=color, width=width)

d.text((40, 28), "六足机器人接线图（树莓派版）", font=fT, fill=(30, 38, 48))
d.text((40, 74), "2026-11-10 · 3S直供舵机 · 舵机动力不过控制板 · 全机共地 · 对应 examples/hexapod/接线表.md", font=fS, fill=(110, 118, 128))

# ── 电源主链（顶部横排）
box(60, 150, 210, 92, "3S 11.1V 电池", ("XT60+平衡头", "4000~5000mAh"), fill=(250, 238, 236), line=C_PWR)
box(310, 150, 130, 92, "30A 保险", (), fill=(250, 238, 236), line=C_PWR)
box(480, 150, 160, 92, "急停开关", ("自锁常闭",), fill=(250, 238, 236), line=C_PWR)
box(60, 292, 210, 66, "3S 低压报警", ("插电池平衡头",), fill=(252, 246, 238), line=C_5V)
arrow([(270, 196), (310, 196)], C_PWR, 6)
arrow([(440, 196), (480, 196)], C_PWR, 6)
arrow([(165, 242), (165, 292)], C_5V, 4)
J = (700, 196)
arrow([(640, 196), J], C_PWR, 6)
d.ellipse([J[0]-8, J[1]-8, J[0]+8, J[1]+8], fill=C_PWR)

# ── 支路A: WAGO 动力母线 → 六腿
box(780, 150, 230, 92, "WAGO 221 动力母线", ("3S 12.6V 星形分线",), fill=(250, 238, 236), line=C_PWR)
arrow([(J[0]+8, 196), (780, 196)], C_PWR, 6, "12.6V")

LW, LH, GX, GY = 138, 108, 30, 46
LGX, LGY = 780, 330
legs = [(i, LGX + (i % 3) * (LW + GX), LGY + (i // 3) * (LH + GY)) for i in range(6)]
for i, x, y in legs:
    subs = ("yaw→hip→knee", "菊链×3舵机") if i == 0 else ()
    box(x, y, LW, LH, f"腿{i+1}", subs, fill=(255, 246, 238), line=C_PWR)
# 母线干线 → 两行腿的配电横排
arrow([(895, 242), (895, 288)], C_PWR, 6)
row1c = [x + LW / 2 for i, x, y in legs if i < 3]
row2c = [x + LW / 2 for i, x, y in legs if i >= 3]
d.line([row1c[0], 288, row1c[-1], 288], fill=C_PWR, width=6)
for cx in row1c:
    d.line([cx, 288, cx, LGY], fill=C_PWR, width=6)
d.line([row2c[0], LGY + LH + 18, row2c[-1], LGY + LH + 18], fill=C_PWR, width=6)
for cx in row1c:
    d.line([cx, LGY + LH, cx, LGY + LH + 18], fill=C_PWR, width=6)
for cx in row2c:
    d.line([cx, LGY + LH + 18, cx, LGY + LH + GY], fill=C_PWR, width=6)

# ── 幻尔总线控制板（腿排右侧）+ 总线信号
box(1320, 330, 260, 108, "幻尔总线控制板", ("¥139已购·型号待核", "12路总线口"), fill=(238, 246, 240), line=C_SIG)
arrow([(1320, 384), (LGX + 3 * LW + 2 * GX, 384)], C_SIG, 4)
d.text((1180, 302), "总线信号 5264-3P", font=fL, fill=C_SIG)
d.text((1320, 448), "舵机V+经WAGO直供不过板（爬坡≈20A）", font=fS, fill=C_PWR)

# ── 支路B: 5V降压 → 树莓派USB-C
box(860, 560, 250, 116, "XT60→5V 降压", ("≥3A(Pi4B)/5A(Pi5)", "原5V/2A线带不动Pi"), fill=(255, 244, 232), line=C_5V)
arrow([J, (700, 320), (700, 560), (860, 618)], C_5V, 5, "电池分线", 1, 0.5)
box(1250, 700, 310, 190, "树莓派 4B", ("USB-C 5V供电", "4×USB-A + 40针GPIO", "自带WiFi·顶替ESP32"), fill=(232, 240, 252), line=C_DAT)
arrow([(1110, 640), (1190, 640), (1190, 795), (1250, 795)], C_5V, 5, "5V≥3A→USB-C", 1, 0.15)

# ── 树莓派外设
box(1150, 60, 280, 86, "YDLIDAR X3 Pro", ("经自带USB转接板",), fill=(232, 240, 252), line=C_DAT)
box(1480, 60, 240, 86, "USB 相机", ("前向AI识别",), fill=(232, 240, 252), line=C_DAT)
arrow([(1290, 146), (1290, 520), (1390, 520), (1390, 700)], C_DAT, 4, "→Pi USB口1", 1, 0.6)
arrow([(1600, 146), (1600, 500), (1510, 500), (1510, 700)], C_DAT, 4, "→Pi USB口2", 1, 0.85)
arrow([(1440, 438), (1440, 700)], C_DAT, 4, "USB口3 或 UART→GPIO14/15", 0, 0.72)
box(1150, 950, 310, 106, "MPU6050 IMU", ("3V3(pin1) GND(pin6)", "SDA→GPIO2(pin3) SCL→GPIO3(pin5)"), fill=(238, 246, 240), line=C_SIG)
arrow([(1310, 950), (1310, 890)], C_SIG, 4, "I2C 3.3V", 0, 0.4, -30)
box(1500, 950, 220, 106, "ESP32", ("可不装", "(Pi自带WiFi)"), dash=True, tcol=(140, 148, 158), line=(140, 148, 158))

# ── 共地（灰虚线）
d.ellipse([692, 700, 708, 716], fill=C_GND)
d.text((530, 722), "全机共地·电池负极单点", font=fS, fill=C_GND)
dashline([(700, 660), (700, 708)], C_GND)
dashline([(700, 660), (860, 660)], C_GND)
dashline([(700, 708), (1250, 708)], C_GND)
dashline([(700, 708), (700, 1000), (1150, 1000)], C_GND)

# ── 图例
d.text((60, 1060), "图例", font=fM, fill=(30, 38, 48))
lx = 140
for c, t in [(C_PWR, "动力 3S/12.6V"), (C_5V, "逻辑 5V"), (C_DAT, "USB/数据"), (C_SIG, "信号/总线/I2C"), (C_GND, "共地(虚线)")]:
    if c is C_GND:
        dashline([(lx, 1076), (lx + 40, 1076)], c, 4)
    else:
        d.line([lx, 1076, lx + 40, 1076], fill=c, width=5)
    d.text((lx + 50, 1062), t, font=fS, fill=(60, 70, 82))
    lx += 50 + d.textlength(t, font=fS) + 40

img.save(OUT)
print(OUT)
