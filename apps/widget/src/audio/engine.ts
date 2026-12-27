/**
 * Sound, all WebAudio synthesis (GAME.md §9). Every clip is a recipe rendered ONCE with an
 * OfflineAudioContext and cached as an AudioBuffer; playing it is a buffer source with a pan and a
 * playback rate (pitch). No AudioContext exists before the first gesture ("Join the pond").
 *
 * Rules: peaks normalised to -1 dBFS, a 30 Hz high-pass on the master, resume on every gesture,
 * suspend while the page is hidden. Mute and volume per device (lockcroak.mute, lockcroak.vol).
 * The night-pond bed is quiet (-24 dB under the UI sounds) and off by default on phones.
 */
type Recipe = { dur: number; make: (c: BaseAudioContext, out: AudioNode) => void };

const SR = 44100;
const PEAK = 0.89; // -1 dBFS

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

// ---------------------------------------------------------------- building blocks (recipe side)

function env(c: BaseAudioContext, t: number, a: number, peak: number, d: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  return g;
}

function osc(c: BaseAudioContext, out: AudioNode, type: OscillatorType, f0: number, f1: number, t: number, a: number, d: number, vol: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + d);
  const g = env(c, t, a, vol, d);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + a + d + 0.05);
}

let noiseBuf: AudioBuffer | null = null;
function noise(c: BaseAudioContext, out: AudioNode, t: number, dur: number, vol: number, filter: { type: BiquadFilterType; f: number; q?: number }, a = 0.004) {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = c.createBiquadFilter();
  f.type = filter.type;
  f.frequency.value = filter.f;
  f.Q.value = filter.q ?? 1;
  const g = env(c, t, a, vol, dur);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.5);
  s.stop(t + a + dur + 0.05);
}

// ---------------------------------------------------------------- the clips

