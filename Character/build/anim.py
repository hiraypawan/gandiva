"""Six in-place locomotion actions on the Rigify controls (IDLE/WALK/RUN/CROUCH/JUMP/FLY)."""
import bpy, math
from animlib import rot_world, move_world, reset_pose, new_action, finish_action, set_ik_fk

TAU = math.tau


def sin(x):
    return math.sin(x)


def cos(x):
    return math.cos(x)


def sstep(a, b, x):
    if a == b:
        return 0.0 if x < a else 1.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Pose:
    def __init__(self):
        self.rot_ = {}
        self.loc_ = {}

    def rot(self, c, rx=0.0, ry=0.0, rz=0.0):
        self.rot_[c] = (rx, ry, rz)
        return self

    def loc(self, c, dx=0.0, dy=0.0, dz=0.0):
        self.loc_[c] = (dx, dy, dz)
        return self


def bake(rig, name, frames, fn, loop=True):
    reset_pose(rig)
    set_ik_fk(rig, legs_ik=True, arms_ik=False)
    act = new_action(rig, name, frames, loop)
    total = frames + (1 if loop else 0)
    for k in range(total):
        f = 1 + k
        t = (f - 1) / frames
        ph = (t % 1.0) if loop else min(1.0, t)
        p = fn(ph, f, frames)
        for c, (rx, ry, rz) in p.rot_.items():
            rot_world(rig, c, rx, ry, rz, frame=f)
        for c, (dx, dy, dz) in p.loc_.items():
            move_world(rig, c, dx, dy, dz, frame=f)
    finish_action(rig, act, frames, loop)
    return act


def _arms_relaxed(p, adduct=26.0, bend=14.0, lean=0.0):
    """Base arm pose: bring the A-pose arms down near the body."""
    p.rot('upper_arm_fk.L', 0, adduct, 0)
    p.rot('upper_arm_fk.R', 0, -adduct, 0)
    p.rot('forearm_fk.L', -bend, 0, 0)
    p.rot('forearm_fk.R', -bend, 0, 0)


# ==========================================================================
def pose_idle(ph, f, n):
    a = ph * TAU
    p = Pose()
    breath = sin(a)
    p.loc('torso', 0.0, 0.0, 0.004 * breath - 0.002)
    p.rot('torso', 1.2 + 0.6 * breath, 0.0, 0.0)
    p.rot('hips', 0.0, 0.8 * sin(a), 1.2 * sin(a + 0.4))
    p.rot('spine_fk', 0.8 + 0.9 * breath, 0.0, 0.0)
    p.rot('chest', 0.6 + 1.2 * breath, 0.0, 0.8 * sin(a + 0.6))
    p.rot('neck', -1.0 - 0.5 * breath, 0.0, 1.5 * sin(a * 0.5 + 0.3))
    p.rot('head', -1.5 - 0.6 * breath, 0.6 * sin(a * 0.5), 2.2 * sin(a * 0.5 + 0.9))
    p.rot('shoulder.L', 0.0, 0.0, 1.0 * breath)
    p.rot('shoulder.R', 0.0, 0.0, -1.0 * breath)
    _arms_relaxed(p, 27.0 + 0.8 * breath, 16.0 + 1.5 * breath)
    p.rot('upper_arm_fk.L', 1.5 * sin(a + 0.8), 27.0 + 0.8 * breath, 0.0)
    p.rot('upper_arm_fk.R', 1.5 * sin(a + 0.8), -27.0 - 0.8 * breath, 0.0)
    p.loc('foot_ik.L', 0.0, 0.0, 0.0)
    p.loc('foot_ik.R', 0.0, 0.0, 0.0)
    return p


# ==========================================================================
def _walk_leg(ph, amp=0.22, lift=0.075, stride=0.5):
    """Return (dy, dz, pitch) for a foot at phase ph (0 = front contact)."""
    a = ph * TAU
    # stance: ph 0..0.5 foot glides back; swing: 0.5..1 lifts and comes forward
    if ph < stride:
        s = ph / stride
        dy = -amp + 2 * amp * s
        dz = 0.0
        pitch = 0.0 - 14.0 * sstep(0.75, 1.0, s)
    else:
        s = (ph - stride) / (1 - stride)
        dy = amp * cos(s * math.pi)
        dz = lift * sin(s * math.pi) ** 0.9
        pitch = -18.0 * sin(s * math.pi) + 10.0 * (1 - s)
    return dy, dz, pitch


