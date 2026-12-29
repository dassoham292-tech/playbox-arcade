let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  volume = 0.08,
  slideTo?: number,
) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sfx = {
  click(enabled: boolean) {
    if (!enabled) return;
    tone(520, 0.06, 'triangle', 0.06, 360);
  },
  place(enabled: boolean) {
    if (!enabled) return;
    tone(320, 0.09, 'triangle', 0.08, 220);
  },
  flap(enabled: boolean) {
    if (!enabled) return;
    tone(290, 0.09, 'sine', 0.07, 520);
  },
  eat(enabled: boolean) {
    if (!enabled) return;
    tone(560, 0.08, 'triangle', 0.08, 840);
    setTimeout(() => tone(780, 0.1, 'sine', 0.07, 1020), 50);
  },
  score(enabled: boolean) {
    if (!enabled) return;
    tone(660, 0.09, 'sine', 0.07, 880);
  },
  perfect(enabled: boolean) {
    if (!enabled) return;
    tone(523.25, 0.1, 'triangle', 0.08);
    setTimeout(() => tone(659.25, 0.11, 'triangle', 0.08), 55);
    setTimeout(() => tone(783.99, 0.16, 'sine', 0.08), 115);
  },
  thud(enabled: boolean) {
    if (!enabled) return;
    tone(145, 0.12, 'triangle', 0.11, 68);
  },
  win(enabled: boolean) {
    if (!enabled) return;
    tone(523.25, 0.12, 'triangle', 0.08);
    setTimeout(() => tone(659.25, 0.12, 'triangle', 0.08), 90);
    setTimeout(() => tone(783.99, 0.15, 'triangle', 0.09), 180);
    setTimeout(() => tone(1046.5, 0.25, 'sine', 0.09), 280);
  },
  gameOver(enabled: boolean) {
    if (!enabled) return;
    tone(320, 0.16, 'sawtooth', 0.05, 190);
    setTimeout(() => tone(210, 0.24, 'triangle', 0.07, 120), 130);
  },
  pins(enabled: boolean) {
    if (!enabled) return;
    tone(190, 0.1, 'triangle', 0.1, 90);
    setTimeout(() => tone(620, 0.07, 'square', 0.03, 340), 35);
    setTimeout(() => tone(480, 0.09, 'triangle', 0.06, 240), 75);
  },
  dart(enabled: boolean) {
    if (!enabled) return;
    tone(220, 0.055, 'triangle', 0.11, 80);
  },
  coin(enabled: boolean) {
    if (!enabled) return;
    tone(988, 0.06, 'sine', 0.065);
    setTimeout(() => tone(1319, 0.11, 'sine', 0.06), 45);
  },
};
