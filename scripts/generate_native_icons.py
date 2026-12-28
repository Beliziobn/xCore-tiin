#!/usr/bin/env python3
"""
Generate genuine multi-resolution icons for SIGRE Quêssua (Sigre Tech)
directly from the official BrandFlameIcon coral vector (#E05A4F on #FFFFFF).
Uses only Python stdlib (struct + zlib) with 4x4 supersampling for crisp edges.
"""
import math
import os
import struct
import zlib

CORAL = (224, 90, 79)     # #E05A4F
WHITE = (255, 255, 255)   # #FFFFFF


def flatten_quad(p0, p1, p2, steps=16):
    pts = []
    for i in range(1, steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0]
        y = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1]
        pts.append((x, y))
    return pts


def parse_svg_path(cmds):
    """Build polygon from list of ('M', x, y), ('L', x, y), ('Q', cx, cy, x, y), ('Z',)."""
    poly = []
    cur = (0.0, 0.0)
    for c in cmds:
        op = c[0]
        if op == 'M':
            cur = (c[1], c[2])
            poly.append(cur)
        elif op == 'L':
            cur = (c[1], c[2])
            poly.append(cur)
        elif op == 'Q':
            p1 = (c[1], c[2])
            p2 = (c[3], c[4])
            poly.extend(flatten_quad(cur, p1, p2, steps=18))
            cur = p2
        elif op == 'Z':
            pass
    return poly


# Exact BrandFlameIcon paths (viewBox 0 0 64 64)
OUTER_FLAME = parse_svg_path([
    ('M', 11, 20.5),
    ('Q', 11, 19, 12.06, 20.06),
    ('L', 20.43, 28.43),
    ('Q', 21, 29, 21, 28.2),
    ('L', 21, 4.5),
    ('Q', 21, 3, 22.06, 4.06),
    ('L', 49.34, 31.34),
    ('Q', 53, 35, 53, 40.17),
    ('L', 53, 41.33),
    ('Q', 53, 46.5, 49.34, 50.16),
    ('L', 42.39, 57.11),
    ('Q', 38.5, 61, 33, 61),
    ('L', 31, 61),
    ('Q', 25.5, 61, 21.61, 57.11),
    ('L', 14.89, 50.39),
    ('Q', 11, 46.5, 11, 41),
    ('Z',),
])

INNER_HEART = parse_svg_path([
    ('M', 21, 37.5),
    ('Q', 21, 35.5, 22.41, 34.09),
    ('L', 23.88, 32.62),
    ('Q', 24.8, 31.7, 26.11, 31.7),
    ('L', 26.39, 31.7),
    ('Q', 27.7, 31.7, 28.62, 32.62),
    ('L', 30.86, 34.86),
    ('Q', 31.5, 35.5, 32.14, 34.86),
    ('L', 34.38, 32.62),
    ('Q', 35.3, 31.7, 36.6, 31.7),
    ('L', 36.9, 31.7),
    ('Q', 38.2, 31.7, 39.12, 32.62),
    ('L', 40.59, 34.09),
    ('Q', 42, 35.5, 42, 37.5),
    ('L', 42, 38.5),
    ('Q', 42, 40.5, 40.59, 41.91),
    ('L', 33.06, 49.44),
    ('Q', 31.5, 51, 29.94, 49.44),
    ('L', 22.41, 41.91),
    ('Q', 21, 40.5, 21, 38.5),
    ('Z',),
])