def pose_walk(ph, f, n):
    p = Pose()
    a = ph * TAU
    ldy, ldz, lpitch = _walk_leg(ph)
    rdy, rdz, rpitch = _walk_leg((ph + 0.5) % 1.0)
    p.loc('foot_ik.L', 0.0, ldy, ldz)
    p.loc('foot_ik.R', 0.0, rdy, rdz)
    p.rot('foot_ik.L', lpitch, 0, 0)
    p.rot('foot_ik.R', rpitch, 0, 0)
    # body: double-frequency bob (low at contacts), lateral shift toward stance leg
    bob = -0.018 * cos(2 * a) - 0.004
    shift = 0.022 * sin(a)
    p.loc('torso', shift, 0.0, bob)
    p.rot('torso', 2.5, -2.2 * sin(a), 0.0)
    p.rot('hips', 1.5, 3.5 * sin(a), -6.0 * cos(a))
    p.rot('spine_fk', 1.5, -1.5 * sin(a), 3.0 * cos(a))
    p.rot('spine_fk.001', 1.0, 0.0, 3.0 * cos(a))
    p.rot('chest', 1.0, 0.0, 5.0 * cos(a + 0.15))
    p.rot('neck', -2.0, 0.0, -2.0 * cos(a))
    p.rot('head', -1.5 + 0.8 * cos(2 * a), 0.0, -3.0 * cos(a + 0.1))
    # arms counter-swing (left arm swings back when left leg is forward)
    sw = 26.0 * cos(a)
    p.rot('shoulder.L', 0.0, 0.0, -2.0 * cos(a))
    p.rot('shoulder.R', 0.0, 0.0, -2.0 * cos(a))
    p.rot('upper_arm_fk.L', sw, 25.0, 0.0)
    p.rot('upper_arm_fk.R', -sw, -25.0, 0.0)
    p.rot('forearm_fk.L', -22.0 - 12.0 * max(0.0, -cos(a)), 0.0, 0.0)
    p.rot('forearm_fk.R', -22.0 - 12.0 * max(0.0, cos(a)), 0.0, 0.0)
    p.rot('hand_fk.L', -6.0, 0.0, 0.0)
    p.rot('hand_fk.R', -6.0, 0.0, 0.0)
    return p


# ==========================================================================
def pose_run(ph, f, n):
    p = Pose()
    a = ph * TAU
    ldy, ldzn, lp = _walk_leg(ph, amp=0.34, lift=0.16, stride=0.36)
    rdy, rdzn, rp = _walk_leg((ph + 0.5) % 1.0, amp=0.34, lift=0.16, stride=0.36)
    # a short flight phase right after each push-off
    fly = 0.055 * max(0.0, sin(a * 2 + 0.5))
    p.loc('foot_ik.L', 0.0, ldy, ldzn + fly * 0.4)
    p.loc('foot_ik.R', 0.0, rdy, rdzn + fly * 0.4)
    p.rot('foot_ik.L', lp * 1.5, 0, 0)
    p.rot('foot_ik.R', rp * 1.5, 0, 0)
    bob = -0.030 * cos(2 * a) - 0.030 + fly
    p.loc('torso', 0.014 * sin(a), -0.02, bob)
    p.rot('torso', 13.0, -3.0 * sin(a), 0.0)
    p.rot('hips', 5.0, 5.0 * sin(a), -11.0 * cos(a))
    p.rot('spine_fk', 4.0, -2.0 * sin(a), 5.0 * cos(a))
    p.rot('spine_fk.001', 3.0, 0.0, 4.0 * cos(a))
    p.rot('chest', 2.5, 0.0, 9.0 * cos(a + 0.2))
    p.rot('neck', -9.0, 0.0, -4.0 * cos(a))
    p.rot('head', -6.0 + 1.5 * cos(2 * a), 0.0, -5.0 * cos(a + 0.1))
    sw = 48.0 * cos(a)
    p.rot('shoulder.L', 0.0, 0.0, -4.0 * cos(a))
    p.rot('shoulder.R', 0.0, 0.0, -4.0 * cos(a))
    p.rot('upper_arm_fk.L', sw - 6.0, 22.0, 0.0)
    p.rot('upper_arm_fk.R', -sw - 6.0, -22.0, 0.0)
    p.rot('forearm_fk.L', -68.0 - 20.0 * max(0.0, -cos(a)), 0.0, 0.0)
    p.rot('forearm_fk.R', -68.0 - 20.0 * max(0.0, cos(a)), 0.0, 0.0)
    p.rot('hand_fk.L', -10.0, 0.0, 0.0)
    p.rot('hand_fk.R', -10.0, 0.0, 0.0)
    return p


