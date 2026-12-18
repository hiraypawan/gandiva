// Keyboard + mouse (+ touch) input, with per-frame edge detection, input
// buffering, pointer-lock handling for the duel camera and a minimal touch
// layer (virtual stick, drag-look, action buttons) that feeds the same state.

const BUFFER_MS = 150;
// POWER cycles: plain gada first, then the twelve astras (so touch players can
// always return to the stick). The HUD hotbar slots are also tappable.
const TOUCH_POWER_KEYS = ['KeyQ', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];

let _touchCssDone = false;
function injectTouchCSS() {
  if (_touchCssDone) return;
  _touchCssDone = true;
  const st = document.createElement('style');
  st.id = 'astra-touch-css';
  st.textContent = `
    .t-root { position:fixed; inset:0; z-index:15; pointer-events:none; display:none; touch-action:none;
      user-select:none; -webkit-user-select:none; font-family:Cinzel,Georgia,serif; }
    .t-stick { position:absolute; left:calc(20px + env(safe-area-inset-left)); bottom:calc(22px + env(safe-area-inset-bottom));
      width:132px; height:132px; border-radius:50%; border:1px solid rgba(215,168,59,.6);
      background:radial-gradient(circle,rgba(40,26,12,.5),rgba(12,8,4,.58)); pointer-events:auto; touch-action:none; }
    .t-knob { position:absolute; left:50%; top:50%; width:52px; height:52px; margin:-26px 0 0 -26px; border-radius:50%;
      background:radial-gradient(circle,#f0c060,#8a5a18); box-shadow:0 0 14px rgba(255,180,80,.5); pointer-events:none; }
    .t-pad { position:absolute; right:calc(16px + env(safe-area-inset-right)); bottom:calc(18px + env(safe-area-inset-bottom));
      display:grid; grid-template-columns:repeat(3,62px); gap:9px; pointer-events:none; }
    .t-btn { pointer-events:auto; touch-action:none; height:52px; border-radius:11px; border:1px solid rgba(215,168,59,.65);
      color:#f6e2b8; font-size:11px; letter-spacing:.08em; display:flex; align-items:center; justify-content:center;
      background:rgba(30,18,8,.72); text-shadow:0 1px 2px #000; box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
    .t-btn.wide { grid-column:span 2; background:radial-gradient(circle,rgba(255,150,50,.4),rgba(60,30,8,.75)); }
    .t-btn:active, .t-btn.down { filter:brightness(1.45); }
    @media (max-height: 440px) {
      .t-stick { width:108px; height:108px; left:calc(14px + env(safe-area-inset-left)); bottom:calc(12px + env(safe-area-inset-bottom)); }
      .t-knob { width:42px; height:42px; margin:-21px 0 0 -21px; }
      .t-pad { grid-template-columns:repeat(3,52px); gap:7px; right:calc(12px + env(safe-area-inset-right)); bottom:calc(12px + env(safe-area-inset-bottom)); }
      .t-btn { height:44px; font-size:10px; }
    }
  `;
  document.head.appendChild(st);
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.buffered = new Map(); // code -> timestamp
    this.mouse = { dx: 0, dy: 0, left: false, right: false };
    this.mousePressed = { left: false, right: false };
    this.wheel = 0;
    this.locked = false;
    this.lockBlocked = false; // pointer lock refused / unavailable in this browser
    this.enabled = true;
    this.touchMode = false;

    this._onKeyDown = (e) => {
      if (!this.enabled || e.target?.closest?.('input,textarea,select,button,[contenteditable="true"]')) return;
      if (!this.down.has(e.code)) {
        this.pressed.add(e.code);
        this.buffered.set(e.code, performance.now());
      }
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    };
    this._onKeyUp = (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    };
    this._onMouseDown = (e) => {
      if (!this.enabled || e.target !== this.canvas || e.sourceCapabilities?.firesTouchEvents) return;
      if (e.button === 0) { this.mouse.left = true; this.mousePressed.left = true; }
      if (e.button === 2) { this.mouse.right = true; this.mousePressed.right = true; }
    };
    this._onMouseUp = (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    };
    this._onMouseMove = (e) => {
      if (!this.locked) return;
      this.mouse.dx += e.movementX;
      this.mouse.dy += e.movementY;
    };
    this._onWheel = (e) => { this.wheel += Math.sign(e.deltaY); };
    this._onLockChange = () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) this.down.clear();
      window.dispatchEvent(new CustomEvent('pointerlock', { detail: this.locked }));
    };
    this._onContext = (e) => e.preventDefault();
    this._onBlur = () => this.reset();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('pagehide', this._onBlur);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    document.addEventListener('pointerlockchange', this._onLockChange);
    this._onLockError = () => { this.lockBlocked = true; };
    document.addEventListener('pointerlockerror', this._onLockError);
    canvas.addEventListener('contextmenu', this._onContext);

    // Touch devices: build the on-screen controls (hidden until the fight starts).
    try {
      this.touchMode = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
        || (('ontouchstart' in window) && (navigator.maxTouchPoints || 0) > 0);
    } catch { this.touchMode = false; }
    if (this.touchMode) this._buildTouch();
  }

  // ------------------------------------------------------------ fixed-step input
  /** View for extra fixed sub-steps within one frame: held state passes through,
   *  one-shot edges (wasPressed / consume / mousePressed) are suppressed. */
  repeatView() {
    if (!this._repeatView) {
      const self = this;
      this._repeatView = {
        mouse: { get left() { return self.mouse.left; }, get right() { return self.mouse.right; }, dx: 0, dy: 0 },
        mousePressed: { left: false, right: false },
        touchMode: self.touchMode,
        isDown: (c) => self.isDown(c),
        wasPressed: () => false,
        consume: () => false,
        consumeAny: () => null,
        requestLock: () => {},
        setTouchVisible: () => {},
      };
    }
    return this._repeatView;
  }

  /** Drop pending one-shot input (pause / resume / state changes). */
  clearEdges() {
    this.pressed.clear();
    this.released.clear();
    this.buffered.clear();
    this.mousePressed.left = false;
    this.mousePressed.right = false;
    this.wheel = 0;
    this.mouse.dx = 0;
    this.mouse.dy = 0;
  }

  reset() {
    this.down.clear(); this.mouse.left = this.mouse.right = false; this.clearEdges();
    this._resetTouches?.();
  }

  requestLock() {
    if (this.locked || this.touchMode || this.lockBlocked) return;
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => { this.lockBlocked = true; });
      else if (!this.canvas.requestPointerLock) this.lockBlocked = true;
    } catch { this.lockBlocked = true; /* lock unavailable (embedded / headless) */ }
  }

  /** View while the mouse is not captured yet: look and keys pass through, but
   *  the click that grabs the pointer cannot also start an attack. */
  noFireView() {
    if (!this._noFireView) {
      const self = this;
      this._noFireView = {
        mouse: {
          get left() { return false; }, get right() { return self.mouse.right; },
          get dx() { return self.mouse.dx; }, get dy() { return self.mouse.dy; },
        },
        mousePressed: { get left() { return false; }, get right() { return self.mousePressed.right; } },
        touchMode: self.touchMode,
        isDown: (c) => self.isDown(c),
        wasPressed: (c) => self.wasPressed(c),
        consume: (c) => self.consume(c),
        consumeAny: (c) => self.consumeAny(c),
        requestLock: () => {},
        setTouchVisible: () => {},
      };
    }
    return this._noFireView;
  }

  isDown(code) { return this.down.has(code); }
  wasPressed(code) { return this.pressed.has(code); }

  /** Consume a buffered press (input buffering for combo windows). */
  consume(code) {
    const t = this.buffered.get(code);
    if (t === undefined) return false;
    if (performance.now() - t > BUFFER_MS) { this.buffered.delete(code); return false; }
    this.buffered.delete(code);
    return true;
  }

  consumeAny(codes) {
    for (const c of codes) if (this.consume(c)) return c;
    return null;
  }

  /** Any key code held in a list, edge-triggered. */
  peekPressed() { return [...this.pressed]; }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    this.mousePressed.left = false;
    this.mousePressed.right = false;
    this.wheel = 0;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('pointerlockchange', this._onLockChange);
    document.removeEventListener('pointerlockerror', this._onLockError);
    this.touchRoot?.remove();
  }

  // ------------------------------------------------------------ touch controls
  _pressCode(code) {
    if (!this.down.has(code)) this.pressed.add(code);
    this.buffered.set(code, performance.now());
    this.down.add(code);
  }

  _releaseCode(code) { this.down.delete(code); this.released.add(code); }

  _applyStick(nx, ny) {
    const codes = [['KeyW', ny < -0.28], ['KeyS', ny > 0.28], ['KeyA', nx < -0.28], ['KeyD', nx > 0.28], ['ShiftLeft', Math.hypot(nx, ny) > 0.86]];
    for (const [code, on] of codes) {
      if (on) { if (!this.down.has(code)) this.down.add(code); }
      else if (this.down.has(code)) this.down.delete(code);
    }
  }

  _buildTouch() {
    injectTouchCSS();
    const root = document.createElement('div');
    root.className = 't-root';
    root.innerHTML = `
      <div class="t-stick" data-stick><div class="t-knob" data-knob></div></div>
      <div class="t-pad">
        <button type="button" class="t-btn" data-btn="power">POWER</button>
        <button type="button" class="t-btn" data-btn="focus">FOCUS</button>
        <button type="button" class="t-btn" data-btn="parry">PARRY</button>
        <button type="button" class="t-btn wide" data-btn="strike">STRIKE</button>
        <button type="button" class="t-btn" data-btn="dodge">DODGE</button>
        <button type="button" class="t-btn" data-btn="jump">JUMP</button>
      </div>`;
    document.body.appendChild(root);
    this.touchRoot = root;
    const stick = root.querySelector('[data-stick]');
    const knob = root.querySelector('[data-knob]');
    let stickId = null;

    const stickMove = (t) => {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = (t.clientX - cx) / (r.width * 0.42), dy = (t.clientY - cy) / (r.height * 0.42);
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      const travel = r.width * 0.3;
      knob.style.transform = `translate(${dx * travel}px, ${dy * travel}px)`;
      this._applyStick(dx, dy);
    };
    const stickEnd = () => {
      stickId = null; knob.style.transform = ''; this._applyStick(0, 0);
    };
    stick.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (stickId !== null) return;
      const t = e.changedTouches[0]; stickId = t.identifier; stickMove(t);
    }, { passive: false });
    stick.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === stickId) stickMove(t);
    }, { passive: false });
    const endStick = (e) => {
      for (const t of e.changedTouches) if (t.identifier === stickId) stickEnd();
    };
    stick.addEventListener('touchend', endStick);
    stick.addEventListener('touchcancel', endStick);

    // drag-look anywhere on the canvas (preventDefault stops iOS bounce/zoom)
    let lookId = null, lx = 0, ly = 0;
    this._resetTouches = () => { stickEnd(); lookId = null; root.querySelectorAll('[data-btn]').forEach(el => { el.classList.remove('down'); el._touchId = null; }); };
    this.canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (lookId === null && e.changedTouches.length) {
        const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY;
      }
    }, { passive: false });
    this.canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier !== lookId) continue;
        const k = 1.6;
        this.mouse.dx += (t.clientX - lx) * k;
        this.mouse.dy += (t.clientY - ly) * k;
        lx = t.clientX; ly = t.clientY;
      }
    }, { passive: false });
    const endLook = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
    this.canvas.addEventListener('touchend', endLook);
    this.canvas.addEventListener('touchcancel', endLook);

    // action buttons
    let powerIdx = -1;
    for (const el of root.querySelectorAll('[data-btn]')) {
      const name = el.dataset.btn;
      const down = (e) => {
        e.preventDefault();
        if (el._touchId != null) return;
        el._touchId = e.changedTouches[0]?.identifier;
        el.classList.add('down');
        if (name === 'strike') { this.mouse.left = true; this.mousePressed.left = true; }
        else if (name === 'focus') { this.mouse.right = true; this.mousePressed.right = true; }
        else if (name === 'jump') this._pressCode('Space');
        else if (name === 'dodge') this._pressCode('KeyC');
        else if (name === 'parry') this._pressCode('KeyF');
        else if (name === 'power') {
          powerIdx = (powerIdx + 1) % TOUCH_POWER_KEYS.length;
          this._pressCode(TOUCH_POWER_KEYS[powerIdx]);
        }
      };
      const up = (e) => {
        e.preventDefault();
        if (!Array.from(e.changedTouches).some(t => t.identifier === el._touchId)) return;
        el._touchId = null;
        el.classList.remove('down');
        if (name === 'strike') this.mouse.left = false;
        else if (name === 'focus') this.mouse.right = false;
        else if (name === 'jump') this._releaseCode('Space');
        else if (name === 'dodge') this._releaseCode('KeyC');
        else if (name === 'parry') this._releaseCode('KeyF');
        else if (name === 'power') this._releaseCode(TOUCH_POWER_KEYS[powerIdx]);
      };
      el.addEventListener('touchstart', down, { passive: false });
      el.addEventListener('touchend', up);
      el.addEventListener('touchcancel', up);
      // no long-press context menu / callout on the action pad (Android + iOS)
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setTouchVisible(v) {
    if (!this.touchRoot) return;
    this.touchRoot.style.display = v ? 'block' : 'none';
    if (!v) this.reset();
  }
}
