// DOM HUD + overlays. Reads game state, writes text only when it changes.
const $ = id => document.getElementById(id);

export class UI {
  constructor(hooks) {
    this.hooks = hooks;
    this.el = {
      orbs: $('orbs'), dist: $('dist'), time: $('time'), kmh: $('kmh'),
      score: $('score'), combo: $('combo'), hint: $('hint'), toast: $('toast'),
      title: $('title'), over: $('over'), paused: $('paused'),
      best: $('best'), finalStats: $('finalStats'),
    };
    this.cache = {};
    this.toastTimer = 0;
    $('play').addEventListener('click', () => hooks.onPlay());
    $('again').addEventListener('click', () => hooks.onPlay());
    $('resume').addEventListener('click', () => hooks.onPause());
    $('pause').addEventListener('click', () => hooks.onPause());
    $('restart').addEventListener('click', () => hooks.onRestart());
    $('mute').addEventListener('click', () => hooks.onMute());
    $('share').addEventListener('click', () => hooks.onShare());
  }
  set(key, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    this.el[key].textContent = value;
  }
  showBest(best) {
    this.el.best.textContent = best
      ? `Best: ${best.distance}m · ${best.score} pts · ${best.orbs} orbs`
      : '';
  }
  setPhase(phase) {
    document.body.classList.toggle('playing', phase === 'playing');
    this.el.title.classList.toggle('hidden', phase !== 'title');
    this.el.over.classList.toggle('hidden', phase !== 'over');
    this.el.paused.classList.toggle('hidden', phase !== 'paused');
  }
  toast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), 1100);
  }
  update(sim, runTime, showHint) {
    this.set('orbs', String(sim.orbsCollected));
    this.set('dist', String(Math.floor(sim.distance)));
    const m = Math.floor(runTime / 60), s = Math.floor(runTime % 60);
    this.set('time', `${m}:${String(s).padStart(2, '0')}`);
    this.set('kmh', String(Math.round(sim.speed() * 3.6)));
    this.set('score', String(sim.score));
    this.set('combo', sim.combo > 1 ? `×${Math.min(sim.combo, 8)} combo` : '');
    this.el.hint.style.opacity = showHint ? '1' : '0';
  }
  showFinal(sim, runTime, isBest) {
    const m = Math.floor(runTime / 60), s = Math.floor(runTime % 60);
    this.el.finalStats.innerHTML =
      `${Math.floor(sim.distance)}m · ${sim.score} pts · ${sim.orbsCollected} orbs · ${m}:${String(s).padStart(2, '0')}`
      + (isBest ? '<br><span style="color:#ffd23f">★ New best!</span>' : '');
  }
}