# ==========================================================================
def _crouch_pose(p, bob=0.0, sway=0.0, lean=0.0, twist=0.0):
    p.loc('torso', sway, 0.02, -0.33 + bob)
    p.rot('torso', 20.0 + lean, -2.0 * sway * 40.0, twist)
    p.rot('hips', 14.0, 0.0, twist * 0.5)
    p.rot('spine_fk', 8.0, 0.0, 0.0)
    p.rot('spine_fk.001', 7.0, 0.0, 0.0)
    p.rot('chest', 5.0, 0.0, twist * 0.5)
    p.rot('neck', -16.0, 0.0, -twist * 0.4)
    p.rot('head', -12.0, 0.0, -twist * 0.5)
    p.rot('shoulder.L', 0.0, 0.0, 0.0)
    p.rot('shoulder.R', 0.0, 0.0, 0.0)
    return p


def pose_crouch(ph, f, n):
    """0..0.375: crouch idle (breathing); 0.375..1: crouch walk, two in-place steps."""
    p = Pose()
    if ph < 0.375:
        t = ph / 0.375
        a = t * TAU
        breath = sin(a)
        _crouch_pose(p, bob=0.010 * breath, lean=0.8 * breath)
        p.loc('foot_ik.L', 0.02, -0.03, 0.0)
        p.loc('foot_ik.R', -0.02, 0.05, 0.0)
        p.rot('foot_ik.L', 0.0, 0.0, 0.0)
        p.rot('foot_ik.R', 0.0, 0.0, 0.0)
        p.rot('upper_arm_fk.L', -24.0 + 1.5 * breath, 20.0, 0.0)
        p.rot('upper_arm_fk.R', -24.0 + 1.5 * breath, -20.0, 0.0)
        p.rot('forearm_fk.L', -52.0, 0.0, 0.0)
        p.rot('forearm_fk.R', -52.0, 0.0, 0.0)
        p.rot('hand_fk.L', -12.0, 0.0, 0.0)
        p.rot('hand_fk.R', -12.0, 0.0, 0.0)
    else:
        t = (ph - 0.375) / 0.625
        a = t * TAU
        # two steps per loop: left foot at t=0.25, right at t=0.75 (slow, low)
        def step(phase):
            if phase < 0.5:
                s = phase / 0.5
                return -0.10 + 0.20 * s, 0.0, 0.0
            s = (phase - 0.5) / 0.5
            return 0.10 * cos(s * math.pi), 0.045 * sin(s * math.pi), -10.0 * sin(s * math.pi)
        ldy, ldz, lp = step(t)
        rdy, rdz, rp = step((t + 0.5) % 1.0)
        _crouch_pose(p, bob=-0.012 * cos(2 * a) + 0.004, sway=0.016 * sin(a), twist=-7.0 * cos(a))
        p.loc('foot_ik.L', 0.03, ldy, ldz)
        p.loc('foot_ik.R', -0.03, rdy, rdz)
        p.rot('foot_ik.L', lp, 0.0, 0.0)
        p.rot('foot_ik.R', rp, 0.0, 0.0)
        sw = 16.0 * cos(a)
        p.rot('upper_arm_fk.L', -26.0 + sw, 20.0, 0.0)
        p.rot('upper_arm_fk.R', -26.0 - sw, -20.0, 0.0)
        p.rot('forearm_fk.L', -56.0, 0.0, 0.0)
        p.rot('forearm_fk.R', -56.0, 0.0, 0.0)
        p.rot('hand_fk.L', -12.0, 0.0, 0.0)
        p.rot('hand_fk.R', -12.0, 0.0, 0.0)
    return p


