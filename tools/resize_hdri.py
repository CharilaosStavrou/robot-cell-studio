"""Halves a Radiance .hdr by averaging 2x2 pixels in linear light, then white
balances it so the light from above is neutral grey with a mean of 1.

    python3 tools/resize_hdri.py in.hdr out.hdr
"""
import sys

import numpy as np


def read(path):
    data = open(path, "rb").read()
    head, rest = data.split(b"\n\n", 1)
    size, body = rest.split(b"\n", 1)
    h, w = int(size.split()[1]), int(size.split()[3])
    buf = np.frombuffer(body, np.uint8)
    out = np.empty((h, w, 4), np.uint8)
    p = 0
    for y in range(h):
        assert buf[p] == 2 and buf[p + 1] == 2, "only run-length encoded files"
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(buf[p])
                if n > 128:
                    out[y, x : x + n - 128, c] = buf[p + 1]
                    x += n - 128
                    p += 2
                else:
                    out[y, x : x + n, c] = buf[p + 1 : p + 1 + n]
                    x += n
                    p += 1 + n
    scale = np.where(out[..., 3] > 0, np.ldexp(1.0, out[..., 3].astype(int) - 136), 0)
    return out[..., :3] * scale[..., None]


def write(path, rgb):
    h, w, _ = rgb.shape
    peak = rgb.max(-1)
    mantissa, exponent = np.frexp(np.maximum(peak, 1e-32))
    scale = np.where(peak > 1e-32, mantissa * 256 / np.maximum(peak, 1e-32), 0)
    rgbe = np.concatenate([(rgb * scale[..., None]), (exponent + 128)[..., None] * (peak > 1e-32)[..., None]], -1)
    rgbe = np.clip(rgbe, 0, 255).astype(np.uint8)
    out = bytearray(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n" + f"-Y {h} +X {w}\n".encode())
    for row in rgbe:
        out += bytes([2, 2, w >> 8, w & 255])
        for c in range(4):
            line, x = row[:, c], 0
            while x < w:
                run = 1
                while x + run < w and run < 127 and line[x + run] == line[x]:
                    run += 1
                if run >= 4:
                    out += bytes([128 + run, line[x]])
                    x += run
                    continue
                start = x
                while x < w and x - start < 128:
                    if x + 3 < w and line[x] == line[x + 1] == line[x + 2] == line[x + 3]:
                        break
                    x += 1
                out += bytes([x - start]) + line[start:x].tobytes()
    open(path, "wb").write(out)


image = read(sys.argv[1])
h, w, _ = image.shape
image = image.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3))
weight = np.sin((np.arange(h // 4) + 0.5) / (h // 2) * np.pi)[:, None, None]
above = (image[: h // 4] * weight).sum((0, 1)) / (weight.sum() * w // 2)
write(sys.argv[2], image / above)
