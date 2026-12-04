"""Pure-numpy port of skimage.morphology.skeletonize (2D, Zhang-Suen).

Same lookup table and pass logic as scikit-image's _fast_skeletonize
(BSD-3-Clause, (c) the scikit-image team), vectorised per pass. Lets the web
build skip the 10 MB scikit-image wheel (+ matplotlib etc.).
"""
import numpy as np

LUT = np.array([
    0, 0, 0, 1, 0, 0, 1, 3, 0, 0, 3, 1, 1, 0, 1, 3, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 3, 0, 3, 3,
    0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 3, 0, 2, 2,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 3, 0, 2, 0,
    0, 0, 3, 1, 0, 0, 1, 3, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1,
    3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    2, 3, 1, 3, 0, 0, 1, 3, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    2, 3, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 3, 3, 0, 1, 0, 0, 0, 0, 2, 2, 0, 0, 2, 0, 0, 0], np.uint8)

_OFFS = ((-1, -1, 1), (-1, 0, 2), (-1, 1, 4), (0, 1, 8),
         (1, 1, 16), (1, 0, 32), (1, -1, 64), (0, -1, 128))


def skeletonize(image):
    sk = np.zeros((image.shape[0] + 2, image.shape[1] + 2), np.uint8)
    sk[1:-1, 1:-1] = np.asarray(image).astype(bool)
    H, W = sk.shape
    removed = True
    while removed:
        removed = False
        for first in (True, False):
            idx = np.zeros((H - 2, W - 2), np.int32)
            for dr, dc, wt in _OFFS:
                idx += wt * sk[1 + dr:H - 1 + dr, 1 + dc:W - 1 + dc]
            v = LUT[idx]
            kill = (sk[1:-1, 1:-1] == 1) & ((v == 3) | (v == (1 if first else 2)))
            if kill.any():
                removed = True
                sk[1:-1, 1:-1][kill] = 0
    return sk[1:-1, 1:-1].astype(bool)
