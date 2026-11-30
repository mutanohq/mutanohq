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
  #sheenGain: GainNode | null = null;
  #sheenFilter: BiquadFilterNode | null = null;
  #humGain: GainNode | null = null;
  #humOscA: OscillatorNode | null = null;
  #humOscB: OscillatorNode | null = null;
  #humFilter: BiquadFilterNode | null = null;
  #rcsGain: GainNode | null = null;
  #warpGain: GainNode | null = null;
  #warpOsc: OscillatorNode | null = null;
  #warpOscB: OscillatorNode | null = null;
  #warpFilter: BiquadFilterNode | null = null;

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

  // Cushioned deep-space plasma swell when engaging Boost.
  playBoostIgnition(): void {
    if (!this.#ctx || !this.#master || this.#ctx.state !== "running" || this.#muted) {
      return;
    }
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(58, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.42);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc.connect(gain).connect(this.#master);
    osc.start(now);
    osc.stop(now + 0.48);

    if (this.#pinkBuffer) {
      const burst = ctx.createBufferSource();
      burst.buffer = this.#pinkBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.36);
      filter.Q.value = 1.2;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.08, now + 0.06);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      burst.connect(filter).connect(nGain).connect(this.#master);
      burst.start(now);
      burst.stop(now + 0.4);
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

  // Massive deep spacetime boom and dash shockwave as Hyperdrive launches into transit.
  playWarpLaunch(): void {
    if (!this.#ctx || !this.#master || this.#ctx.state !== "running" || this.#muted) {
      return;
    }
    const ctx = this.#ctx;
    const now = ctx.currentTime;
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 1.05);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.42, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
    sub.connect(gain).connect(this.#master);
    sub.start(now);
    sub.stop(now + 1.15);

    if (this.#pinkBuffer) {
      const surge = ctx.createBufferSource();
      surge.buffer = this.#pinkBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(280, now);
      filter.frequency.exponentialRampToValueAtTime(1250, now + 0.25);
      filter.frequency.exponentialRampToValueAtTime(190, now + 0.92);
      filter.Q.value = 0.95;
      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.0001, now);
      sGain.gain.linearRampToValueAtTime(0.3, now + 0.03);
      sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      surge.connect(filter).connect(sGain).connect(this.#master);
      surge.start(now);
      surge.stop(now + 0.98);
    }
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
    sub.frequency.setValueAtTime(84, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 1.35);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.36, now + 0.03);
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
      wGain.gain.linearRampToValueAtTime(0.24, now + 0.04);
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

    this.#engineGain?.gain.setTargetAtTime(m.engineRoar * 0.24, t, smooth);
    this.#engineFilter?.frequency.setTargetAtTime(85 + m.enginePitch * 190, t, smooth);
    this.#sheenGain?.gain.setTargetAtTime(m.engineRoar * 0.045, t, smooth);
    this.#sheenFilter?.frequency.setTargetAtTime(900 + m.enginePitch * 650, t, smooth);

    const reactorFreq = 38 + m.enginePitch * 16;
    this.#humGain?.gain.setTargetAtTime(m.engineHum * 0.11, t, smooth);
    this.#humOscA?.frequency.setTargetAtTime(reactorFreq, t, smooth);
    this.#humOscB?.frequency.setTargetAtTime(reactorFreq * 1.503, t, smooth);
    this.#humFilter?.frequency.setTargetAtTime(95 + m.enginePitch * 130, t, smooth);

    this.#rcsGain?.gain.setTargetAtTime(0, t, 0.06);

    const warpFreq = 55 + m.warpPitch * 55;
    this.#warpGain?.gain.setTargetAtTime(m.warpGain * 0.44, t, 0.06);
    this.#warpOsc?.frequency.setTargetAtTime(warpFreq, t, 0.06);
    this.#warpOscB?.frequency.setTargetAtTime(warpFreq * 1.502, t, 0.06);
    this.#warpFilter?.frequency.setTargetAtTime(180 + m.warpPitch * 420, t, 0.06);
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

    // 5. Heavy deep-space reaction thruster wash + calm sine reactor body + ion sheen + RCS puffs.
    const engineSource = ctx.createBufferSource();
    engineSource.buffer = noiseBuffer;
    engineSource.loop = true;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 95;
    engineFilter.Q.value = 0.6;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineSource.connect(engineFilter).connect(engineGain).connect(master);
    engineSource.start();
    this.#engineFilter = engineFilter;
    this.#engineGain = engineGain;

    const sheenSource = ctx.createBufferSource();
    sheenSource.buffer = pinkBuffer;
    sheenSource.loop = true;
    const sheenFilter = ctx.createBiquadFilter();
    sheenFilter.type = "bandpass";
    sheenFilter.frequency.value = 950;
    sheenFilter.Q.value = 1.2;
    const sheenGain = ctx.createGain();
    sheenGain.gain.value = 0;
    sheenSource.connect(sheenFilter).connect(sheenGain).connect(master);
    sheenSource.start();
    this.#sheenFilter = sheenFilter;
    this.#sheenGain = sheenGain;

    const humOscA = ctx.createOscillator();
    const humOscB = ctx.createOscillator();
    humOscA.type = "sine";
    humOscB.type = "sine";
    humOscA.frequency.value = 38;
    humOscB.frequency.value = 38 * 1.503;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = "lowpass";
    humFilter.frequency.value = 100;
    humFilter.Q.value = 0.7;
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

    // 6. Spacetime Hyperdrive harmonic fifth.
    const warpOsc = ctx.createOscillator();
    const warpOscB = ctx.createOscillator();
    warpOsc.type = "sine";
    warpOscB.type = "sine";
    warpOsc.frequency.value = 55;
    warpOscB.frequency.value = 55 * 1.502;
    const warpFilter = ctx.createBiquadFilter();
    warpFilter.type = "lowpass";
    warpFilter.frequency.value = 180;
    warpFilter.Q.value = 0.8;
    const warpGain = ctx.createGain();
    warpGain.gain.value = 0;
    warpOsc.connect(warpFilter);
    warpOscB.connect(warpFilter);
    warpFilter.connect(warpGain).connect(master);
    warpOsc.start();
    warpOscB.start();
    this.#warpOsc = warpOsc;
    this.#warpOscB = warpOscB;
    this.#warpFilter = warpFilter;
    this.#warpGain = warpGain;
  }
}
