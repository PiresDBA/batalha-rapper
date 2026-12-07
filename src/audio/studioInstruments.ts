import type { BeatStyleId } from '../types/game';

/**
 * Studio-Grade Hip-Hop Instrument Synthesizer & Viral Rap Instrumental Arrangements
 * - Real stereo hall convolution reverb IR + warm analog tape saturation
 * - Karplus-Strong physically modeled acoustic/nylon guitar (cached buffers per pitch)
 * - Multi-harmonic Concert Grand Piano, Velvet Rhodes, Bowed Solo Violin/Cello with vibrato
 * - Silky Moog G-Funk portamento whistle, Warm Cinematic Brass, Layered MPC/808 Drums
 * - 8 complete 8-bar (128-step) emotional viral rap instrumental arrangements
 */

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function createStudioReverbIR(
  ctx: AudioContext,
  durationSec = 1.85,
  decay = 2.6
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      const env = Math.pow(1 - t, decay);
      // Warm stereo hall diffusion (low-passed tail so reverb never sounds tinny)
      const white = Math.random() * 2 - 1;
      lp = lp * 0.72 + white * 0.28;
      // Add subtle early reflections in first 45ms
      const early =
        i === Math.floor(rate * (0.014 + ch * 0.005)) ||
        i === Math.floor(rate * (0.029 + ch * 0.007))
          ? 0.45
          : 0;
      data[i] = (lp * 0.65 + early) * env;
    }
  }
  return impulse;
}

export function createWarmSaturationCurve(drive = 1.6): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

/**
 * Generates a realistic Karplus-Strong physically modeled nylon/acoustic guitar note buffer.
 * Cached per MIDI note so playback is instant and zero-overhead on the audio thread.
 */
export function buildKarplusGuitarBuffer(
  ctx: AudioContext,
  freq: number,
  durationSec = 1.9
): AudioBuffer {
  const sr = ctx.sampleRate;
  const totalSamples = Math.floor(sr * durationSec);
  const buf = ctx.createBuffer(1, totalSamples, sr);
  const out = buf.getChannelData(0);

  const delayLen = Math.max(16, Math.round(sr / Math.max(55, freq)));
  const ring = new Float32Array(delayLen);

  // Pluck excitation: warm low-passed noise burst simulating fingerpicking on nylon string
  let prev = 0;
  for (let i = 0; i < delayLen; i += 1) {
    const raw = (Math.random() * 2 - 1) * 0.75;
    prev = prev * 0.58 + raw * 0.42;
    ring[i] = prev;
  }

  let idx = 0;
  const damping = 0.9945;
  let bodyLp = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const current = ring[idx];
    const nextIdx = (idx + 1) % delayLen;
    // Two-point averaging filter models natural string stiffness & warmth
    const filtered = (current + ring[nextIdx]) * 0.5 * damping;
    ring[idx] = filtered;
    idx = nextIdx;

    // Gentle acoustic guitar wooden body resonance & natural finger-attack ramp
    const attack = i < 110 ? i / 110 : 1;
    bodyLp = bodyLp * 0.35 + current * 0.65;
    out[i] = bodyLp * attack * 0.85;
  }
  return buf;
}

export interface StudioBus {
  ctx: AudioContext;
  dryBus: GainNode;
  reverbSend: GainNode;
  drumBus: GainNode;
  noiseBuffer: AudioBuffer;
  guitarCache: Map<number, AudioBuffer>;
}

export class StudioInstrumentRack {
  public playGuitarNote(
    bus: StudioBus,
    time: number,
    midi: number,
    durationSec: number,
    velocity = 0.72,
    pan = 0
  ): void {
    const { ctx, dryBus, reverbSend, guitarCache } = bus;
    const freq = midiToFreq(midi);
    let buffer = guitarCache.get(midi);
    if (!buffer) {
      buffer = buildKarplusGuitarBuffer(ctx, freq, 2.1);
      guitarCache.set(midi, buffer);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const bodyEq = ctx.createBiquadFilter();
    bodyEq.type = 'peaking';
    bodyEq.frequency.value = 230;
    bodyEq.Q.value = 1.1;
    bodyEq.gain.value = 3.2;

    const warmLp = ctx.createBiquadFilter();
    warmLp.type = 'lowpass';
    warmLp.frequency.setValueAtTime(3400, time);
    warmLp.frequency.exponentialRampToValueAtTime(1400, time + durationSec);

    const env = ctx.createGain();
    const peak = 0.34 * velocity;
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.008);
    env.gain.setValueAtTime(peak * 0.86, time + Math.min(0.18, durationSec * 0.35));
    env.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.7, Math.min(0.7, pan));

    const sendGain = ctx.createGain();
    sendGain.gain.value = 0.42;

    src.connect(bodyEq);
    bodyEq.connect(warmLp);
    warmLp.connect(env);
    env.connect(panner);
    panner.connect(dryBus);
    panner.connect(sendGain);
    sendGain.connect(reverbSend);

