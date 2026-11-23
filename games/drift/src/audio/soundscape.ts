import { computeSoundMetrics, type SoundInput } from "./metrics.ts";

function makeNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Smooth brown-ish noise so low-pass filtering sounds deep and organic rather than hissy.
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.03 * white) / 1.03;
    data[i] = Math.max(-1, Math.min(1, last * 3.5));
  }
  return buffer;
}

function makePinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.16));
  }
  return buffer;
}

function makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
  }
  return curve;
}

// Real-time procedural Web Audio soundscape reacting continuously to cosmic scale, engines, gravity, and warp.
export class Soundscape {
  #ctx: AudioContext | null = null;
  #muted = false;
  #masterVolume = 0.75;
  #master: GainNode | null = null;
  #pinkBuffer: AudioBuffer | null = null;
  #voidGain: GainNode | null = null;
  #scaleGain: GainNode | null = null;
  #scaleOsc: OscillatorNode | null = null;
  #droneGain: GainNode | null = null;
  #droneFilter: BiquadFilterNode | null = null;
  #stressGain: GainNode | null = null;
  #stressFilter: BiquadFilterNode | null = null;
  #engineGain: GainNode | null = null;
  #engineFilter: BiquadFilterNode | null = null;
  #humGain: GainNode | null = null;
  #humOscA: OscillatorNode | null = null;
  #humOscB: OscillatorNode | null = null;
  #humFilter: BiquadFilterNode | null = null;
  #rcsGain: GainNode | null = null;
  #warpGain: GainNode | null = null;
  #warpOsc: OscillatorNode | null = null;

  get isMuted(): boolean {
    return this.#muted;
  }

  get isActive(): boolean {
    return this.#ctx !== null && this.#ctx.state === "running" && !this.#muted;
  }

  toggleMute(): boolean {
    this.#muted = !this.#muted;
    if (this.#master && this.#ctx) {
      this.#master.gain.setTargetAtTime(this.#muted ? 0 : this.#masterVolume, this.#ctx.currentTime, 0.08);
    }
    return this.#muted;
  }

  setMasterVolume(volume: number): void {
    this.#masterVolume = Math.min(1, Math.max(0, volume));
    if (this.#master && this.#ctx && !this.#muted) {
      this.#master.gain.setTargetAtTime(this.#masterVolume, this.#ctx.currentTime, 0.06);
    }
  }

  // Restrained crystalline triad confirming a completed scan or unlocked milestone.
  playScanChime(milestoneUnlocked = false): void {
    if (!this.#ctx || !this.#master || this.#ctx.state !== "running" || this.#muted) {
      return;
    }
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const notes = milestoneUnlocked ? [293.66, 440, 587.33, 880] : [293.66, 440, 554.37];
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? "triangle" : "sine";
      osc.frequency.value = notes[i]!;
      const start = now + i * 0.09;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(milestoneUnlocked ? 0.14 : 0.1, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.15);
      osc.connect(gain).connect(this.#master);
      osc.start(start);
      osc.stop(start + 1.2);
    }
  }

