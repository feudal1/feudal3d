# 机械水枪射程仿真：连贯水柱 + 水滴阻力弹道
# 参数与 build-water-pistol.mts 一致：缸径 Ø20、行程 30、喷口 Ø2.2、指力 20N→活塞 40N
# 用法：py -3 simulation/water_pistol_jet.py
import math

RHO_W = 1000.0   # 水密度
RHO_A = 1.2      # 空气密度
SIGMA = 0.0728   # 表面张力 N/m
G = 9.81

BORE = 0.020
STROKE = 0.030
NOZZLE_D = 0.0022
LOSS = 0.62          # 阀+流道损失系数（同 build 脚本估计）
MUZZLE_H = 1.0       # 持枪枪口离地
VOL_ML = math.pi * (BORE / 2) ** 2 * STROKE * 1e6


def cd_sphere(re: float) -> float:
    """圆球阻力系数（Schiller-Naumann → 牛顿区 0.44）"""
    if re <= 0:
        return 0.44
    if re < 1000:
        return min(3.0, 24.0 / re * (1 + 0.15 * re ** 0.687))
    return 0.44


def fly(v0: float, deg: float, y0: float, decel, dt=1e-4):
    """质点弹道，decel(v)->减速度(m/s²)。返回落地水平距离、落地速度、飞行时间"""
    th = math.radians(deg)
    x, y, vx, vy = 0.0, y0, v0 * math.cos(th), v0 * math.sin(th)
    t = 0.0
    while y > 0 and t < 30:
        sp = math.hypot(vx, vy)
        a = decel(sp)
        if sp > 1e-9:
            vx -= a * vx / sp * dt
            vy -= a * vy / sp * dt
        vy -= G * dt
        x += vx * dt
        y += vy * dt
        t += dt
    return x, math.hypot(vx, vy), t


def droplet_decel(d: float):
    """水滴直径 d(m) 的阻力减速度函数"""
    def f(v):
        re = RHO_A * v * d / 1.8e-5
        return 0.75 * cd_sphere(re) * RHO_A * v * v / (RHO_W * d)
    return f


def slug_decel(col_len: float):
    """连贯水柱（长 col_len 圆柱）阻力减速度——单位质量迎风面很小，几乎不掉速"""
    cd = 0.9
    def f(v):
        return 0.5 * cd * RHO_A * v * v / (RHO_W * col_len)
    return f


def breakup_length(v: float, d: float):
    """射流碎裂长度两个常用关联式，返回 (Grant-Middleman, 湍流经验式)"""
    we_l = RHO_W * v * v * d / SIGMA            # 液相韦伯数
    gm = 19.5 * math.sqrt(we_l) * d             # Grant-Middleman 1966（层流/过渡射流）
    turb = 8.51 * we_l ** 0.32 * d              # 湍流射流经验式（偏保守）
    return gm, turb


def run(name: str, v0: float):
    area = math.pi * (BORE / 2) ** 2
    dp = 40.0 / area
    shot_ml = VOL_ML
    flow = math.pi * (NOZZLE_D / 2) ** 2 * v0 * 1e6   # ml/s
    shot_s = shot_ml / flow
    col_len = v0 * shot_s                             # 一出水柱长度
    re_jet = v0 * NOZZLE_D / 1e-6
    we_l = RHO_W * v0 * v0 * NOZZLE_D / SIGMA
    lb_gm, lb_turb = breakup_length(v0, NOZZLE_D)
    d_rayleigh = 1.89 * NOZZLE_D                       # Rayleigh 碎裂主水滴直径

    print(f"\n===== {name} =====")
    print(f"膛压 {dp/1e5:.2f} bar  出口 {v0:.1f} m/s  射流 Re {re_jet:.0f}  We_l {we_l:.0f}")
    print(f"单发 {shot_ml:.1f} ml  流量 {flow:.0f} ml/s  喷射 {shot_s:.2f} s  水柱长 {col_len:.1f} m")
    print(f"碎裂长度：Grant-Middleman {lb_gm:.2f} m | 湍流经验式 {lb_turb:.2f} m（取保守 {min(lb_gm, lb_turb):.2f} m）")

    for deg in (0, 15, 25):
        # 上界：全程连贯水柱（实际碎裂前就是这条轨迹）
        r_slug, vf_slug, _ = fly(v0, deg, MUZZLE_H, slug_decel(col_len))
        # 下界：出口立刻散成水滴
        rows = []
        for d in (1.0, 1.5, 2.0, 2.5, 3.0, 4.0):
            r, vf, _ = fly(v0, deg, MUZZLE_H, droplet_decel(d / 1000))
            rows.append(f"{d:g}mm:{r:.1f}m")
        # 两阶段：先水柱飞 lb，再按 Rayleigh 水滴飞剩余
        lb = min(lb_gm, lb_turb)
        th = math.radians(deg)
        x_lb = lb * math.cos(th) if lb * math.cos(th) < r_slug else r_slug
        # 水柱飞 lb 后的位置/速度（近似：减速度极小，用 slug 轨迹重放到 x_lb 时间）
        t_lb = lb / v0
        y_lb = MUZZLE_H + v0 * math.sin(th) * t_lb - 0.5 * G * t_lb * t_lb
        if y_lb <= 0:
            r_two = r_slug
        else:
            vx2, vy2 = v0 * math.cos(th), v0 * math.sin(th) - G * t_lb
            v2 = math.hypot(vx2, vy2)
            a2 = math.degrees(math.atan2(vy2, vx2))
            r2, vf2, _ = fly(v2, a2, y_lb, droplet_decel(d_rayleigh))
            r_two = lb * math.cos(th) + r2
        print(f"  仰角 {deg:2d}°：连贯水柱 {r_slug:.1f} m | 立刻散滴 [{' '.join(rows)}] | 两阶段(碎裂 {lb:.2f} m + d{d_rayleigh*1000:.1f}mm 滴) {r_two:.1f} m")


run("正常一握（活塞 40 N → 1.27 bar，损失 0.62）", math.sqrt(2 * 40.0 / (math.pi * 0.01 ** 2) / RHO_W) * LOSS)
run("轻松一握（活塞 30 N，损失 0.55 保守）", math.sqrt(2 * 30.0 / (math.pi * 0.01 ** 2) / RHO_W) * 0.55)
run("用力一握（活塞 55 N，损失 0.68 乐观）", math.sqrt(2 * 55.0 / (math.pi * 0.01 ** 2) / RHO_W) * 0.68)

print("""
结论口径：
- 「连贯水柱」= 碎裂前的轨迹，也是用户看到的一条线能打多远
- 「立刻散滴」= 最坏情形：一出喷口就散成该直径水滴
- 「两阶段」= 先连贯飞碎裂长度，再按 Rayleigh 主滴径接着飞
- 判断「喷 2 m 远」看两阶段行；2 mm 以上水滴即使立刻散也基本够 2 m""")