const R: Record<string, Recipe> = {
  // padlock snaps on: a click of filtered noise and a metallic ping
  lock: { dur: 0.45, make: (c, o) => {
    noise(c, o, 0, 0.03, 0.9, { type: "highpass", f: 2500 });
    osc(c, o, "triangle", 2350, 2300, 0.012, 0.002, 0.35, 0.22);
    osc(c, o, "sine", 3520, 3500, 0.012, 0.002, 0.25, 0.1);
  } },
  // glassy rattle: granular noise bursts through a resonant band-pass
  shake: { dur: 0.75, make: (c, o) => {
    for (let i = 0; i < 14; i++) {
      const t = i * 0.045 + Math.random() * 0.015;
      noise(c, o, t, 0.035, 0.5 * (1 - i / 16), { type: "bandpass", f: 2800 + Math.random() * 2400, q: 18 });
      if (i % 3 === 0) osc(c, o, "sine", 4200 + Math.random() * 900, 4100, t, 0.002, 0.08, 0.05);
    }
  } },
  // key turn: two soft ticks
  key: { dur: 0.22, make: (c, o) => {
    noise(c, o, 0, 0.02, 0.5, { type: "bandpass", f: 3200, q: 4 });
    osc(c, o, "square", 1800, 1600, 0, 0.001, 0.02, 0.05);
    noise(c, o, 0.09, 0.025, 0.6, { type: "bandpass", f: 2400, q: 4 });
    osc(c, o, "square", 1400, 1300, 0.09, 0.001, 0.025, 0.06);
  } },
  // card flip: paper swish
  flip: { dur: 0.25, make: (c, o) => {
    const f = c.createBiquadFilter();
    f.type = "bandpass"; f.Q.value = 1.2;
    f.frequency.setValueAtTime(900, 0);
    f.frequency.exponentialRampToValueAtTime(5000, 0.16);
    f.connect(o);
    noise(c, f, 0, 0.17, 0.9, { type: "highpass", f: 400 }, 0.03);
  } },
  // one pebble: pitched sine, fast decay (pitch via playback rate)
  plink: { dur: 0.25, make: (c, o) => {
    osc(c, o, "sine", 1320, 1250, 0, 0.002, 0.18, 0.5);
    osc(c, o, "sine", 2640, 2600, 0, 0.002, 0.07, 0.15);
  } },
  // check knock: wood block
  knock: { dur: 0.3, make: (c, o) => {
    for (const t of [0, 0.11]) {
      osc(c, o, "sine", 520, 380, t, 0.001, 0.08, 0.6);
      noise(c, o, t, 0.02, 0.4, { type: "bandpass", f: 900, q: 6 });
    }
  } },
  // fold: soft leaf rustle
  fold: { dur: 0.45, make: (c, o) => {
    for (let i = 0; i < 5; i++) noise(c, o, i * 0.05 + Math.random() * 0.02, 0.09, 0.35, { type: "bandpass", f: 1500 + Math.random() * 1500, q: 2 }, 0.02);
  } },
  // croak: a buzzy vowel with a throat-sac wobble (pitch via playback rate per frog)
  croak: { dur: 0.42, make: (c, o) => {
    const lfo = c.createOscillator(); lfo.frequency.value = 28;
    const lg = c.createGain(); lg.gain.value = 22;
    const s = c.createOscillator(); s.type = "sawtooth"; s.frequency.setValueAtTime(150, 0); s.frequency.linearRampToValueAtTime(115, 0.34);
    lfo.connect(lg).connect(s.frequency);
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 700; f.Q.value = 3;
    const g = env(c, 0, 0.02, 0.8, 0.34);
    s.connect(f).connect(g).connect(o);
    s.start(0); lfo.start(0); s.stop(0.4); lfo.stop(0.4);
  } },
  // ribbit: two quick rising croaks
  ribbit: { dur: 0.5, make: (c, o) => {
    for (const [t, f] of [[0, 260], [0.17, 330]] as const) {
      const s = c.createOscillator(); s.type = "square"; s.frequency.setValueAtTime(f, t); s.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.12);
      const fl = c.createBiquadFilter(); fl.type = "bandpass"; fl.frequency.value = 1100; fl.Q.value = 4;
      const g = env(c, t, 0.01, 0.6, 0.12);
      s.connect(fl).connect(g).connect(o); s.start(t); s.stop(t + 0.16);
    }
  } },
  // nervous gulp
  gulp: { dur: 0.3, make: (c, o) => {
    osc(c, o, "sine", 300, 90, 0, 0.01, 0.2, 0.6);
    noise(c, o, 0.02, 0.06, 0.15, { type: "lowpass", f: 600 });
  } },
  // all green: a rising four-note marimba
  marimba: { dur: 1.3, make: (c, o) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const t = i * 0.13;
      osc(c, o, "sine", f, f, t, 0.003, 0.5, 0.45);
      osc(c, o, "sine", f * 4, f * 4, t, 0.002, 0.08, 0.12);
    });
  } },
  // red lock: a low wobbly bloop
  bloop: { dur: 0.9, make: (c, o) => {
    const s = c.createOscillator(); s.type = "sine";
    s.frequency.setValueAtTime(240, 0); s.frequency.exponentialRampToValueAtTime(90, 0.7);
    const lfo = c.createOscillator(); lfo.frequency.value = 9; const lg = c.createGain(); lg.gain.value = 18;
    lfo.connect(lg).connect(s.frequency);
    const g = env(c, 0, 0.02, 0.7, 0.75);
    s.connect(g).connect(o); s.start(0); lfo.start(0); s.stop(0.85); lfo.stop(0.85);
  } },
  // UI tap
  tap: { dur: 0.08, make: (c, o) => osc(c, o, "triangle", 900, 700, 0, 0.002, 0.05, 0.3) },
  // a big win: sparkly arpeggio
  cheer: { dur: 1.0, make: (c, o) => {
    [784, 988, 1175, 1568, 1976].forEach((f, i) => osc(c, o, "triangle", f, f * 1.01, i * 0.07, 0.003, 0.3, 0.25));
    noise(c, o, 0.2, 0.5, 0.08, { type: "highpass", f: 7000 }, 0.1);
  } },
  // the night-pond bed: cricket pulses over a slow pad chord (looped)
  bed: { dur: 8, make: (c, o) => {
    for (const f of [196, 246.94, 293.66, 369.99]) {
      const s = c.createOscillator(); s.type = "sine"; s.frequency.value = f;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.linearRampToValueAtTime(0.06, 2); g.gain.linearRampToValueAtTime(0.06, 6); g.gain.linearRampToValueAtTime(0.0001, 8);
      s.connect(g).connect(o); s.start(0); s.stop(8);
    }
    for (let k = 0; k < 9; k++) {
      const t0 = 0.3 + k * 0.85 + Math.random() * 0.2;
      for (let i = 0; i < 4; i++) noise(c, o, t0 + i * 0.045, 0.02, 0.05, { type: "bandpass", f: 4600, q: 30 }, 0.003);
    }
  } },
};