# ==========================================================================
def pose_jump(t, f, n):
    """t in [0,1]: anticipation -> launch -> apex -> descent -> land -> recover."""
    p = Pose()
    # piecewise timing
    anti = sstep(0.0, 0.16, t) * (1 - sstep(0.16, 0.24, t))
    launch = sstep(0.16, 0.26, t)
    height = 0.0
    if 0.24 <= t < 0.34:
        height = 0.40 * sstep(0.24, 0.34, t)
    elif 0.34 <= t <= 0.52:
        height = 0.40
    elif 0.52 < t <= 0.76:
        height = 0.40 * (1 - sstep(0.52, 0.76, t)) ** 1.6
    land = sstep(0.76, 0.82, t) * (1 - sstep(0.82, 0.93, t))
    settle = sstep(0.82, 0.95, t) * (1 - sstep(0.95, 1.0, t))
    crouch_amt = 0.16 * anti + 0.15 * land + 0.05 * settle

    tuck = 0.0
    if 0.30 < t < 0.56:
        tuck = 0.10 * sin(sstep(0.30, 0.56, t) * math.pi)

    p.loc('torso', 0.0, 0.0, height - crouch_amt)
    lean = 18.0 * anti + 8.0 * launch * (1 - land) + 16.0 * land + 6.0 * settle - 6.0 * tuck * 8
    p.rot('torso', lean, 0.0, 0.0)
    p.rot('hips', 8.0 * anti + 6.0 * land - 6.0 * tuck, 0.0, 0.0)
    p.rot('spine_fk', 6.0 * anti + 4.0 * land, 0.0, 0.0)
    p.rot('spine_fk.001', 5.0 * anti + 3.0 * land, 0.0, 0.0)
    p.rot('chest', 4.0 * anti - 6.0 * tuck * 2, 0.0, 0.0)
    p.rot('neck', -10.0 * anti - 4.0 * tuck * 2 + 8.0 * land, 0.0, 0.0)
    p.rot('head', -8.0 * anti - 8.0 * tuck + 6.0 * land, 0.0, 0.0)
    # feet follow the body while airborne
    footz = max(0.0, height + tuck)
    footy = 0.04 * tuck * 4
    p.loc('foot_ik.L', 0.02, footy, footz)
    p.loc('foot_ik.R', -0.02, footy, footz)
    p.rot('foot_ik.L', -22.0 * tuck * 2, 0.0, 0.0)
    p.rot('foot_ik.R', -22.0 * tuck * 2, 0.0, 0.0)
    # arms: swing back in anticipation, drive up at launch, float at apex, out on landing
    arm = 34.0 * anti - 78.0 * launch * (1 - sstep(0.5, 0.78, t)) + 18.0 * land
    p.rot('shoulder.L', 0.0, 0.0, -4.0 * launch)
    p.rot('shoulder.R', 0.0, 0.0, -4.0 * launch)
    p.rot('upper_arm_fk.L', arm, 24.0 - 14.0 * launch, 0.0)
    p.rot('upper_arm_fk.R', arm, -24.0 + 14.0 * launch, 0.0)
    p.rot('forearm_fk.L', -16.0 - 34.0 * launch - 20.0 * land, 0.0, 0.0)
    p.rot('forearm_fk.R', -16.0 - 34.0 * launch - 20.0 * land, 0.0, 0.0)
    p.rot('hand_fk.L', -6.0, 0.0, 0.0)
    p.rot('hand_fk.R', -6.0, 0.0, 0.0)
    return p