def point_in_poly(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def in_rounded_rect(x, y, size, radius):
    half = size / 2.0
    dx = abs(x - half) - (half - radius)
    dy = abs(y - half) - (half - radius)
    if dx <= 0 or dy <= 0:
        return abs(x - half) <= half and abs(y - half) <= half
    return dx * dx + dy * dy <= radius * radius


def render_icon_rgba(size, shape='rounded', scale_factor=0.68, ss=3):
    """Render RGBA bytes for icon of given pixel size."""
    raw = bytearray(size * size * 4)
    # Center the 64x64 flame box cleanly inside the icon canvas
    box = size * scale_factor
    offset = (size - box) / 2.0
    inv_box = 64.0 / box
    inv_ss = 1.0 / (ss * ss)
    radius = size * 0.22 if shape == 'rounded' else size * 0.5
    half = size / 2.0
    r_sq = (size * 0.495) ** 2

    # Subtle coral border for white launcher contrast
    border_width = max(1.0, size * 0.015)

    for py in range(size):
        row_off = py * size * 4
        for px in range(size):
            r_acc = g_acc = b_acc = a_acc = 0.0
            for sy in range(ss):
                y = py + (sy + 0.5) / ss
                fy = (y - offset) * inv_box
                for sx in range(ss):
                    x = px + (sx + 0.5) / ss

                    if shape == 'square':
                        inside_bg = True
                        on_border = False
                    elif shape == 'circle':
                        dist_sq = (x - half) ** 2 + (y - half) ** 2
                        inside_bg = dist_sq <= r_sq
                        inner_r = max(0.0, size * 0.495 - border_width)
                        on_border = inside_bg and dist_sq >= inner_r * inner_r
                    else:
                        inside_bg = in_rounded_rect(x, y, size, radius)
                        on_border = inside_bg and not in_rounded_rect(
                            x, y, size - border_width * 2, max(0.0, radius - border_width)
                        )
                        if not on_border and inside_bg:
                            pass
                        # Accurate inset rounded rect check
                        if inside_bg:
                            dx = abs(x - half) - (half - border_width - max(0.0, radius - border_width))
                            dy = abs(y - half) - (half - border_width - max(0.0, radius - border_width))
                            in_inner = (
                                (dx <= 0 or dy <= 0)
                                and abs(x - half) <= half - border_width
                                and abs(y - half) <= half - border_width
                            ) or (
                                dx > 0 and dy > 0 and (dx * dx + dy * dy <= max(0.0, radius - border_width) ** 2)
                            )
                            on_border = not in_inner

                    if not inside_bg:
                        continue

                    fx = (x - offset) * inv_box
                    is_flame = (
                        0.0 <= fx <= 64.0
                        and 0.0 <= fy <= 64.0
                        and point_in_poly(fx, fy, OUTER_FLAME)
                        and not point_in_poly(fx, fy, INNER_HEART)
                    )

                    if is_flame:
                        r_acc += CORAL[0]
                        g_acc += CORAL[1]
                        b_acc += CORAL[2]
                    elif on_border:
                        # Subtle light border #E1E3E8
                        r_acc += 225
                        g_acc += 227
                        b_acc += 232
                    else:
                        r_acc += WHITE[0]
                        g_acc += WHITE[1]
                        b_acc += WHITE[2]
                    a_acc += 255.0

            a = int(round(a_acc * inv_ss))
            idx = row_off + px * 4
            if a == 0:
                raw[idx:idx + 4] = b'\x00\x00\x00\x00'
            else:
                denom = a_acc / 255.0
                raw[idx] = min(255, int(round(r_acc / denom)))
                raw[idx + 1] = min(255, int(round(g_acc / denom)))
                raw[idx + 2] = min(255, int(round(b_acc / denom)))
                raw[idx + 3] = min(255, a)

    return bytes(raw)


def encode_png(width, height, rgba_bytes):
    def chunk(ctype, data):
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack('>I', len(data)) + ctype + data + struct.pack('>I', crc)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)  # Filter type 0 (None)
        raw_rows.extend(rgba_bytes[y * stride:(y + 1) * stride])

    ihdr = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=9)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b'')


def encode_ico(png_entries):
    """Build a genuine Windows ICO containing embedded PNG frames."""
    count = len(png_entries)
    header = struct.pack('<HHH', 0, 1, count)
    offset = 6 + 16 * count
    entries = bytearray()
    blobs = bytearray()

    for size, png_data in png_entries:
        dim = 0 if size >= 256 else size
        entries.extend(struct.pack('<BBBBHHII', dim, dim, 0, 0, 1, 32, len(png_data), offset))
        blobs.extend(png_data)
        offset += len(png_data)

    return header + bytes(entries) + bytes(blobs)


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(data)
    print(f'Generated {path} ({len(data):,} bytes)')


def main():
    # 1. Windows Desktop EXE genuine multi-size ICO + 256x256 / 512x512 PNG
    ico_sizes = [16, 32, 48, 64, 128, 256]
    ico_frames = []
    for sz in ico_sizes:
        ss = 4 if sz <= 48 else (3 if sz <= 128 else 2)
        rgba = render_icon_rgba(sz, shape='rounded', scale_factor=0.68, ss=ss)
        png = encode_png(sz, sz, rgba)
        ico_frames.append((sz, png))
        if sz == 256:
            save('apps/windows-exe/assets/icon.png', png)

    save('apps/windows-exe/assets/icon.ico', encode_ico(ico_frames))

    # 2. Android APK legacy + round launcher icons for all densities
    densities = {
        'mipmap-mdpi': 48,
        'mipmap-hdpi': 72,
        'mipmap-xhdpi': 96,
        'mipmap-xxhdpi': 144,
        'mipmap-xxxhdpi': 192,
    }
    for folder, sz in densities.items():
        ss = 3 if sz <= 96 else 2
        rounded_rgba = render_icon_rgba(sz, shape='rounded', scale_factor=0.66, ss=ss)
        circle_rgba = render_icon_rgba(sz, shape='circle', scale_factor=0.62, ss=ss)
        save(f'apps/android-apk/app/src/main/res/{folder}/ic_launcher.png', encode_png(sz, sz, rounded_rgba))
        save(f'apps/android-apk/app/src/main/res/{folder}/ic_launcher_round.png', encode_png(sz, sz, circle_rgba))

    # 3. 512x512 Play Store high-res icon reference
    store_rgba = render_icon_rgba(512, shape='square', scale_factor=0.66, ss=2)
    save('apps/android-apk/app/src/main/res/drawable/ic_launcher_store.png', encode_png(512, 512, store_rgba))


if __name__ == '__main__':
    main()