  // Punchy ignition thump + air burst when engaging Boost.
  playBoostIgnition(): void {
    if (!this.#ctx || !this.#master || this.#ctx.state !== "running" || this.#muted) {
      return;
    }
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(gain).connect(this.#master);
    osc.start(now);
    osc.stop(now + 0.32);

    if (this.#pinkBuffer) {
      const burst = ctx.createBufferSource();
      burst.buffer = this.#pinkBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.28);
      filter.Q.value = 1.0;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.16, now + 0.025);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      burst.connect(filter).connect(nGain).connect(this.#master);
      burst.start(now);
      burst.stop(now + 0.32);
    }
  }

  // Smooth rising sweep on Pulse engage, or soft spool-down when dropping back to Normal.
  playPulseCue(engaging: boolean): void {
    if (!this.#ctx || !this.#master || this.#ctx.state !== "running" || this.#muted) {
      return;
    }
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const dur = engaging ? 0.72 : 0.6;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(engaging ? 110 : 240, now);
    osc.frequency.exponentialRampToValueAtTime(engaging ? 260 : 72, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(engaging ? 0.14 : 0.11, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain).connect(this.#master);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  // Heavy emergence sub-drop as the ship drops out of Hyperdrive transit in view of the target.
  playWarpBoom(): void {
    if (!this.#ctx || !this.#master || this.#ctx.state !== "running" || this.#muted) {
      return;
    }
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(82, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 1.35);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
    sub.connect(gain).connect(this.#master);
    sub.start(now);
    sub.stop(now + 1.55);

    if (this.#pinkBuffer) {
      const wash = ctx.createBufferSource();
      wash.buffer = this.#pinkBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(750, now);
      lp.frequency.exponentialRampToValueAtTime(110, now + 1.2);
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.0001, now);
      wGain.gain.linearRampToValueAtTime(0.22, now + 0.04);
      wGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
      wash.connect(lp).connect(wGain).connect(this.#master);
      wash.start(now);
      wash.stop(now + 1.35);
    }
  }

  // Must be triggered from a user interaction so browsers allow audio playback.
  unlock(): void {
    if (typeof AudioContext === "undefined") {
      return;
    }
    if (!this.#ctx) {
      this.#buildGraph(new AudioContext());
    }
    if (this.#ctx && this.#ctx.state === "suspended") {
      void this.#ctx.resume();
    }
  }

  update(input: SoundInput): void {
    if (!this.#ctx || this.#ctx.state !== "running") {
      return;
    }
    const m = computeSoundMetrics(input);
    const t = this.#ctx.currentTime;
    const smooth = 0.12;

    this.#voidGain?.gain.setTargetAtTime(m.voidRoomTone * 0.12, t, smooth);
    this.#scaleGain?.gain.setTargetAtTime(m.scaleRumble * 0.34, t, smooth);
    this.#scaleOsc?.frequency.setTargetAtTime(42 - m.scaleRumble * 12, t, smooth);

    this.#droneGain?.gain.setTargetAtTime(m.blackHoleDrone * 0.42, t, smooth);
    this.#droneFilter?.frequency.setTargetAtTime(75 + m.tidalDistortion * 420, t, smooth);

    this.#stressGain?.gain.setTargetAtTime(m.hullStress * 0.22, t, smooth);
    this.#stressFilter?.frequency.setTargetAtTime(160 + m.hullStress * 620, t, smooth);

    this.#engineGain?.gain.setTargetAtTime(m.engineRoar * 0.28, t, smooth);
    this.#engineFilter?.frequency.setTargetAtTime(160 + m.enginePitch * 680, t, smooth);

    const turbineFreq = 48 + m.enginePitch * 115;
    this.#humGain?.gain.setTargetAtTime(m.engineHum * 0.16, t, smooth);
    this.#humOscA?.frequency.setTargetAtTime(turbineFreq, t, smooth);
    this.#humOscB?.frequency.setTargetAtTime(turbineFreq * 1.995, t, smooth);
    this.#humFilter?.frequency.setTargetAtTime(120 + m.enginePitch * 520, t, smooth);

    this.#rcsGain?.gain.setTargetAtTime(m.rcsJet * 0.14, t, 0.06);

    this.#warpGain?.gain.setTargetAtTime(m.warpGain * 0.26, t, 0.08);
    this.#warpOsc?.frequency.setTargetAtTime(65 + m.warpPitch * 220, t, 0.08);
  }

  #buildGraph(ctx: AudioContext): void {
    this.#ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.#muted ? 0 : this.#masterVolume;
    master.connect(ctx.destination);
    this.#master = master;

    const noiseBuffer = makeNoiseBuffer(ctx, 4);
    const pinkBuffer = makePinkNoiseBuffer(ctx, 4);
    this.#pinkBuffer = pinkBuffer;

    // 1. Cold deep-void room tone.
    const voidSource = ctx.createBufferSource();
    voidSource.buffer = noiseBuffer;
    voidSource.loop = true;
    const voidFilter = ctx.createBiquadFilter();
    voidFilter.type = "lowpass";
    voidFilter.frequency.value = 140;
    const voidGain = ctx.createGain();
    voidGain.gain.value = 0;
    voidSource.connect(voidFilter).connect(voidGain).connect(master);
    voidSource.start();
    this.#voidGain = voidGain;

    // 2. Massive-body proximity sub-bass pressure.
    const scaleOsc = ctx.createOscillator();
    scaleOsc.type = "sine";
    scaleOsc.frequency.value = 42;
    const scaleGain = ctx.createGain();
    scaleGain.gain.value = 0;
    scaleOsc.connect(scaleGain).connect(master);
    scaleOsc.start();
    this.#scaleOsc = scaleOsc;
    this.#scaleGain = scaleGain;

    // 3. Black-hole beating sub-drone + tidal wave-shaper distortion.
    const droneA = ctx.createOscillator();
    const droneB = ctx.createOscillator();
    droneA.type = "sawtooth";
    droneB.type = "triangle";
    droneA.frequency.value = 28;
    droneB.frequency.value = 41.5;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(12);
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 90;
    droneFilter.Q.value = 3.5;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0;
    droneA.connect(shaper);
    droneB.connect(shaper);
    shaper.connect(droneFilter).connect(droneGain).connect(master);
    droneA.start();
    droneB.start();
    this.#droneFilter = droneFilter;
    this.#droneGain = droneGain;

    // 4. Gravitational / turn hull stress resonance.
    const stressSource = ctx.createBufferSource();
    stressSource.buffer = noiseBuffer;
    stressSource.loop = true;
    const stressFilter = ctx.createBiquadFilter();
    stressFilter.type = "bandpass";
    stressFilter.frequency.value = 200;
    stressFilter.Q.value = 4.2;
    const stressGain = ctx.createGain();
    stressGain.gain.value = 0;
    stressSource.connect(stressFilter).connect(stressGain).connect(master);
    stressSource.start();
    this.#stressFilter = stressFilter;
    this.#stressGain = stressGain;

    // 5. Ship engine thruster roar (pink noise) + turbine hum + RCS puffs.
    const engineSource = ctx.createBufferSource();
    engineSource.buffer = pinkBuffer;
    engineSource.loop = true;
    const engineBand = ctx.createBiquadFilter();
    engineBand.type = "bandpass";
    engineBand.frequency.value = 180;
    engineBand.Q.value = 0.85;
    const engineLow = ctx.createBiquadFilter();
    engineLow.type = "lowpass";
    engineLow.frequency.value = 1800;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineSource.connect(engineBand).connect(engineLow).connect(engineGain).connect(master);
    engineSource.start();
    this.#engineFilter = engineBand;
    this.#engineGain = engineGain;

    const humOscA = ctx.createOscillator();
    const humOscB = ctx.createOscillator();
    humOscA.type = "sawtooth";
    humOscB.type = "triangle";
    humOscA.frequency.value = 48;
    humOscB.frequency.value = 48 * 1.995;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = "lowpass";
    humFilter.frequency.value = 140;
    humFilter.Q.value = 1.6;
    const humGain = ctx.createGain();
    humGain.gain.value = 0;
    humOscA.connect(humFilter);
    humOscB.connect(humFilter);
    humFilter.connect(humGain).connect(master);
    humOscA.start();
    humOscB.start();
    this.#humOscA = humOscA;
    this.#humOscB = humOscB;
    this.#humFilter = humFilter;
    this.#humGain = humGain;

    const rcsSource = ctx.createBufferSource();
    rcsSource.buffer = pinkBuffer;
    rcsSource.loop = true;
    const rcsFilter = ctx.createBiquadFilter();
    rcsFilter.type = "bandpass";
    rcsFilter.frequency.value = 1600;
    rcsFilter.Q.value = 1.4;
    const rcsGain = ctx.createGain();
    rcsGain.gain.value = 0;
    rcsSource.connect(rcsFilter).connect(rcsGain).connect(master);
    rcsSource.start();
    this.#rcsGain = rcsGain;

    // 6. Interstellar warp harmonic sweep.
    const warpOsc = ctx.createOscillator();
    warpOsc.type = "triangle";
    warpOsc.frequency.value = 65;
    const warpFilter = ctx.createBiquadFilter();
    warpFilter.type = "bandpass";
    warpFilter.frequency.value = 260;
    warpFilter.Q.value = 1.6;
    const warpGain = ctx.createGain();
    warpGain.gain.value = 0;
    warpOsc.connect(warpFilter).connect(warpGain).connect(master);
    warpOsc.start();
    this.#warpOsc = warpOsc;
    this.#warpGain = warpGain;
  }
}