# ==========================================================================
def pose_fly(ph, f, n):
    p = Pose()
    a = ph * TAU
    bob = 0.035 * sin(a)
    bank = 9.0 * sin(a + 0.4)          # gentle left/right banking
    pitch = 52.0 + 3.0 * sin(a * 2)
    p.loc('torso', 0.02 * sin(a), 0.0, 0.34 + bob)
    p.rot('torso', pitch, bank, 3.0 * sin(a + 0.4))
    p.rot('hips', -10.0, -bank * 0.4, -3.0 * sin(a + 0.4))
    p.rot('spine_fk', -8.0 + 2.0 * sin(a * 2), 0.0, 0.0)
    p.rot('spine_fk.001', -8.0 + 2.0 * sin(a * 2 + 0.5), 0.0, 0.0)
    p.rot('chest', -8.0, 0.0, 2.0 * sin(a))
    p.rot('neck', -30.0 + 2.0 * sin(a * 2), 0.0, -2.0 * sin(a + 0.4))
    p.rot('head', -24.0 + 2.0 * sin(a * 2), 0.0, -2.0 * sin(a + 0.4))
    # legs trail behind and slightly bent, drifting with the bank
    p.loc('foot_ik.L', 0.03, 0.40 + 0.05 * sin(a), 0.14 + 0.03 * sin(a + 0.5))
    p.loc('foot_ik.R', -0.03, 0.44 - 0.05 * sin(a), 0.12 + 0.03 * sin(a + 1.0))
    p.rot('foot_ik.L', 30.0, 0.0, 0.0)
    p.rot('foot_ik.R', 30.0, 0.0, 0.0)
    # arms swept back like folded wings, subtle feathering
    p.rot('shoulder.L', 0.0, 0.0, 6.0)
    p.rot('shoulder.R', 0.0, 0.0, -6.0)
    p.rot('upper_arm_fk.L', 58.0 + 5.0 * sin(a), 6.0 + 3.0 * sin(a + 0.6), 0.0)
    p.rot('upper_arm_fk.R', 58.0 + 5.0 * sin(a), -6.0 - 3.0 * sin(a + 0.6), 0.0)
    p.rot('forearm_fk.L', -12.0 - 6.0 * sin(a + 0.8), 0.0, 0.0)
    p.rot('forearm_fk.R', -12.0 - 6.0 * sin(a + 0.8), 0.0, 0.0)
    p.rot('hand_fk.L', 6.0 + 4.0 * sin(a + 1.0), 0.0, 0.0)
    p.rot('hand_fk.R', 6.0 + 4.0 * sin(a + 1.0), 0.0, 0.0)
    return p



# ==========================================================================
def pose_attack(t, f, n):
    """COMBAT_ATTACK: coiled wind-up -> clawing slash across the body -> follow-through -> recover."""
    p = Pose()
    wind = sstep(0.0, 0.14, t) * (1 - sstep(0.14, 0.24, t))
    strike = sstep(0.14, 0.30, t)
    follow = sstep(0.30, 0.46, t) * (1 - sstep(0.62, 0.86, t))
    back = sstep(0.72, 0.98, t)
    twist = -34.0 * wind + 34.0 * strike + 14.0 * follow - 14.0 * back * 0.6
    crouch = 0.07 * wind + 0.10 * strike + 0.05 * follow
    lean = -4.0 * wind + 16.0 * strike + 7.0 * follow
    p.loc('torso', 0.02 * twist / 34.0, -0.05 * strike + 0.02 * wind, -crouch)
    p.rot('torso', lean, 0.0, twist)
    p.rot('hips', 3.0 * strike, 0.0, twist * 0.35)
    p.rot('spine_fk', 3.0 * strike - 3.0 * wind, 0.0, twist * 0.2)
    p.rot('spine_fk.001', 2.0 * strike, 0.0, twist * 0.2)
    p.rot('chest', 3.0 * strike - 4.0 * wind, 0.0, twist * 0.25)
    p.rot('neck', -3.0 * strike, 0.0, -twist * 0.35)
    p.rot('head', -4.0 * strike - 2.0 * wind, 0.0, -twist * 0.45)
    # right arm: wind up behind, slash forward across the body
    rax = 46.0 * wind - 64.0 * strike - 22.0 * follow
    rry = -16.0 * wind - 10.0 * strike + 26.0 * follow
    rrz = 0.0
    p.rot('shoulder.R', 0.0, 0.0, 6.0 * strike - 5.0 * wind)
    p.rot('upper_arm_fk.R', rax, rry, rrz + 10.0 * follow)
    p.rot('forearm_fk.R', -80.0 * wind - 18.0 * strike - 30.0 * follow, 0.0, 0.0)
    p.rot('hand_fk.R', 10.0 * wind - 18.0 * strike - 8.0 * follow, 0.0, 0.0)
    # left arm counterbalance
    p.rot('shoulder.L', 0.0, 0.0, 0.0)
    p.rot('upper_arm_fk.L', -28.0 * strike + 22.0 * wind + 8.0 * follow, 30.0, 0.0)
    p.rot('forearm_fk.L', -24.0 - 30.0 * strike - 18.0 * follow, 0.0, 0.0)
    p.rot('hand_fk.L', -8.0, 0.0, 0.0)
    # lunge step with the left foot
    step = sstep(0.12, 0.30, t) * (1 - sstep(0.68, 0.96, t))
    p.loc('foot_ik.L', 0.02, -0.18 * step, 0.02 * math.sin(math.pi * step))
    p.rot('foot_ik.L', 0.0, 0.0, 0.0)
    p.loc('foot_ik.R', -0.02, 0.06 * step, 0.0)
    p.rot('foot_ik.R', -8.0 * step, 0.0, 0.0)
    return p


