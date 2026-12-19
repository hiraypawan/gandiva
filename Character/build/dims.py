"""Shared landmark dimensions. Character faces -Y, LEFT is +X, Z up. Height 1.80 m."""
import math
S = 1.80 / 1.98  # rigify metarig scale factor
V = lambda x, y, z: (x * S, y * S, z * S)

# --- spine / torso (metres) -------------------------------------------------
HIPS = V(0.0, 0.055, 1.010)
WAIST = V(0.0, 0.017, 1.157)
CHEST = V(0.0, 0.0, 1.293)
NECKBASE = V(0.0, 0.006, 1.466)
NECKTOP = V(0.0, 0.011, 1.658)
HEADC = V(0.0, -0.02, 1.80)      # crown
CHIN_Z = 1.575
EYE_Z = 1.672
CROWN_Z = 1.800
HEAD_RX = 0.079
HEAD_RY = 0.093
HEAD_CY = 0.006

# --- LEFT arm ---------------------------------------------------------------
SHOULDER_L = V(0.195, 0.027, 1.585)
ELBOW_L = V(0.442, 0.089, 1.449)
WRIST_L = V(0.659, 0.049, 1.306)
HAND_END_L = V(0.723, 0.041, 1.258)
CLAV_L = V(0.018, -0.068, 1.605)

# --- LEFT leg ---------------------------------------------------------------
HIP_L = V(0.098, 0.012, 1.072)
KNEE_L = V(0.098, -0.029, 0.537)
ANKLE_L = V(0.098, 0.016, 0.085)
FOOT_L = V(0.098, -0.093, 0.017)
TOE_L = V(0.098, -0.161, 0.017)

HEIGHT = 1.80


# --- body cross-section profile (z, rx, ry, cy) ----------------------------
TORSO_PROFILE = [
    (0.890, 0.146, 0.106, 0.024),
    (0.974, 0.152, 0.110, 0.018),
    (1.050, 0.142, 0.100, 0.014),
    (1.120, 0.125, 0.090, 0.010),
    (1.176, 0.118, 0.086, 0.008),
    (1.240, 0.130, 0.096, 0.006),
    (1.300, 0.150, 0.108, 0.006),
    (1.360, 0.166, 0.114, 0.008),
    (1.420, 0.175, 0.110, 0.012),
    (1.460, 0.160, 0.098, 0.016),
    (1.490, 0.110, 0.082, 0.018),
    (1.505, 0.070, 0.066, 0.018),
    (1.530, 0.052, 0.055, 0.014),
    (1.575, 0.047, 0.050, 0.010),
    (1.605, 0.046, 0.050, 0.008),
]


def torso_at(z):
    """Interpolate (rx, ry, cy) of the body at height z."""
    P = TORSO_PROFILE
    if z <= P[0][0]:
        return P[0][1], P[0][2], P[0][3]
    if z >= P[-1][0]:
        return P[-1][1], P[-1][2], P[-1][3]
    for i in range(len(P) - 1):
        z0, rx0, ry0, cy0 = P[i]
        z1, rx1, ry1, cy1 = P[i + 1]
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            return rx0 + (rx1 - rx0) * t, ry0 + (ry1 - ry0) * t, cy0 + (cy1 - cy0) * t
    return P[-1][1], P[-1][2], P[-1][3]


def lerp3(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
