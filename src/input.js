// Multi-touch input: main pointer = hold + drag-steer, DIVE button is a
// separate pointer, keys for desktop. Produces a plain {hold,steer,dive}
// snapshot the simulation consumes; no game logic lives here.
export class Input {
  constructor(canvas, diveBtn, hooks = {}) {
    this.hold = false; this.steer = 0; this.dive = false;
    this.keys = new Set();
    this.mainPointer = null; this.startX = 0;
    this.hooks = hooks;

    canvas.addEventListener('pointerdown', e => {
      if (this.mainPointer !== null) return;
      this.mainPointer = e.pointerId; this.startX = e.clientX;
      this.hold = true; this.steer = 0;
      canvas.setPointerCapture?.(e.pointerId);
      hooks.onFirstTouch?.();
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId !== this.mainPointer) return;
      const dx = e.clientX - this.startX;
      this.steer = Math.max(-1, Math.min(1, dx / 64));
    });
    const end = e => {
      if (e.pointerId !== this.mainPointer) return;
      this.mainPointer = null; this.hold = false; this.steer = 0;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    const diveOn = e => { e.preventDefault(); e.stopPropagation(); this.dive = true; diveBtn.classList.add('on'); };
    const diveOff = e => { e.preventDefault(); this.dive = false; diveBtn.classList.remove('on'); };
    diveBtn.addEventListener('pointerdown', diveOn);
    diveBtn.addEventListener('pointerup', diveOff);
    diveBtn.addEventListener('pointercancel', diveOff);
    diveBtn.addEventListener('pointerleave', diveOff);

    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { e.preventDefault(); hooks.onFirstTouch?.(); }
      if (e.code === 'KeyP' || e.code === 'Escape') hooks.onPause?.();
      if (e.code === 'KeyR') hooks.onRestart?.();
      if (e.code === 'KeyM') hooks.onMute?.();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('contextmenu', e => e.preventDefault());
  }

  snapshot() {
    const k = this.keys;
    let steer = this.steer;
    if (k.has('KeyA') || k.has('ArrowLeft')) steer = -1;
    if (k.has('KeyD') || k.has('ArrowRight')) steer = 1;
    return {
      hold: this.hold || k.has('Space'),
      steer,
      dive: this.dive || k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyS') || k.has('ArrowDown'),
    };
  }
}

let gestureSeen = false;
addEventListener('pointerdown', () => { gestureSeen = true; }, { once: true });
export const haptic = pattern => {
  if (!gestureSeen) return;
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
};
