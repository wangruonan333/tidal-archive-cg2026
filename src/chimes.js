// Additive synthesis: a struck bronze bell, with inharmonic partials and decay.
export function ring(ctx, when, f = 293.66, gain = 0.14) {
  for (const [multiple, volume, life] of [
    [0.5, 0.55, 3.5],
    [1, 1, 4.6],
    [1.195, 0.26, 2.35],
    [1.506, 0.28, 3],
    [2.01, 0.22, 1.6],
    [2.74, 0.16, 1.1],
    [4.18, 0.14, 0.48],
  ]) {
    const tone = ctx.createOscillator(),
      amp = ctx.createGain();
    tone.frequency.value = f * multiple;
    amp.gain.setValueAtTime(0.00001, when);
    amp.gain.exponentialRampToValueAtTime(volume * gain, when + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.00001, when + life);
    tone.connect(amp).connect(ctx.destination);
    tone.start(when);
    tone.stop(when + life + 0.01);
  }
}
export const score = [
  [0.5, 220],
  [7.2, 293.66],
  [9, 293.66],
  [10.8, 293.66],
  [26.9, 329.63],
  [43.9, 440],
  [59.95, 493.88],
  [66, 220],
  [73.9, 293.66],
  [75.3, 440],
  [77, 587.33],
];