export type Sfx = keyof typeof R;

// ---------------------------------------------------------------- runtime

class Engine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bedGain: GainNode | null = null;
  private bedSrc: AudioBufferSourceNode | null = null;
  private cache = new Map<string, AudioBuffer>();
  private rendering = new Map<string, Promise<AudioBuffer | null>>();
  muted = ls.get("lockcroak.mute") === "1";
  vol = Math.max(0, Math.min(1, Number(ls.get("lockcroak.vol") ?? "0.8")));
  bedOn = ls.get("lockcroak.bed") === null ? !matchMedia("(pointer: coarse)").matches : ls.get("lockcroak.bed") === "1";

  /** call from a user gesture: creates or resumes the AudioContext */
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const hp = this.ctx.createBiquadFilter();
        hp.type = "highpass"; hp.frequency.value = 30;
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.vol;
        this.master.connect(hp).connect(this.ctx.destination);
        this.bedGain = this.ctx.createGain();
        this.bedGain.gain.value = 0.063; // -24 dB under the UI sounds
        this.bedGain.connect(this.master);
        document.addEventListener("visibilitychange", () => {
          if (!this.ctx) return;
          if (document.hidden) void this.ctx.suspend(); else void this.ctx.resume();
        });
        for (const k of ["tap", "lock", "shake", "key", "flip", "plink", "knock", "fold", "croak"]) void this.buffer(k);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
      if (this.bedOn) this.startBed();
    } catch { /* no audio: the game is fully playable */ }
  }

  private buffer(name: string): Promise<AudioBuffer | null> {
    const have = this.cache.get(name);
    if (have) return Promise.resolve(have);
    const busy = this.rendering.get(name);
    if (busy) return busy;
    const r = R[name];
    if (!r || typeof OfflineAudioContext === "undefined") return Promise.resolve(null);
    const p = (async () => {
      try {
        const oc = new OfflineAudioContext(1, Math.ceil(r.dur * SR), SR);
        const sum = oc.createGain();
        sum.connect(oc.destination);
        r.make(oc, sum);
        const buf = await oc.startRendering();
        const d = buf.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]!));
        if (peak > 0) { const k = PEAK / peak; for (let i = 0; i < d.length; i++) d[i]! *= k; }
        this.cache.set(name, buf);
        return buf;
      } catch { return null; }
    })();
    this.rendering.set(name, p);
    return p;
  }

  /** play a clip; pan -1..1, rate = pitch factor, gain 0..1 */
  play(name: Sfx, o: { pan?: number; rate?: number; gain?: number; delay?: number } = {}) {
    const c = this.ctx;
    if (!c || this.muted || !this.master) return;
    void this.buffer(name).then((buf) => {
      if (!buf || !this.master) return;
      const s = c.createBufferSource();
      s.buffer = buf;
      s.playbackRate.value = o.rate ?? 1;
      const g = c.createGain();
      g.gain.value = o.gain ?? 0.8;
      let node: AudioNode = s.connect(g);
      if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); node = node.connect(p); }
      node.connect(this.master);
      s.start(c.currentTime + (o.delay ?? 0));
    });
  }

  private startBed() {
    const c = this.ctx;
    if (!c || this.bedSrc || !this.bedGain) return;
    void this.buffer("bed").then((buf) => {
      if (!buf || this.bedSrc || !this.bedOn || !this.bedGain) return;
      const s = c.createBufferSource();
      s.buffer = buf; s.loop = true;
      s.connect(this.bedGain);
      s.start();
      this.bedSrc = s;
    });
  }
  private stopBed() { try { this.bedSrc?.stop(); } catch { /* ignore */ } this.bedSrc = null; }

  setMuted(m: boolean) {
    this.muted = m;
    ls.set("lockcroak.mute", m ? "1" : "0");
    if (this.master) this.master.gain.value = m ? 0 : this.vol;
  }
  setVolume(v: number) {
    this.vol = Math.max(0, Math.min(1, v));
    ls.set("lockcroak.vol", String(this.vol));
    if (this.master && !this.muted) this.master.gain.value = this.vol;
  }
  setBed(on: boolean) {
    this.bedOn = on;
    ls.set("lockcroak.bed", on ? "1" : "0");
    if (on) this.startBed(); else this.stopBed();
  }
}

export const audio = new Engine();
/** croak pitch per frog colour */
export const CROAK_RATE = [1, 0.82, 1.18, 1.32, 0.7, 1.08];
