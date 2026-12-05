# The felt's mottling on the table (felt.png): its thickness uneven, darker in patches. One piece,
# 3840 x 2400 on the screen (a picture a sixth the size, stretched: it has nothing fine in it), so
# no patch comes round again in a window; made of noise filtered the same in every direction (no
# lattice, no stripes). Needs numpy and Pillow; the picture is kept in the repository.
import os
import numpy as np
from PIL import Image

W, H, STEP = 640, 400, 6                     # (the picture, and the screen px to one of its own)
rng = np.random.default_rng(1851)
f = np.hypot(np.fft.rfftfreq(W, STEP)[None, :], np.fft.fftfreq(H, STEP)[:, None])   # (cycles per screen px)


def patches(lo, hi, slope):
    """Noise with its waves from lo to hi px long, the longer the stronger (by slope); unit spread."""
    amp = np.where(f > 0, np.maximum(f, 1e-9) ** -slope, 0.0)
    amp *= np.exp(-(f * lo) ** 2) * (1 - np.exp(-(f * hi) ** 4))
    n = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((H, W))) * amp, s=(H, W))
    return n / n.std()


# the pile's patches (a finger to a palm across) over a gentler cloud (to a hand's span)
n = 0.62 * patches(40, 220, 1.0) + 0.78 * patches(110, 480, 1.2)
n /= n.std()
# dark in patches, soft, none a spot: as dark on the whole as the old layer (a mean of .074)
a = np.clip(0.074 + 0.058 * n, 0, 0.24)
img = np.zeros((H, W, 2), np.uint8)
img[..., 1] = np.round(a * 255).astype(np.uint8)
Image.fromarray(img).save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'felt.png'), optimize=True)
print('alpha mean %.4f std %.4f max %.3f' % (a.mean(), a.std(), a.max()))