# ==========================================================================
def pose_hurt(t, f, n):
    """HURT: sharp recoil, guard hunch, recover."""
    p = Pose()
    recoil = sstep(0.0, 0.10, t) * (1 - sstep(0.10, 0.34, t))
    hunch = sstep(0.16, 0.36, t) * (1 - sstep(0.56, 0.96, t))
    p.loc('torso', -0.03 * recoil + 0.02 * hunch, 0.06 * recoil, -0.04 * recoil - 0.10 * hunch)
    p.rot('torso', -15.0 * recoil + 17.0 * hunch, 5.0 * recoil, 10.0 * recoil - 5.0 * hunch)
    p.rot('hips', -4.0 * recoil + 8.0 * hunch, 0.0, 4.0 * recoil)
    p.rot('spine_fk', -4.0 * recoil + 7.0 * hunch, 0.0, 0.0)
    p.rot('spine_fk.001', -3.0 * recoil + 6.0 * hunch, 0.0, 0.0)
    p.rot('chest', -3.0 * recoil + 5.0 * hunch, 0.0, 4.0 * recoil)
    p.rot('neck', -14.0 * recoil + 10.0 * hunch, 0.0, -5.0 * recoil)
    p.rot('head', -18.0 * recoil + 14.0 * hunch, -4.0 * recoil, -8.0 * recoil)
    p.rot('shoulder.L', 0.0, 0.0, 8.0 * recoil)
    p.rot('shoulder.R', 0.0, 0.0, -8.0 * recoil)
    p.rot('upper_arm_fk.L', 26.0 * recoil - 42.0 * hunch, 38.0 * recoil + 16.0 * hunch, 0.0)
    p.rot('upper_arm_fk.R', 26.0 * recoil - 42.0 * hunch, -38.0 * recoil - 16.0 * hunch, 0.0)
    p.rot('forearm_fk.L', -30.0 * recoil - 96.0 * hunch, 0.0, 0.0)
    p.rot('forearm_fk.R', -30.0 * recoil - 96.0 * hunch, 0.0, 0.0)
    p.rot('hand_fk.L', -14.0 * recoil - 10.0 * hunch, 0.0, 0.0)
    p.rot('hand_fk.R', -14.0 * recoil - 10.0 * hunch, 0.0, 0.0)
    p.loc('foot_ik.L', 0.02, -0.04 * recoil, 0.0)
    p.loc('foot_ik.R', -0.03, 0.12 * recoil, 0.0)
    p.rot('foot_ik.L', 0.0, 0.0, 0.0)
    p.rot('foot_ik.R', -10.0 * recoil, 0.0, 0.0)
    return p


