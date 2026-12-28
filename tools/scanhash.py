"""Card fingerprint for the scanner. Must give exactly the same bits as js/scan-core.js (tests/scan.test.mjs checks both
on the same pixels): a picture of one card, turned upright (portrait), is shrunk to 96 x 134 grey pixels, its outer 4 pixels
are dropped, and the rest is compared block by block: 256 bits for "is the block to the right brighter" and 256 for
"is the block below brighter". Brightness and contrast don't change the bits; the art and layout do.
"""
W, H, EDGE = 96, 134, 4
IW, IH = W - 2 * EDGE, H - 2 * EDGE  # 88 x 126


def luma(r, g, b):
    return (299 * r + 587 * g + 114 * b) // 1000


def _means(gray, cols, rows):
    """Block means of the inner area, split into cols x rows blocks by the same integer edges as the JS."""
    out = []
    for j in range(rows):
        y0, y1 = EDGE + (j * IH) // rows, EDGE + ((j + 1) * IH) // rows
        row = []
        for i in range(cols):
            x0, x1 = EDGE + (i * IW) // cols, EDGE + ((i + 1) * IW) // cols
            s = 0
            for y in range(y0, y1):
                line = gray[y]
                for x in range(x0, x1):
                    s += line[x]
            row.append(s / ((y1 - y0) * (x1 - x0)))
        out.append(row)
    return out


def hash_gray(gray):
    """gray: H rows of W ints (0-255). Returns 16 unsigned 32-bit words (512 bits)."""
    bits = []
    a = _means(gray, 17, 16)
    for r in range(16):
        for c in range(16):
            bits.append(1 if a[r][c] < a[r][c + 1] else 0)
    b = _means(gray, 16, 17)
    for r in range(16):
        for c in range(16):
            bits.append(1 if b[r][c] < b[r + 1][c] else 0)
    words = []
    for w in range(16):
        v = 0
        for k in range(32):
            v = (v << 1) | bits[w * 32 + k]
        words.append(v)
    return words


def gray_of(img):
    """A PIL image of one card -> the H x W grey pixels hash_gray takes (landscape cards turned clockwise)."""
    from PIL import Image
    im = img.convert("RGB")
    if im.width > im.height:
        im = im.transpose(Image.Transpose.ROTATE_270)
    im = im.resize((W, H), Image.Resampling.BILINEAR)
    px = im.load()
    return [[luma(*px[x, y]) for x in range(W)] for y in range(H)]


def to_b64(words):
    import base64
    return base64.b64encode(b"".join(w.to_bytes(4, "big") for w in words)).decode()
