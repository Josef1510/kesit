"""Kesit uygulama simgesi: koyu zemin üzerinde üç dikey kesit çubuğu."""
import os

from PIL import Image, ImageDraw, ImageFilter

os.makedirs(os.path.join(os.path.dirname(__file__), "..", "build"), exist_ok=True)

SIZE = 1024
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# yuvarlatılmış kare zemin
pad = 40
radius = 220
bg = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
bg_draw = ImageDraw.Draw(bg)
bg_draw.rounded_rectangle([pad, pad, SIZE - pad, SIZE - pad], radius=radius, fill=(13, 15, 20, 255))
img.alpha_composite(bg)

# degrade (mercan -> magenta) yuvarlatılmış kare içinde
grad = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
gdraw = ImageDraw.Draw(grad)
gdraw.rounded_rectangle([pad, pad, SIZE - pad, SIZE - pad], radius=radius, fill=(255, 255, 255, 255))
color = Image.new("RGBA", (SIZE, SIZE))
cpx = color.load()
start = (255, 138, 72)
end = (214, 61, 224)
for y in range(SIZE):
    ty = y / (SIZE - 1)
    for x in range(0, SIZE, 8):
        tx = x / (SIZE - 1)
        t = min(1.0, 0.55 * tx + 0.65 * ty)
        r = int(start[0] + (end[0] - start[0]) * t)
        g = int(start[1] + (end[1] - start[1]) * t)
        b = int(start[2] + (end[2] - start[2]) * t)
        for dx in range(8):
            if x + dx < SIZE:
                cpx[x + dx, y] = (r, g, b, 255)

# degradeyi sadece yuvarlatılmış alanda göster
mask = grad.split()[3]
img.paste(color, (0, 0), mask)

# üç çubuk (logo ile aynı ritim)
bars = [
    (SIZE // 2 - 168, 392, SIZE // 2 - 56, 632),
    (SIZE // 2 - 56, 300, SIZE // 2 + 56, 724),
    (SIZE // 2 + 56, 440, SIZE // 2 + 168, 584),
]
for i, (x0, y0, x1, y1) in enumerate(bars):
    bar = Image.new("RGBA", (x1 - x0 + 40, y1 - y0 + 40), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(bar)
    alpha = [255, 205, 150][i]
    bdraw.rounded_rectangle([20, 20, x1 - x0 + 20, y1 - y0 + 20], radius=26, fill=(255, 255, 255, alpha))
    img.alpha_composite(bar, (x0 - 20, y0 - 20))

# hafif iç gölge üst kenar
shine = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
sdraw = ImageDraw.Draw(shine)
sdraw.rounded_rectangle([pad + 6, pad + 6, SIZE - pad - 6, SIZE - pad - 6], radius=radius - 10, outline=(255, 255, 255, 46), width=4)
img.alpha_composite(shine)

img.save("build/icon.png")
img.save(
    "build/icon.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("ok")