# ==========================================================================
def pose_death(t, f, n):
    """DEATH: hit, stagger, knees buckle, fall onto the back, settle."""
    p = Pose()
    hit = sstep(0.0, 0.10, t) * (1 - sstep(0.10, 0.30, t))
    stagger = sstep(0.10, 0.34, t) * (1 - sstep(0.34, 0.46, t))
    fall = sstep(0.36, 0.72, t)
    settle = sstep(0.72, 0.98, t)
    p.loc('torso', 0.0, 0.06 * hit + 0.16 * fall + 0.02 * settle, -0.04 * hit - 0.12 * stagger - 0.60 * fall - 0.05 * settle)
    p.rot('torso', -18.0 * hit + 14.0 * stagger - 78.0 * fall - 4.0 * settle, 0.0, 8.0 * hit - 6.0 * stagger)
    p.rot('hips', -6.0 * hit + 6.0 * stagger - 6.0 * fall, 0.0, 0.0)
    p.rot('spine_fk', -4.0 * hit + 8.0 * stagger - 6.0 * fall, 0.0, 0.0)
    p.rot('spine_fk.001', -4.0 * hit + 8.0 * stagger - 4.0 * fall, 0.0, 0.0)
    p.rot('chest', -3.0 * hit + 6.0 * stagger - 2.0 * fall, 0.0, 0.0)
    p.rot('neck', -16.0 * hit + 14.0 * stagger + 6.0 * fall + 10.0 * settle, 0.0, 0.0)
    p.rot('head', -20.0 * hit + 16.0 * stagger + 12.0 * fall + 14.0 * settle, 0.0, 6.0 * hit)
    p.rot('shoulder.L', 0.0, 0.0, 6.0 * hit)
    p.rot('shoulder.R', 0.0, 0.0, -6.0 * hit)
    p.rot('upper_arm_fk.L', 20.0 * hit - 8.0 * stagger + 34.0 * fall, 30.0 * hit + 16.0 * stagger + 46.0 * fall, 0.0)
    p.rot('upper_arm_fk.R', 20.0 * hit - 8.0 * stagger + 34.0 * fall, -30.0 * hit - 16.0 * stagger - 46.0 * fall, 0.0)
    p.rot('forearm_fk.L', -28.0 * hit - 40.0 * stagger - 18.0 * fall, 0.0, 0.0)
    p.rot('forearm_fk.R', -28.0 * hit - 40.0 * stagger - 18.0 * fall, 0.0, 0.0)
    p.rot('hand_fk.L', -10.0 * hit + 6.0 * fall, 0.0, 0.0)
    p.rot('hand_fk.R', -10.0 * hit + 6.0 * fall, 0.0, 0.0)
    p.loc('foot_ik.L', 0.03, -0.05 * stagger + 0.02 * fall, 0.04 * fall)
    p.loc('foot_ik.R', -0.03, 0.06 * stagger + 0.02 * fall, 0.04 * fall)
    p.rot('foot_ik.L', -14.0 * fall, 0.0, 0.0)
    p.rot('foot_ik.R', -14.0 * fall, 0.0, 0.0)
    return p


ACTIONS = [
    ('IDLE', 96, pose_idle, True),
    ('WALK', 28, pose_walk, True),
    ('RUN', 18, pose_run, True),
    ('CROUCH', 64, pose_crouch, True),
    ('JUMP', 44, pose_jump, False),
    ('FLY', 48, pose_fly, True),
    ('COMBAT_ATTACK', 40, pose_attack, False),
    ('HURT', 26, pose_hurt, False),
    ('DEATH', 64, pose_death, False),
]


def build_all_actions(rig):
    acts = {}
    for name, frames, fn, loop in ACTIONS:
        acts[name] = bake(rig, name, frames, fn, loop)
        print('ACTION', name, frames, 'frames')
    # push every action to its own NLA track (muted), named like the action
    ad = rig.animation_data
    ad.action = None
    for tr in list(ad.nla_tracks):
        ad.nla_tracks.remove(tr)
    for name, frames, fn, loop in ACTIONS:
        tr = ad.nla_tracks.new()
        tr.name = name
        strip = tr.strips.new(name, 1, acts[name])
        strip.name = name
        strip.action_frame_start = 1
        strip.action_frame_end = frames
        strip.frame_start = 1
        strip.frame_end = frames
        tr.mute = True
        try:
            strip.action_slot = acts[name].slots[0]
        except Exception:
            pass
    return acts
