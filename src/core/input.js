// Keyboard + mouse input, with per-frame edge detection, input buffering and
// pointer-lock handling for the duel camera.

const BUFFER_MS = 150;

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
    this.enabled = true;

    this._onKeyDown = (e) => {
      if (!this.enabled) return;
      if (!this.down.has(e.code)) {
        this.pressed.add(e.code);
        this.buffered.set(e.code, performance.now());
      }
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    };
    this._onKeyUp = (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    };
    this._onMouseDown = (e) => {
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
    this._onBlur = () => { this.down.clear(); this.mouse.left = false; this.mouse.right = false; };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('pointerlockchange', this._onLockChange);
    canvas.addEventListener('contextmenu', this._onContext);
  }

  requestLock() {
    if (!this.locked) this.canvas.requestPointerLock?.();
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
  }
}