    src.start(time);
    src.stop(time + durationSec + 0.04);
  }

  public playGrandPianoNote(
    bus: StudioBus,
    time: number,
    midi: number,
    durationSec: number,
    velocity = 0.7,
    pan = 0
  ): void {
    const { ctx, dryBus, reverbSend } = bus;
    const freq = midiToFreq(midi);

    const warmFilter = ctx.createBiquadFilter();
    warmFilter.type = 'lowpass';
    warmFilter.Q.value = 0.7;
    warmFilter.frequency.setValueAtTime(Math.min(5200, freq * (5.5 + velocity * 3)), time);
    warmFilter.frequency.exponentialRampToValueAtTime(Math.max(460, freq * 2.1), time + durationSec);

    const env = ctx.createGain();
    const peak = 0.21 * velocity;
    env.gain.setValueAtTime(0.0008, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.01);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, time + Math.min(0.32, durationSec * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0008, time + durationSec);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    const send = ctx.createGain();
    send.gain.value = 0.48;

    warmFilter.connect(env);
    env.connect(panner);
    panner.connect(dryBus);
    panner.connect(send);
    send.connect(reverbSend);

    // Real concert grand piano harmonic partials: warm fundamental + octave + 12th + subtle chorus
    const partials: Array<{ mult: number; detune: number; type: OscillatorType; gain: number }> = [
      { mult: 1, detune: -2.2, type: 'triangle', gain: 0.52 },
      { mult: 1, detune: 2.2, type: 'sine', gain: 0.44 },
      { mult: 2, detune: 1.5, type: 'sine', gain: 0.22 },
      { mult: 3, detune: -1.8, type: 'sine', gain: 0.085 },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(freq * p.mult, time);
      osc.detune.setValueAtTime(p.detune, time);
      g.gain.value = p.gain;
      osc.connect(g);
      g.connect(warmFilter);
      osc.start(time);
      osc.stop(time + durationSec + 0.04);
    }
  }

  public playGrandPianoChord(
    bus: StudioBus,
    time: number,
    midis: number[],
    durationSec: number,
    velocity = 0.56
  ): void {
    midis.forEach((m, idx) => {
      // Subtle human pianistic micro-strum (9ms spread) & stereo width
      const strum = idx * 0.009;
      const pan = -0.22 + (idx / Math.max(1, midis.length - 1)) * 0.44;
      this.playGrandPianoNote(bus, time + strum, m, durationSec, velocity * (idx === 0 ? 1.05 : 0.88), pan);
    });
  }

  public playRhodesChord(
    bus: StudioBus,
    time: number,
    midis: number[],
    durationSec: number,
    velocity = 0.58
  ): void {
    const { ctx, dryBus, reverbSend } = bus;
    const sum = ctx.createGain();
    sum.gain.value = 1;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, time);
    lp.frequency.exponentialRampToValueAtTime(980, time + durationSec);

    const send = ctx.createGain();
    send.gain.value = 0.42;

    sum.connect(lp);
    lp.connect(dryBus);
    lp.connect(send);
    send.connect(reverbSend);

    midis.forEach((m, idx) => {
      const t = time + idx * 0.012;
      const freq = midiToFreq(m);
      const body = ctx.createOscillator();
      const tine = ctx.createOscillator();
      const bodyG = ctx.createGain();
      const tineG = ctx.createGain();

      body.type = 'sine';
      body.frequency.setValueAtTime(freq, t);
      bodyG.gain.setValueAtTime(0.001, t);
      bodyG.gain.linearRampToValueAtTime(0.11 * velocity, t + 0.014);
      bodyG.gain.exponentialRampToValueAtTime(0.001, t + durationSec);

      // Electric piano bell tine shimmer
      tine.type = 'sine';
      tine.frequency.setValueAtTime(freq * 4, t);
      tineG.gain.setValueAtTime(0.001, t);
      tineG.gain.linearRampToValueAtTime(0.032 * velocity, t + 0.006);
      tineG.gain.exponentialRampToValueAtTime(0.0005, t + Math.min(0.24, durationSec * 0.35));

      body.connect(bodyG);
      tine.connect(tineG);
      bodyG.connect(sum);
      tineG.connect(sum);

      body.start(t);
      tine.start(t);
      body.stop(t + durationSec + 0.04);
      tine.stop(t + Math.min(0.28, durationSec) + 0.04);
    });
  }

  /**
   * Expressive Emotional Solo Violin / Cello with delayed 5.5Hz human vibrato & wood-body formant EQ.
   */
  public playSoloStringNote(
    bus: StudioBus,
    time: number,
    midi: number,
    durationSec: number,
    velocity = 0.65,
    pan = 0.16
  ): void {
    const { ctx, dryBus, reverbSend } = bus;
    const freq = midiToFreq(midi);

    // Violin/Cello wooden resonance shaping (removes raw sawtooth harshness!)
    const bodyWarm = ctx.createBiquadFilter();
    bodyWarm.type = 'peaking';
    bodyWarm.frequency.value = 340;
    bodyWarm.Q.value = 1.2;
    bodyWarm.gain.value = 3.5;

    const bowFilter = ctx.createBiquadFilter();
    bowFilter.type = 'lowpass';
    bowFilter.Q.value = 1.1;
    bowFilter.frequency.setValueAtTime(Math.min(2800, freq * 3.4), time);
    bowFilter.frequency.linearRampToValueAtTime(Math.min(3600, freq * 4.4), time + durationSec * 0.45);
    bowFilter.frequency.linearRampToValueAtTime(Math.min(2000, freq * 2.5), time + durationSec);

    const env = ctx.createGain();
    const peak = 0.145 * velocity;
    const attack = Math.min(0.14, durationSec * 0.32);
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(peak, time + attack);
    env.gain.setValueAtTime(peak * 0.88, time + durationSec * 0.72);
    env.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    const send = ctx.createGain();
    send.gain.value = 0.58;

    bodyWarm.connect(bowFilter);
    bowFilter.connect(env);
    env.connect(panner);
    panner.connect(dryBus);
    panner.connect(send);
    send.connect(reverbSend);

    // Delayed natural vibrato LFO (kicks in gently like a real violinist!)
    const vibLfo = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vibLfo.type = 'sine';
    vibLfo.frequency.value = 5.4;
    vibGain.gain.setValueAtTime(0, time);
    vibGain.gain.linearRampToValueAtTime(freq * 0.011, time + Math.min(0.28, durationSec * 0.45));
    vibLfo.connect(vibGain);
    vibLfo.start(time);
    vibLfo.stop(time + durationSec + 0.05);

    [-5.5, 0, 5.5].forEach((cents, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 1 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(cents, time);
      vibGain.connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.value = idx === 1 ? 0.5 : 0.25;
      osc.connect(g);
      g.connect(bodyWarm);
      osc.start(time);
      osc.stop(time + durationSec + 0.05);
    });
  }

  public playOrchestralStrings(
    bus: StudioBus,
    time: number,
    midis: number[],
    durationSec: number,
    velocity = 0.45
  ): void {
    const { ctx, dryBus, reverbSend } = bus;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1450, time);
    lp.frequency.linearRampToValueAtTime(2200, time + durationSec * 0.5);
    lp.frequency.linearRampToValueAtTime(1250, time + durationSec);

    const env = ctx.createGain();
    const peak = 0.085 * velocity;
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(peak, time + Math.min(0.42, durationSec * 0.28));
    env.gain.setValueAtTime(peak * 0.85, time + durationSec * 0.74);
    env.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    const send = ctx.createGain();
    send.gain.value = 0.65;

    lp.connect(env);
    env.connect(dryBus);
    env.connect(send);
    send.connect(reverbSend);

    for (const m of midis) {
      const f = midiToFreq(m);
      for (const cents of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, time);
        osc.detune.setValueAtTime(cents, time);
        osc.connect(lp);
        osc.start(time);
        osc.stop(time + durationSec + 0.05);
      }
    }
  }

  /**
   * Warm Cinematic Hip-Hop Brass (French Horns & Trombones — lush, never harsh!)
   */
  public playWarmBrass(
    bus: StudioBus,
    time: number,
    midis: number[],
    durationSec: number,
    velocity = 0.6
  ): void {
    const { ctx, dryBus, reverbSend } = bus;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.6;
    lp.frequency.setValueAtTime(320, time);
    lp.frequency.exponentialRampToValueAtTime(1850, time + Math.min(0.085, durationSec * 0.3));
    lp.frequency.exponentialRampToValueAtTime(760, time + durationSec);

    const env = ctx.createGain();
    const peak = 0.145 * velocity;
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.045);
    env.gain.setValueAtTime(peak * 0.82, time + durationSec * 0.66);
    env.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    const send = ctx.createGain();
    send.gain.value = 0.5;

    lp.connect(env);
    env.connect(dryBus);
    env.connect(send);
    send.connect(reverbSend);

    midis.forEach((m) => {
      const f = midiToFreq(m);
      for (const cents of [-5, 5]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, time);
        osc.detune.setValueAtTime(cents, time);
        osc.connect(lp);
        osc.start(time);
        osc.stop(time + durationSec + 0.04);
      }
    });
  }

  /**
   * Silky West Coast G-Funk Moog Whistle Solo (portamento pitch glide + vibrato)
   */
  public playGFunkWhistle(
    bus: StudioBus,
    time: number,
    fromMidi: number,
    toMidi: number,
    durationSec: number,
    velocity = 0.65
  ): void {
    const { ctx, dryBus, reverbSend } = bus;
    const fStart = midiToFreq(fromMidi);
    const fEnd = midiToFreq(toMidi);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, time);
    osc.frequency.exponentialRampToValueAtTime(fEnd, time + Math.min(0.085, durationSec * 0.3));

    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(fStart, time);
    tri.frequency.exponentialRampToValueAtTime(fEnd, time + Math.min(0.085, durationSec * 0.3));

    const vib = ctx.createOscillator();
    const vibG = ctx.createGain();
    vib.frequency.value = 5.8;
    vibG.gain.setValueAtTime(0, time);
    vibG.gain.linearRampToValueAtTime(fEnd * 0.009, time + Math.min(0.22, durationSec * 0.5));
    vib.connect(vibG);
    vibG.connect(osc.frequency);
    vibG.connect(tri.frequency);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;

    const env = ctx.createGain();
    const peak = 0.14 * velocity;
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.03);
    env.gain.setValueAtTime(peak * 0.85, time + durationSec * 0.72);
    env.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    const send = ctx.createGain();
    send.gain.value = 0.48;

    const triMix = ctx.createGain();
    triMix.gain.value = 0.25;

    osc.connect(lp);
    tri.connect(triMix);
    triMix.connect(lp);
    lp.connect(env);
    env.connect(dryBus);
    env.connect(send);
    send.connect(reverbSend);

    osc.start(time);
    tri.start(time);
    vib.start(time);
    osc.stop(time + durationSec + 0.04);
    tri.stop(time + durationSec + 0.04);
    vib.stop(time + durationSec + 0.04);
  }

  /**
   * Studio Layered Hip-Hop Kick (punchy click attack + chest-thumping sub sine)
   */
  public playStudioKick(
    bus: StudioBus,
    time: number,
    rootHz: number,
    velocity = 1.0,
    style: BeatStyleId
  ): void {
    const { ctx, drumBus } = bus;
    const isBeatbox = style === 'beatbox_acapella';
    const is808Heavy = style === 'trap_pesado' || style === 'drill_uk_br' || style === 'funk_mandelao';

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isBeatbox ? 'triangle' : 'sine';
    const startHz = isBeatbox ? 210 : is808Heavy ? 148 : 165;
    const endHz = Math.max(38, Math.min(62, rootHz));
    osc.frequency.setValueAtTime(startHz, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + (isBeatbox ? 0.065 : 0.095));

    const decay = isBeatbox ? 0.17 : is808Heavy ? 0.38 : 0.29;
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.84 * velocity, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, time + decay);

    osc.connect(g);
    g.connect(drumBus);
    osc.start(time);
    osc.stop(time + decay + 0.02);

    // Subtle woody beater click for modern punch through laptop/phone speakers
    const click = ctx.createOscillator();
    const clickG = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(isBeatbox ? 520 : 1200, time);
    click.frequency.exponentialRampToValueAtTime(140, time + 0.018);
    clickG.gain.setValueAtTime(0.22 * velocity, time);
    clickG.gain.exponentialRampToValueAtTime(0.001, time + 0.022);
    click.connect(clickG);
    clickG.connect(drumBus);
    click.start(time);
    click.stop(time + 0.026);
  }

  /**
   * Studio Snare & Layered Hip-Hop Clap with warm room reverb tail
   */
  public playStudioSnare(
    bus: StudioBus,
    time: number,
    velocity = 1.0,
    style: BeatStyleId
  ): void {
    const { ctx, drumBus, reverbSend, noiseBuffer } = bus;
    const isBeatbox = style === 'beatbox_acapella';
    const isClapHeavy = style === 'trap_pesado' || style === 'gfunk_west' || style === 'funk_mandelao';

    // 1. Snappy tuned shell body
    const body = ctx.createOscillator();
    const bodyG = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(isBeatbox ? 260 : 215, time);
    body.frequency.exponentialRampToValueAtTime(115, time + 0.06);
    bodyG.gain.setValueAtTime(0.32 * velocity, time);
    bodyG.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
    body.connect(bodyG);
    bodyG.connect(drumBus);
    body.start(time);
    body.stop(time + 0.12);

    // 2. Crisp snare wires / multi-tap handclap burst
    const taps = isClapHeavy ? [0, 0.011, 0.022] : [0];
    taps.forEach((offset, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isBeatbox ? 1700 : isClapHeavy ? 1450 : 2300;
      bp.Q.value = isClapHeavy ? 1.15 : 0.8;

      const ng = ctx.createGain();
      const dur = idx === taps.length - 1 ? 0.19 : 0.032;
      ng.gain.setValueAtTime(0.001, time + offset);
      ng.gain.linearRampToValueAtTime((idx === taps.length - 1 ? 0.36 : 0.22) * velocity, time + offset + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.001, time + offset + dur);

      src.connect(bp);
      bp.connect(ng);
      ng.connect(drumBus);
      if (idx === taps.length - 1 && !isBeatbox) {
        const rev = ctx.createGain();
        rev.gain.value = 0.24;
        ng.connect(rev);
        rev.connect(reverbSend);
      }
      src.start(time + offset);
      src.stop(time + offset + dur + 0.02);
    });
  }

  public playStudioHiHat(
    bus: StudioBus,
    time: number,
    velocity = 0.55,
    open = false,
    pan = 0.15
  ): void {
    const { ctx, drumBus, noiseBuffer } = bus;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = open ? 6400 : 8200;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 13500;

    const decay = open ? 0.19 : 0.042;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.11 * velocity, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0008, time + decay);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(panner);
    panner.connect(drumBus);
    src.start(time);
    src.stop(time + decay + 0.02);
  }

  /**
   * Deep Warm Gliding 808 / Hip-Hop Sub Bass with gentle harmonic saturation
   */
  public playStudio808(
    bus: StudioBus,
    time: number,
    midi: number,
    durationSec: number,
    glideToMidi?: number,
    velocity = 0.82
  ): void {
    const { ctx, drumBus } = bus;
    const f1 = midiToFreq(midi);
    const f2 = glideToMidi ? midiToFreq(glideToMidi) : f1;

    const sub = ctx.createOscillator();
    const harm = ctx.createOscillator();
    sub.type = 'sine';
    harm.type = 'triangle';

    sub.frequency.setValueAtTime(f1 * 1.18, time);
    sub.frequency.exponentialRampToValueAtTime(f1, time + 0.032);
    harm.frequency.setValueAtTime(f1 * 2, time);

    if (glideToMidi && glideToMidi !== midi) {
      const glideStart = time + Math.min(0.18, durationSec * 0.42);
      const glideEnd = time + Math.min(0.36, durationSec * 0.78);
      sub.frequency.setValueAtTime(f1, glideStart);
      sub.frequency.exponentialRampToValueAtTime(f2, glideEnd);
      harm.frequency.setValueAtTime(f1 * 2, glideStart);
      harm.frequency.exponentialRampToValueAtTime(f2 * 2, glideEnd);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.22;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.46 * velocity, time + 0.012);
    env.gain.setValueAtTime(0.41 * velocity, time + durationSec * 0.62);
    env.gain.exponentialRampToValueAtTime(0.001, time + durationSec);

    sub.connect(lp);
    harm.connect(harmGain);
    harmGain.connect(lp);
    lp.connect(env);
    env.connect(drumBus);

    sub.start(time);
    harm.start(time);
    sub.stop(time + durationSec + 0.04);
    harm.stop(time + durationSec + 0.04);
  }
}

