// Short UI sounds made with Web Audio, so no audio files are needed offline.

let ctx: AudioContext | null = null;
const config = { enabled: true, volume: 0.6 };

export function configureSound(enabled: boolean, volume: number): void {
  config.enabled = enabled;
  config.volume = Math.max(0, Math.min(1, volume));
}

function audio(): AudioContext | null {
  if (!config.enabled) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, duration: number, type: OscillatorType = 'sine', gain = 0.25): void {
  const a = audio();
  if (!a) return;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t0 = a.currentTime + start;
  const peak = gain * config.volume;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export const sounds = {
  /** Item added. */
  beep(): void {
    tone(1568, 0, 0.09, 'square', 0.12);
  },
  /** Unknown barcode or a refused action. */
  error(): void {
    tone(220, 0, 0.16, 'sawtooth', 0.2);
    tone(196, 0.18, 0.22, 'sawtooth', 0.2);
  },
  /** Needs attention (limit warning, backup problem). */
  warn(): void {
    tone(880, 0, 0.12, 'triangle', 0.22);
    tone(660, 0.14, 0.16, 'triangle', 0.22);
  },
  /** Sale completed. */
  success(): void {
    tone(1046.5, 0, 0.11, 'sine', 0.24);
    tone(1318.5, 0.1, 0.11, 'sine', 0.24);
    tone(1568, 0.2, 0.2, 'sine', 0.24);
  },
  click(): void {
    tone(2200, 0, 0.025, 'square', 0.05);
  },
};
