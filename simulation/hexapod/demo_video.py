"""Composite MuJoCo main view + top-down minimap + HUD for quad demos."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import mujoco
import numpy as np
from PIL import Image, ImageDraw, ImageFont


@dataclass
class MapLayout:
    center: tuple[float, float] = (0., -.4)
    radius_m: float = 1.65
    size_px: int = 340


@dataclass
class DemoHud:
    title: str = '四足平地巡逻 · MuJoCo'
    subtitle: str = ''
    waypoints: list[tuple[float, float]] = field(default_factory=list)
    trail: list[tuple[float, float]] = field(default_factory=list)
    active_idx: int = 0

    def note_trail(self, xy, min_step=.06):
        if not self.trail:
            self.trail.append(xy)
            return
        last = self.trail[-1]
        if (xy[0] - last[0]) ** 2 + (xy[1] - last[1]) ** 2 >= min_step ** 2:
            self.trail.append(xy)


def ensure_offscreen(model, width, height):
    model.vis.global_.offwidth = max(int(model.vis.global_.offwidth), int(width), 1280)
    model.vis.global_.offheight = max(int(model.vis.global_.offheight), int(height), 720)


class DemoComposer:
    def __init__(self, out_width=1280, out_height=720, map_layout=None):
        self.out_w = int(out_width)
        self.out_h = int(out_height)
        self.hud_h = 52
        self.map_layout = map_layout or MapLayout()
        self._main_w = int(self.out_w * .73)
        self._main_h = self.out_h - self.hud_h
        self._map_x = self._main_w + 14
        self._map_y = 14
        self._font_title = self._font(22)
        self._font_hud = self._font(16)
        self._font_small = self._font(13)

    @staticmethod
    def _font(size):
        for name in ('msyh.ttc', 'msyhbd.ttc', 'arial.ttf', 'Arial.ttf'):
            try:
                return ImageFont.truetype(name, size)
            except OSError:
                continue
        return ImageFont.load_default()

    def map_camera(self):
        c = self.map_layout
        cam = mujoco.MjvCamera()
        cam.type = mujoco.mjtCamera.mjCAMERA_FREE
        cam.lookat[:] = [c.center[0], c.center[1], 0.06]
        cam.distance = c.radius_m * 1.55
        cam.elevation = -89.
        cam.azimuth = 0.
        return cam

    def world_to_map(self, x, y):
        c = self.map_layout
        pad = 28
        span = c.size_px - 2 * pad
        scale = span / (2 * c.radius_m)
        px = pad + (x - c.center[0] + c.radius_m) * scale
        py = c.size_px - pad - (y - c.center[1] + c.radius_m) * scale
        return px, py

    def render_minimap(self, map_rgb, hud: DemoHud, robot_xy, robot_yaw):
        base = Image.fromarray(map_rgb).resize((self.map_layout.size_px, self.map_layout.size_px), Image.Resampling.LANCZOS)
        overlay = Image.new('RGBA', base.size, (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        # grid
        c = self.map_layout
        for m in np.arange(-2., 2.01, .5):
            x0, y0 = self.world_to_map(m, -c.center[1] - c.radius_m)
            x1, y1 = self.world_to_map(m, -c.center[1] + c.radius_m)
            draw.line((x0, y1, x1, y0), fill=(255, 255, 255, 28), width=1)
            x0, y0 = self.world_to_map(-c.center[0] - c.radius_m, m)
            x1, y1 = self.world_to_map(-c.center[0] + c.radius_m, m)
            draw.line((x0, y0, x1, y1), fill=(255, 255, 255, 28), width=1)
        origin = self.world_to_map(0, 0)
        draw.ellipse((origin[0] - 4, origin[1] - 4, origin[0] + 4, origin[1] + 4),
                     outline=(180, 180, 200, 160), width=1)
        # trail
        if len(hud.trail) > 1:
            pts = [self.world_to_map(p[0], p[1]) for p in hud.trail]
            draw.line(pts, fill=(56, 189, 248, 210), width=4, joint='curve')
        # waypoints
        for i, (wx, wy) in enumerate(hud.waypoints):
            px, py = self.world_to_map(wx, wy)
            color = (74, 222, 128, 255) if i < hud.active_idx else (250, 204, 21, 255) if i == hud.active_idx else (148, 163, 184, 220)
            r = 9 if i == hud.active_idx else 7
            draw.ellipse((px - r, py - r, px + r, py + r), fill=color, outline=(15, 23, 42, 255), width=2)
            draw.text((px + 10, py - 8), str(i + 1), fill=(248, 250, 252, 255), font=self._font_small)
        # robot
        rx, ry = self.world_to_map(robot_xy[0], robot_xy[1])
        L = 16
        tip = (rx + L * math.sin(robot_yaw), ry - L * math.cos(robot_yaw))
        left = (rx + 10 * math.sin(robot_yaw + 2.5), ry - 10 * math.cos(robot_yaw + 2.5))
        right = (rx + 10 * math.sin(robot_yaw - 2.5), ry - 10 * math.cos(robot_yaw - 2.5))
        draw.polygon([tip, left, right], fill=(239, 68, 68, 240), outline=(255, 255, 255, 255))
        # frame
        frame = Image.new('RGBA', base.size, (0, 0, 0, 0))
        fd = ImageDraw.Draw(frame)
        sz = base.width
        fd.rounded_rectangle((2, 2, sz - 3, sz - 3), radius=10,
                             outline=(148, 163, 184, 200), width=3)
        fd.text((12, 10), '小地图', fill=(226, 232, 240, 255), font=self._font_small)
        composed = Image.alpha_composite(base.convert('RGBA'), overlay)
        composed = Image.alpha_composite(composed, frame)
        return composed.convert('RGB')

    def compose(self, main_rgb, map_rgb, hud: DemoHud, robot_xy, robot_yaw, extras: dict):
        main = Image.fromarray(main_rgb).resize((self._main_w, self._main_h), Image.Resampling.LANCZOS)
        mini = self.render_minimap(map_rgb, hud, robot_xy, robot_yaw)
        canvas = Image.new('RGB', (self.out_w, self.out_h), (15, 17, 23))
        canvas.paste(main, (0, 0))
        canvas.paste(mini, (self._map_x, self._map_y))
        draw = ImageDraw.Draw(canvas)
        draw.rectangle((0, self.out_h - self.hud_h, self.out_w, self.out_h), fill=(30, 34, 44))
        draw.text((16, self.out_h - self.hud_h + 8), hud.title, fill=(248, 250, 252), font=self._font_title)
        sub = hud.subtitle or extras.get('line2', '')
        draw.text((16, self.out_h - self.hud_h + 34), sub, fill=(148, 163, 184), font=self._font_hud)
        right = extras.get('right', '')
        tw = draw.textlength(right, font=self._font_hud)
        draw.text((self.out_w - tw - 18, self.out_h - self.hud_h + 22), right, fill=(203, 213, 225), font=self._font_hud)
        return np.ascontiguousarray(canvas)