export interface ViralBarSpec {
  bassMidi: number;
  bassSlideMidi?: number;
  chordMidis: number[];
  stringPadMidis: number[];
  /** Step index (0..15) -> { midi, durBeats, vel, glideFrom? } */
  soloNotes: Record<number, { midi: number; durBeats: number; vel?: number; glideFrom?: number }>;
  brassSteps?: number[];
}

export interface ViralBeatArrangement {
  bpm: number;
  swing: number;
  leadInstrument: 'piano' | 'guitar' | 'violin' | 'gfunk' | 'brass_flute' | 'beatbox';
  chordInstrument: 'piano' | 'rhodes' | 'guitar' | 'strings';
  bars: ViralBarSpec[]; // 8 full bars (128 sixteenth-note steps)
}

/**
 * 8 Hand-Crafted Emotional Viral Rap Instrumental Arrangements (8-Bar Loops with Real Solos!)
 * Inspired by iconic viral hip-hop, boom-bap, sad guitar trap, UK/BR drill, G-Funk & Baile hits.
 */
export const VIRAL_BEAT_ARRANGEMENTS: Record<BeatStyleId, ViralBeatArrangement> = {
  // 1. Boom Bap Viral 90s (D minor — emotional grand piano & soulful strings solo)
  boom_bap: {
    bpm: 92,
    swing: 0.08,
    leadInstrument: 'piano',
    chordInstrument: 'piano',
    bars: [
      {
        bassMidi: 38, // D2
        chordMidis: [50, 53, 57, 60], // Dm7
        stringPadMidis: [62, 65, 69],
        brassSteps: [0],
        soloNotes: {
          0: { midi: 69, durBeats: 1.0, vel: 0.78 },
          4: { midi: 72, durBeats: 0.75, vel: 0.74 },
          6: { midi: 74, durBeats: 1.25, vel: 0.85 },
          12: { midi: 72, durBeats: 0.75, vel: 0.72 },
          14: { midi: 69, durBeats: 0.75, vel: 0.76 },
        },
      },
      {
        bassMidi: 34, // Bb1
        chordMidis: [46, 50, 53, 57], // Bbmaj7
        stringPadMidis: [58, 62, 65],
        brassSteps: [10],
        soloNotes: {
          0: { midi: 65, durBeats: 1.25, vel: 0.76 },
          6: { midi: 69, durBeats: 0.75, vel: 0.72 },
          8: { midi: 70, durBeats: 1.25, vel: 0.82 },
          14: { midi: 69, durBeats: 0.75, vel: 0.7 },
        },
      },
      {
        bassMidi: 43, // G2
        chordMidis: [55, 58, 62, 65], // Gm7
        stringPadMidis: [62, 67, 70],
        brassSteps: [0],
        soloNotes: {
          0: { midi: 67, durBeats: 1.0, vel: 0.76 },
          4: { midi: 70, durBeats: 0.75, vel: 0.74 },
          6: { midi: 74, durBeats: 1.25, vel: 0.84 },
          12: { midi: 72, durBeats: 1.0, vel: 0.76 },
        },
      },
      {
        bassMidi: 45, // A2
        chordMidis: [52, 55, 57, 61], // A7
        stringPadMidis: [61, 64, 69],
        brassSteps: [0, 12],
        soloNotes: {
          0: { midi: 69, durBeats: 1.0, vel: 0.8 },
          4: { midi: 73, durBeats: 0.75, vel: 0.82 },
          8: { midi: 76, durBeats: 1.25, vel: 0.88 },
          14: { midi: 74, durBeats: 0.6, vel: 0.78 },
        },
      },
      // Bars 5-8: Emotional high-register viral piano solo climax!
      {
        bassMidi: 38,
        chordMidis: [50, 53, 57, 60],
        stringPadMidis: [62, 65, 69, 74],
        brassSteps: [0],
        soloNotes: {
          0: { midi: 74, durBeats: 1.25, vel: 0.88 },
          4: { midi: 77, durBeats: 0.75, vel: 0.84 },
          6: { midi: 76, durBeats: 0.75, vel: 0.8 },
          8: { midi: 74, durBeats: 1.0, vel: 0.84 },
          12: { midi: 72, durBeats: 0.75, vel: 0.78 },
          14: { midi: 69, durBeats: 0.8, vel: 0.76 },
        },
      },
      {
        bassMidi: 34,
        chordMidis: [46, 50, 53, 57],
        stringPadMidis: [58, 62, 65, 70],
        soloNotes: {
          0: { midi: 70, durBeats: 1.25, vel: 0.84 },
          6: { midi: 72, durBeats: 0.75, vel: 0.8 },
          8: { midi: 74, durBeats: 1.25, vel: 0.86 },
          14: { midi: 72, durBeats: 0.65, vel: 0.75 },
        },
      },
      {
        bassMidi: 43,
        chordMidis: [55, 58, 62, 65],
        stringPadMidis: [62, 67, 70, 74],
        soloNotes: {
          0: { midi: 74, durBeats: 0.8, vel: 0.85 },
          3: { midi: 77, durBeats: 0.8, vel: 0.88 },
          6: { midi: 79, durBeats: 1.25, vel: 0.9 },
          12: { midi: 77, durBeats: 0.75, vel: 0.82 },
          14: { midi: 74, durBeats: 0.75, vel: 0.78 },
        },
      },
      {
        bassMidi: 45,
        chordMidis: [52, 55, 57, 61],
        stringPadMidis: [61, 64, 69, 73],
        brassSteps: [0, 12],
        soloNotes: {
          0: { midi: 76, durBeats: 1.0, vel: 0.88 },
          4: { midi: 73, durBeats: 1.0, vel: 0.85 },
          8: { midi: 69, durBeats: 1.0, vel: 0.82 },
          12: { midi: 73, durBeats: 0.75, vel: 0.86 },
          14: { midi: 76, durBeats: 0.75, vel: 0.9 },
        },
      },
    ],
  },

  // 2. Trap Viral — Acoustic Nylon Guitar Solo & Sliding 808 (F# minor — Matuê / Travis / Juice vibe)
  trap_pesado: {
    bpm: 132,
    swing: 0.02,
    leadInstrument: 'guitar',
    chordInstrument: 'guitar',
    bars: [
      {
        bassMidi: 42, // F#2
        bassSlideMidi: 45,
        chordMidis: [54, 57, 61], // F#m
        stringPadMidis: [66, 69, 73],
        brassSteps: [0],
        soloNotes: {
          0: { midi: 66, durBeats: 1.2, vel: 0.82 },
          3: { midi: 69, durBeats: 1.0, vel: 0.74 },
          6: { midi: 73, durBeats: 1.3, vel: 0.86 },
          10: { midi: 71, durBeats: 1.0, vel: 0.76 },
          13: { midi: 69, durBeats: 1.0, vel: 0.78 },
        },
      },
      {
        bassMidi: 38, // D2
        chordMidis: [50, 54, 57], // Dmaj
        stringPadMidis: [62, 66, 69],
        soloNotes: {
          0: { midi: 69, durBeats: 1.2, vel: 0.8 },
          3: { midi: 74, durBeats: 1.1, vel: 0.86 },
          6: { midi: 73, durBeats: 1.2, vel: 0.82 },
          10: { midi: 69, durBeats: 1.0, vel: 0.74 },
          14: { midi: 66, durBeats: 0.9, vel: 0.72 },
        },
      },
      {
        bassMidi: 45, // A2
        chordMidis: [57, 61, 64], // Amaj
        stringPadMidis: [64, 69, 73],
        soloNotes: {
          0: { midi: 64, durBeats: 1.2, vel: 0.78 },
          3: { midi: 69, durBeats: 1.0, vel: 0.82 },
          6: { midi: 73, durBeats: 1.3, vel: 0.88 },
          10: { midi: 76, durBeats: 1.2, vel: 0.9 },
          14: { midi: 73, durBeats: 0.9, vel: 0.78 },
        },
      },
      {
        bassMidi: 40, // E2
        bassSlideMidi: 44,
        chordMidis: [52, 56, 59], // Emaj
        stringPadMidis: [64, 68, 71],
        brassSteps: [0, 12],
        soloNotes: {
          0: { midi: 71, durBeats: 1.2, vel: 0.84 },
          4: { midi: 68, durBeats: 1.1, vel: 0.8 },
          8: { midi: 71, durBeats: 1.1, vel: 0.84 },
          12: { midi: 73, durBeats: 1.1, vel: 0.86 },
        },
      },
      // Bars 5-8: Virtuosic emotional nylon guitar solo arpeggio + weeping strings
      {
        bassMidi: 42,
        chordMidis: [54, 57, 61],
        stringPadMidis: [66, 69, 73, 78],
        soloNotes: {
          0: { midi: 78, durBeats: 1.3, vel: 0.9 },
          3: { midi: 76, durBeats: 0.9, vel: 0.82 },
          6: { midi: 73, durBeats: 1.2, vel: 0.85 },
          10: { midi: 76, durBeats: 1.0, vel: 0.84 },
          13: { midi: 73, durBeats: 1.0, vel: 0.8 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 54, 57],
        stringPadMidis: [62, 66, 69, 74],
        soloNotes: {
          0: { midi: 74, durBeats: 1.3, vel: 0.88 },
          4: { midi: 73, durBeats: 1.0, vel: 0.82 },
          8: { midi: 69, durBeats: 1.2, vel: 0.84 },
          12: { midi: 73, durBeats: 1.0, vel: 0.8 },
        },
      },
      {
        bassMidi: 45,
        chordMidis: [57, 61, 64],
        stringPadMidis: [64, 69, 73, 76],
        soloNotes: {
          0: { midi: 76, durBeats: 1.3, vel: 0.9 },
          3: { midi: 78, durBeats: 1.0, vel: 0.88 },
          6: { midi: 81, durBeats: 1.5, vel: 0.92 },
          12: { midi: 78, durBeats: 1.0, vel: 0.84 },
          14: { midi: 76, durBeats: 0.9, vel: 0.8 },
        },
      },
      {
        bassMidi: 40,
        bassSlideMidi: 42,
        chordMidis: [52, 56, 59],
        stringPadMidis: [64, 68, 71, 76],
        brassSteps: [0, 12],
        soloNotes: {
          0: { midi: 76, durBeats: 1.1, vel: 0.88 },
          4: { midi: 75, durBeats: 1.1, vel: 0.85 },
          8: { midi: 71, durBeats: 1.1, vel: 0.82 },
          12: { midi: 68, durBeats: 1.2, vel: 0.8 },
        },
      },
    ],
  },

  // 3. Drill Viral Cinematográfico (C minor — haunting dark piano + weeping violin solo!)
  drill_uk_br: {
    bpm: 140,
    swing: 0.03,
    leadInstrument: 'violin',
    chordInstrument: 'piano',
    bars: [
      {
        bassMidi: 36, // C2
        bassSlideMidi: 48,
        chordMidis: [48, 51, 55], // Cm
        stringPadMidis: [60, 63, 67],
        brassSteps: [0],
        soloNotes: {
          0: { midi: 72, durBeats: 1.5, vel: 0.82 },
          6: { midi: 75, durBeats: 1.25, vel: 0.84 },
          11: { midi: 74, durBeats: 1.25, vel: 0.8 },
        },
      },
      {
        bassMidi: 44, // Ab2
        bassSlideMidi: 39,
        chordMidis: [44, 48, 51], // Ab
        stringPadMidis: [56, 60, 63],
        soloNotes: {
          0: { midi: 75, durBeats: 1.5, vel: 0.86 },
          6: { midi: 72, durBeats: 1.25, vel: 0.8 },
          12: { midi: 70, durBeats: 1.25, vel: 0.78 },
        },
      },
      {
        bassMidi: 41, // F2
        bassSlideMidi: 48,
        chordMidis: [53, 56, 60], // Fm
        stringPadMidis: [60, 65, 68],
        soloNotes: {
          0: { midi: 77, durBeats: 1.5, vel: 0.88 },
          6: { midi: 75, durBeats: 1.25, vel: 0.84 },
          11: { midi: 72, durBeats: 1.25, vel: 0.8 },
        },
      },
      {
        bassMidi: 43, // G2
        bassSlideMidi: 36,
        chordMidis: [47, 50, 55], // G
        stringPadMidis: [59, 62, 67],
        brassSteps: [0, 10],
        soloNotes: {
          0: { midi: 74, durBeats: 1.75, vel: 0.86 },
          8: { midi: 71, durBeats: 1.75, vel: 0.84 },
        },
      },
      // Bars 5-8: Intense high violin viral drill climax solo
      {
        bassMidi: 36,
        bassSlideMidi: 43,
        chordMidis: [48, 51, 55],
        stringPadMidis: [60, 63, 67, 72],
        soloNotes: {
          0: { midi: 79, durBeats: 1.5, vel: 0.9 },
          6: { midi: 75, durBeats: 1.0, vel: 0.84 },
          10: { midi: 77, durBeats: 1.5, vel: 0.88 },
        },
      },
      {
        bassMidi: 44,
        bassSlideMidi: 48,
        chordMidis: [44, 48, 51],
        stringPadMidis: [56, 60, 63, 68],
        soloNotes: {
          0: { midi: 80, durBeats: 1.5, vel: 0.92 },
          6: { midi: 79, durBeats: 1.25, vel: 0.86 },
          12: { midi: 75, durBeats: 1.25, vel: 0.82 },
        },
      },
      {
        bassMidi: 41,
        bassSlideMidi: 44,
        chordMidis: [53, 56, 60],
        stringPadMidis: [60, 65, 68, 72],
        soloNotes: {
          0: { midi: 77, durBeats: 1.25, vel: 0.88 },
          5: { midi: 75, durBeats: 1.0, vel: 0.84 },
          9: { midi: 74, durBeats: 1.5, vel: 0.86 },
        },
      },
      {
        bassMidi: 43,
        bassSlideMidi: 36,
        chordMidis: [47, 50, 55],
        stringPadMidis: [59, 62, 67, 71],
        brassSteps: [0, 10],
        soloNotes: {
          0: { midi: 74, durBeats: 1.5, vel: 0.88 },
          6: { midi: 71, durBeats: 1.0, vel: 0.84 },
          10: { midi: 74, durBeats: 1.5, vel: 0.9 },
        },
      },
    ],
  },

  // 4. Funk Mandelão & Metais Viral BR (E minor — heavy Baile SP brass/flute hook!)
  funk_mandelao: {
    bpm: 130,
    swing: 0.02,
    leadInstrument: 'brass_flute',
    chordInstrument: 'piano',
    bars: [
      {
        bassMidi: 40, // E2
        chordMidis: [52, 55, 59], // Em
        stringPadMidis: [64, 67, 71],
        brassSteps: [0, 3],
        soloNotes: {
          0: { midi: 76, durBeats: 0.8, vel: 0.85 },
          3: { midi: 79, durBeats: 0.8, vel: 0.88 },
          6: { midi: 78, durBeats: 0.9, vel: 0.84 },
          10: { midi: 76, durBeats: 0.8, vel: 0.82 },
          12: { midi: 71, durBeats: 1.0, vel: 0.85 },
        },
      },
      {
        bassMidi: 36, // C2
        chordMidis: [48, 52, 55], // C
        stringPadMidis: [60, 64, 67],
        brassSteps: [0, 6],
        soloNotes: {
          0: { midi: 72, durBeats: 0.9, vel: 0.84 },
          3: { midi: 76, durBeats: 0.9, vel: 0.86 },
          6: { midi: 79, durBeats: 1.1, vel: 0.9 },
          12: { midi: 76, durBeats: 0.9, vel: 0.82 },
        },
      },
      {
        bassMidi: 38, // D2
        chordMidis: [50, 54, 57], // D
        stringPadMidis: [62, 66, 69],
        brassSteps: [0, 3],
        soloNotes: {
          0: { midi: 74, durBeats: 0.9, vel: 0.85 },
          3: { midi: 78, durBeats: 0.9, vel: 0.86 },
          6: { midi: 81, durBeats: 1.2, vel: 0.9 },
          12: { midi: 78, durBeats: 0.9, vel: 0.82 },
        },
      },
      {
        bassMidi: 35, // B1
        chordMidis: [47, 51, 54], // B
        stringPadMidis: [59, 63, 66],
        brassSteps: [0, 8, 10, 12],
        soloNotes: {
          0: { midi: 75, durBeats: 1.0, vel: 0.88 },
          6: { midi: 78, durBeats: 0.9, vel: 0.88 },
          10: { midi: 79, durBeats: 0.8, vel: 0.9 },
          12: { midi: 83, durBeats: 1.0, vel: 0.92 },
        },
      },
      {
        bassMidi: 40,
        chordMidis: [52, 55, 59],
        stringPadMidis: [64, 67, 71, 76],
        brassSteps: [0, 3],
        soloNotes: {
          0: { midi: 83, durBeats: 0.9, vel: 0.9 },
          3: { midi: 79, durBeats: 0.8, vel: 0.85 },
          6: { midi: 76, durBeats: 1.0, vel: 0.84 },
          10: { midi: 79, durBeats: 0.8, vel: 0.86 },
          13: { midi: 81, durBeats: 0.9, vel: 0.88 },
        },
      },
      {
        bassMidi: 36,
        chordMidis: [48, 52, 55],
        stringPadMidis: [60, 64, 67, 72],
        brassSteps: [0, 6],
        soloNotes: {
          0: { midi: 79, durBeats: 1.0, vel: 0.88 },
          6: { midi: 76, durBeats: 1.0, vel: 0.84 },
          10: { midi: 72, durBeats: 1.0, vel: 0.82 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 54, 57],
        stringPadMidis: [62, 66, 69, 74],
        brassSteps: [0, 3],
        soloNotes: {
          0: { midi: 78, durBeats: 0.9, vel: 0.86 },
          3: { midi: 81, durBeats: 1.0, vel: 0.9 },
          8: { midi: 79, durBeats: 0.9, vel: 0.86 },
          12: { midi: 78, durBeats: 0.9, vel: 0.84 },
        },
      },
      {
        bassMidi: 35,
        chordMidis: [47, 51, 54],
        stringPadMidis: [59, 63, 66, 71],
        brassSteps: [0, 8, 10, 12],
        soloNotes: {
          0: { midi: 75, durBeats: 1.0, vel: 0.88 },
          6: { midi: 79, durBeats: 0.9, vel: 0.88 },
          10: { midi: 78, durBeats: 0.8, vel: 0.88 },
          12: { midi: 75, durBeats: 1.1, vel: 0.9 },
        },
      },
    ],
  },

  // 5. West Coast G-Funk Viral (G minor — iconic singing Moog portamento whistle solo + Rhodes)
  gfunk_west: {
    bpm: 94,
    swing: 0.09,
    leadInstrument: 'gfunk',
    chordInstrument: 'rhodes',
    bars: [
      {
        bassMidi: 43, // G2
        chordMidis: [55, 58, 62, 65], // Gm7
        stringPadMidis: [67, 70, 74],
        brassSteps: [0],
        soloNotes: {
          2: { midi: 82, durBeats: 1.25, vel: 0.8, glideFrom: 79 },
          8: { midi: 86, durBeats: 1.0, vel: 0.84, glideFrom: 82 },
          12: { midi: 84, durBeats: 1.0, vel: 0.78, glideFrom: 86 },
        },
      },
      {
        bassMidi: 41, // F2
        chordMidis: [53, 57, 60, 64], // Fmaj7
        stringPadMidis: [65, 69, 72],
        soloNotes: {
          0: { midi: 81, durBeats: 1.5, vel: 0.8, glideFrom: 84 },
          8: { midi: 79, durBeats: 1.0, vel: 0.76, glideFrom: 81 },
          12: { midi: 81, durBeats: 0.9, vel: 0.78, glideFrom: 79 },
        },
      },
      {
        bassMidi: 39, // Eb2
        chordMidis: [51, 55, 58, 62], // Ebmaj7
        stringPadMidis: [63, 67, 70],
        soloNotes: {
          2: { midi: 82, durBeats: 1.25, vel: 0.82, glideFrom: 79 },
          8: { midi: 86, durBeats: 1.25, vel: 0.86, glideFrom: 82 },
          14: { midi: 82, durBeats: 0.75, vel: 0.78, glideFrom: 86 },
        },
      },
      {
        bassMidi: 38, // D2
        chordMidis: [50, 54, 57, 60], // D7
        stringPadMidis: [62, 66, 69],
        brassSteps: [12],
        soloNotes: {
          0: { midi: 81, durBeats: 1.5, vel: 0.84, glideFrom: 82 },
          8: { midi: 78, durBeats: 1.5, vel: 0.82, glideFrom: 81 },
        },
      },
      {
        bassMidi: 43,
        chordMidis: [55, 58, 62, 65],
        stringPadMidis: [67, 70, 74, 79],
        soloNotes: {
          0: { midi: 79, durBeats: 1.0, vel: 0.84, glideFrom: 74 },
          4: { midi: 82, durBeats: 1.0, vel: 0.86, glideFrom: 79 },
          8: { midi: 86, durBeats: 1.25, vel: 0.9, glideFrom: 82 },
          14: { midi: 89, durBeats: 0.75, vel: 0.88, glideFrom: 86 },
        },
      },
      {
        bassMidi: 41,
        chordMidis: [53, 57, 60, 64],
        stringPadMidis: [65, 69, 72, 77],
        soloNotes: {
          0: { midi: 88, durBeats: 1.5, vel: 0.86, glideFrom: 89 },
          8: { midi: 86, durBeats: 1.0, vel: 0.82, glideFrom: 88 },
          12: { midi: 84, durBeats: 1.0, vel: 0.8, glideFrom: 86 },
        },
      },
      {
        bassMidi: 39,
        chordMidis: [51, 55, 58, 62],
        stringPadMidis: [63, 67, 70, 74],
        soloNotes: {
          0: { midi: 82, durBeats: 1.25, vel: 0.84, glideFrom: 84 },
          6: { midi: 86, durBeats: 1.25, vel: 0.88, glideFrom: 82 },
          12: { midi: 84, durBeats: 1.0, vel: 0.82, glideFrom: 86 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 54, 57, 60],
        stringPadMidis: [62, 66, 69, 74],
        brassSteps: [12],
        soloNotes: {
          0: { midi: 81, durBeats: 1.25, vel: 0.84, glideFrom: 84 },
          6: { midi: 78, durBeats: 1.25, vel: 0.82, glideFrom: 81 },
          12: { midi: 79, durBeats: 1.0, vel: 0.84, glideFrom: 78 },
        },
      },
    ],
  },

  // 6. Lo-Fi Cypher Acústico (A minor — Poesia Acústica / Baco / Nujabes guitar & Rhodes solo)
  lofi_cypher: {
    bpm: 86,
    swing: 0.1,
    leadInstrument: 'guitar',
    chordInstrument: 'rhodes',
    bars: [
      {
        bassMidi: 45, // A2
        chordMidis: [57, 60, 64, 67], // Am7
        stringPadMidis: [64, 69, 72],
        soloNotes: {
          0: { midi: 69, durBeats: 1.25, vel: 0.78 },
          4: { midi: 72, durBeats: 1.0, vel: 0.74 },
          6: { midi: 76, durBeats: 1.5, vel: 0.82 },
          12: { midi: 74, durBeats: 1.0, vel: 0.72 },
        },
      },
      {
        bassMidi: 41, // F2
        chordMidis: [53, 57, 60, 64], // Fmaj7
        stringPadMidis: [60, 65, 69],
        soloNotes: {
          0: { midi: 72, durBeats: 1.5, vel: 0.78 },
          6: { midi: 69, durBeats: 1.0, vel: 0.74 },
          10: { midi: 72, durBeats: 1.25, vel: 0.78 },
        },
      },
      {
        bassMidi: 38, // D2
        chordMidis: [50, 53, 57, 60], // Dm7
        stringPadMidis: [62, 65, 69],
        soloNotes: {
          0: { midi: 74, durBeats: 1.25, vel: 0.8 },
          4: { midi: 72, durBeats: 1.0, vel: 0.76 },
          8: { midi: 69, durBeats: 1.25, vel: 0.78 },
          14: { midi: 67, durBeats: 0.8, vel: 0.72 },
        },
      },
      {
        bassMidi: 40, // E2
        chordMidis: [52, 56, 59, 62], // E7
        stringPadMidis: [64, 68, 71],
        soloNotes: {
          0: { midi: 68, durBeats: 1.5, vel: 0.8 },
          8: { midi: 71, durBeats: 1.0, vel: 0.78 },
          12: { midi: 76, durBeats: 1.0, vel: 0.84 },
        },
      },
      {
        bassMidi: 45,
        chordMidis: [57, 60, 64, 67],
        stringPadMidis: [64, 69, 72, 76],
        soloNotes: {
          0: { midi: 76, durBeats: 1.25, vel: 0.84 },
          4: { midi: 79, durBeats: 1.0, vel: 0.82 },
          8: { midi: 81, durBeats: 1.5, vel: 0.86 },
          14: { midi: 79, durBeats: 0.8, vel: 0.78 },
        },
      },
      {
        bassMidi: 41,
        chordMidis: [53, 57, 60, 64],
        stringPadMidis: [60, 65, 69, 72],
        soloNotes: {
          0: { midi: 76, durBeats: 1.5, vel: 0.82 },
          6: { midi: 74, durBeats: 1.0, vel: 0.78 },
          10: { midi: 72, durBeats: 1.25, vel: 0.8 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 53, 57, 60],
        stringPadMidis: [62, 65, 69, 74],
        soloNotes: {
          0: { midi: 74, durBeats: 1.25, vel: 0.82 },
          6: { midi: 76, durBeats: 1.0, vel: 0.82 },
          10: { midi: 74, durBeats: 1.25, vel: 0.8 },
        },
      },
      {
        bassMidi: 40,
        chordMidis: [52, 56, 59, 62],
        stringPadMidis: [64, 68, 71, 76],
        soloNotes: {
          0: { midi: 71, durBeats: 1.25, vel: 0.8 },
          6: { midi: 68, durBeats: 1.25, vel: 0.78 },
          12: { midi: 71, durBeats: 1.0, vel: 0.82 },
        },
      },
    ],
  },

  // 7. Arena Grime / Orchestral Battle Anthem (E minor — Eminem / Stormzy epic violin & brass solo)
  grime_140: {
    bpm: 138,
    swing: 0.02,
    leadInstrument: 'violin',
    chordInstrument: 'piano',
    bars: [
      {
        bassMidi: 40,
        chordMidis: [52, 55, 59],
        stringPadMidis: [64, 67, 71],
        brassSteps: [0, 6],
        soloNotes: {
          0: { midi: 76, durBeats: 1.25, vel: 0.88 },
          6: { midi: 79, durBeats: 1.25, vel: 0.9 },
          12: { midi: 78, durBeats: 1.0, vel: 0.85 },
        },
      },
      {
        bassMidi: 36,
        chordMidis: [48, 52, 55],
        stringPadMidis: [60, 64, 67],
        brassSteps: [0],
        soloNotes: {
          0: { midi: 79, durBeats: 1.5, vel: 0.9 },
          8: { midi: 76, durBeats: 1.5, vel: 0.85 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 54, 57],
        stringPadMidis: [62, 66, 69],
        brassSteps: [0, 6],
        soloNotes: {
          0: { midi: 81, durBeats: 1.5, vel: 0.92 },
          8: { midi: 78, durBeats: 1.5, vel: 0.86 },
        },
      },
      {
        bassMidi: 35,
        chordMidis: [47, 51, 54],
        stringPadMidis: [59, 63, 66],
        brassSteps: [0, 12],
        soloNotes: {
          0: { midi: 79, durBeats: 1.25, vel: 0.88 },
          6: { midi: 78, durBeats: 1.25, vel: 0.88 },
          12: { midi: 75, durBeats: 1.25, vel: 0.9 },
        },
      },
      {
        bassMidi: 40,
        chordMidis: [52, 55, 59],
        stringPadMidis: [64, 67, 71, 76],
        brassSteps: [0, 6],
        soloNotes: {
          0: { midi: 83, durBeats: 1.5, vel: 0.92 },
          6: { midi: 81, durBeats: 1.0, vel: 0.88 },
          10: { midi: 79, durBeats: 1.5, vel: 0.88 },
        },
      },
      {
        bassMidi: 36,
        chordMidis: [48, 52, 55],
        stringPadMidis: [60, 64, 67, 72],
        soloNotes: {
          0: { midi: 84, durBeats: 1.5, vel: 0.94 },
          8: { midi: 83, durBeats: 1.5, vel: 0.9 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 54, 57],
        stringPadMidis: [62, 66, 69, 74],
        brassSteps: [0, 6],
        soloNotes: {
          0: { midi: 81, durBeats: 1.5, vel: 0.92 },
          8: { midi: 79, durBeats: 1.5, vel: 0.88 },
        },
      },
      {
        bassMidi: 35,
        chordMidis: [47, 51, 54],
        stringPadMidis: [59, 63, 66, 71],
        brassSteps: [0, 10, 12],
        soloNotes: {
          0: { midi: 78, durBeats: 1.5, vel: 0.9 },
          8: { midi: 75, durBeats: 1.5, vel: 0.9 },
        },
      },
    ],
  },

  // 8. Beatbox Loopstation Live (D minor — Incredibox / Grand Beatbox Battle harmonic groove)
  beatbox_acapella: {
    bpm: 104,
    swing: 0.05,
    leadInstrument: 'beatbox',
    chordInstrument: 'rhodes',
    bars: [
      {
        bassMidi: 38,
        chordMidis: [50, 53, 57],
        stringPadMidis: [62, 65, 69],
        brassSteps: [0],
        soloNotes: {
          2: { midi: 69, durBeats: 0.75, vel: 0.7 },
          10: { midi: 72, durBeats: 0.75, vel: 0.74 },
        },
      },
      {
        bassMidi: 34,
        chordMidis: [46, 50, 53],
        stringPadMidis: [58, 62, 65],
        soloNotes: {
          2: { midi: 70, durBeats: 0.75, vel: 0.72 },
          10: { midi: 69, durBeats: 0.75, vel: 0.7 },
        },
      },
      {
        bassMidi: 43,
        chordMidis: [55, 58, 62],
        stringPadMidis: [62, 67, 70],
        soloNotes: {
          2: { midi: 74, durBeats: 0.75, vel: 0.76 },
          10: { midi: 72, durBeats: 0.75, vel: 0.72 },
        },
      },
      {
        bassMidi: 45,
        chordMidis: [52, 57, 61],
        stringPadMidis: [61, 64, 69],
        brassSteps: [0],
        soloNotes: {
          2: { midi: 73, durBeats: 0.75, vel: 0.76 },
          10: { midi: 76, durBeats: 0.9, vel: 0.8 },
        },
      },
      {
        bassMidi: 38,
        chordMidis: [50, 53, 57],
        stringPadMidis: [62, 65, 69],
        soloNotes: {
          2: { midi: 74, durBeats: 0.8, vel: 0.78 },
          10: { midi: 77, durBeats: 0.8, vel: 0.8 },
        },
      },
      {
        bassMidi: 34,
        chordMidis: [46, 50, 53],
        stringPadMidis: [58, 62, 65],
        soloNotes: {
          2: { midi: 74, durBeats: 0.8, vel: 0.76 },
          10: { midi: 70, durBeats: 0.8, vel: 0.74 },
        },
      },
      {
        bassMidi: 43,
        chordMidis: [55, 58, 62],
        stringPadMidis: [62, 67, 70],
        soloNotes: {
          2: { midi: 79, durBeats: 0.8, vel: 0.8 },
          10: { midi: 74, durBeats: 0.8, vel: 0.76 },
        },
      },
      {
        bassMidi: 45,
        chordMidis: [52, 57, 61],
        stringPadMidis: [61, 64, 69],
        brassSteps: [0],
        soloNotes: {
          2: { midi: 76, durBeats: 0.8, vel: 0.8 },
          10: { midi: 73, durBeats: 0.8, vel: 0.78 },
        },
      },
    ],
  },
};
