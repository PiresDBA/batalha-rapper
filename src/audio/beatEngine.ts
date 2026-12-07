import { BEAT_STYLES, VOICE_PROFILES } from '../data/catalog';
import {
  createStudioReverbIR,
  createWarmSaturationCurve,
  midiToFreq,
  StudioInstrumentRack,
  VIRAL_BEAT_ARRANGEMENTS,
  type StudioBus,
} from './studioInstruments';
import {
  computeBeatLockedPlaybackRate,
  computeDelayToNextBeatSec,
  computeSyncedEchoDelaySec,
  planBeatLockedBarSchedule,
  segmentVocalIntoBars,
} from './vocalSync';
import type { BeatStyleId, VoiceProfileId } from '../types/game';

export interface OrchestraMix {
  drums: boolean;
  bass: boolean;
  brass: boolean;
  strings: boolean;
  beatboxVocals: boolean;
  keys: boolean;
}

export interface VocalPlaybackHandle {
  durationSec: number;
  finished: Promise<void>;
}

/**
 * Studio-Grade Hip-Hop Beat & Vocal Mastering Engine
 * - Sample-accurate lookahead Web Audio scheduler (ZERO setTimeout drift!)
 * - 8 full 8-bar (128-step) emotional viral rap instrumental arrangements with real solos
 *   (Karplus-Strong acoustic guitar, Concert Grand Piano, Bowed Solo Violin, Rhodes, G-Funk Moog, Warm Brass)
 * - Stereo Hall Convolution Reverb + Warm Analog Saturation + Kick Sidechain Pumping
 * - Strict turn-completion vocal playback with zero rhyme cutoffs and exact downbeat lock
 */
class CyphaAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterComp: DynamicsCompressorNode | null = null;
  private beatGain: GainNode | null = null;
  private melodicDryBus: GainNode | null = null;
  private sidechainGain: GainNode | null = null;
  private drumBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private vocalBus: GainNode | null = null;
  private vocalWarmthEq: BiquadFilterNode | null = null;
  private vocalPresenceEq: BiquadFilterNode | null = null;
  private vocalDelayNode: DelayNode | null = null;
  private vocalAnalyser: AnalyserNode | null = null;
  private vocalDataArray: Uint8Array<ArrayBuffer> | null = null;

  private readonly rack = new StudioInstrumentRack();
  private readonly guitarCache = new Map<number, AudioBuffer>();
  private noiseBuffer: AudioBuffer | null = null;

  // Sample-accurate Web Audio lookahead scheduler state (zero drift!)
  private lookaheadTimerId: number | null = null;
  private step = 0; // 0..127 (8 full musical bars of 16th notes)
  private nextStepCtxTime = 0;
  private currentStyle: BeatStyleId = 'boom_bap';
  private currentBpm = 92;
  private isPlayingBeat = false;
  private isMuted = false;
  private beatVolume = 0.62;
  private mix: OrchestraMix = {
    drums: true,
    bass: true,
    brass: true,
    strings: true,
    beatboxVocals: true,
    keys: true,
  };

  // Live animation signals (read at 60Hz by Three.js without React re-renders)
  private beatPulse = 0;
  private lastBeatTime = 0;
  private vocalEnergy = 0;

  // Active vocal playback state with strict cancellation token
  private playbackToken = 0;
  private activeBufferSources: AudioBufferSourceNode[] = [];
  private activeSafetyTimer: number | null = null;
  private activeHtmlAudioTimer: number | null = null;
  private vocalStartCtxTime = 0;
  private vocalDurationSec = 0;
  private vocalPlaying = false;
  private currentAudioEl: HTMLAudioElement | null = null;
  private speechFallbackActive = false;
  private speechFallbackStartMs = 0;
  private cachedSpeechVoices: SpeechSynthesisVoice[] = [];

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      // Master Bus: Soft Studio Bus Compressor -> Master Gain -> Speakers
      this.masterComp = this.ctx.createDynamicsCompressor();
      this.masterComp.threshold.value = -9;
      this.masterComp.knee.value = 16;
      this.masterComp.ratio.value = 3.5;
      this.masterComp.attack.value = 0.006;
      this.masterComp.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : 0.94;
      this.masterComp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Warm analog soft-clip saturator on the instrumental beat bus
      const saturator = this.ctx.createWaveShaper();
      saturator.curve = createWarmSaturationCurve(1.45);
      saturator.oversample = '2x';

      this.beatGain = this.ctx.createGain();
      this.beatGain.gain.value = this.beatVolume;
      saturator.connect(this.beatGain);
      this.beatGain.connect(this.masterComp);

      // Drum & 808 Bus (punchy, direct to warm saturator)
      this.drumBus = this.ctx.createGain();
      this.drumBus.gain.value = 0.95;
      this.drumBus.connect(saturator);

      // Melodic Bus with subtle kick sidechain pump for real modern hip-hop bounce!
      this.melodicDryBus = this.ctx.createGain();
      this.melodicDryBus.gain.value = 0.92;
      this.sidechainGain = this.ctx.createGain();
      this.sidechainGain.gain.value = 1.0;
      this.melodicDryBus.connect(this.sidechainGain);
      this.sidechainGain.connect(saturator);

      // Stereo Studio Hall Convolution Reverb Send
      const convolver = this.ctx.createConvolver();
      convolver.buffer = createStudioReverbIR(this.ctx, 1.9, 2.7);
      const reverbReturn = this.ctx.createGain();
      reverbReturn.gain.value = 0.44;
      const reverbHp = this.ctx.createBiquadFilter();
      reverbHp.type = 'highpass';
      reverbHp.frequency.value = 210; // Keep sub-bass clean and mud-free

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.85;
      this.reverbSend.connect(reverbHp);
      reverbHp.connect(convolver);
      convolver.connect(reverbReturn);
      reverbReturn.connect(this.sidechainGain);

      // Dedicated Vocal Mastering Chain: HPF -> Warmth EQ -> Presence EQ -> Comp -> Dry + BPM Slapback -> Analyser
      this.vocalBus = this.ctx.createGain();
      this.vocalBus.gain.value = 1.38;

      const hpf = this.ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 82;

      const warmth = this.ctx.createBiquadFilter();
      warmth.type = 'peaking';
      warmth.frequency.value = 240;
      warmth.Q.value = 0.9;
      warmth.gain.value = 2.6;
      this.vocalWarmthEq = warmth;

      const presence = this.ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3100;
      presence.Q.value = 1.1;
      presence.gain.value = 3.8;
      this.vocalPresenceEq = presence;

      const vocalComp = this.ctx.createDynamicsCompressor();
      vocalComp.threshold.value = -16;
      vocalComp.ratio.value = 4.5;
      vocalComp.attack.value = 0.003;
      vocalComp.release.value = 0.12;

      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 256;
      this.vocalAnalyser = analyser;
      this.vocalDataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      // BPM-synced subtle stage slapback + slight studio hall send on vocals
      const delay = this.ctx.createDelay(0.45);
      delay.delayTime.value = computeSyncedEchoDelaySec(this.currentBpm);
      this.vocalDelayNode = delay;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'bandpass';
      delayFilter.frequency.value = 1650;
      const delayWet = this.ctx.createGain();
      delayWet.gain.value = 0.13;

      this.vocalBus.connect(hpf);
      hpf.connect(warmth);
      warmth.connect(presence);
      presence.connect(vocalComp);
      vocalComp.connect(analyser);
      analyser.connect(this.masterComp);

      vocalComp.connect(delay);
      delay.connect(delayFilter);
      delayFilter.connect(delayWet);
      delayWet.connect(this.masterComp);

      // Reusable 1.5s white noise buffer
      const bufSize = Math.floor(this.ctx.sampleRate * 1.5);
      const nb = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const ch = nb.getChannelData(0);
      for (let i = 0; i < bufSize; i += 1) {
        ch[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = nb;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getStudioBus(): StudioBus | null {
    if (!this.ctx || !this.melodicDryBus || !this.reverbSend || !this.drumBus || !this.noiseBuffer) {
      return null;
    }
    return {
      ctx: this.ctx,
      dryBus: this.melodicDryBus,
      reverbSend: this.reverbSend,
      drumBus: this.drumBus,
      noiseBuffer: this.noiseBuffer,
      guitarCache: this.guitarCache,
    };
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.94, this.ctx.currentTime, 0.02);
    }
    if (this.currentAudioEl) {
      this.currentAudioEl.muted = muted;
    }
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public setOrchestraMix(patch: Partial<OrchestraMix>): void {
    this.mix = { ...this.mix, ...patch };
  }

  public getOrchestraMix(): OrchestraMix {
    return { ...this.mix };
  }

  public setBeatVolume(vol: number): void {
    this.beatVolume = Math.max(0, Math.min(1, vol));
    this.applyBeatDucking();
  }

  private applyBeatDucking(): void {
    if (!this.beatGain || !this.ctx) return;
    // Gently duck backing instrumental under live vocals so MC delivery stays crisp & emotional
    const factor = this.vocalPlaying || this.speechFallbackActive ? 0.72 : 1.0;
    this.beatGain.gain.setTargetAtTime(this.beatVolume * factor, this.ctx.currentTime, 0.08);
  }

  /**
   * Starts the sample-accurate 8-bar (128-step) Viral Rap Instrumental Sequencer.
   * Uses a hardware AudioContext lookahead clock (ZERO setTimeout drift!).
   */
  public startBeat(styleId: BeatStyleId): void {
    this.currentStyle = styleId;
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stopBeat();
    this.isPlayingBeat = true;
    this.step = 0;

    const arr = VIRAL_BEAT_ARRANGEMENTS[styleId] ?? VIRAL_BEAT_ARRANGEMENTS.boom_bap;
    const styleDef = BEAT_STYLES.find((b) => b.id === styleId);
    this.currentBpm = arr.bpm || styleDef?.bpm || 92;

    if (this.vocalDelayNode) {
      this.vocalDelayNode.delayTime.setTargetAtTime(
        computeSyncedEchoDelaySec(this.currentBpm),
        ctx.currentTime,
        0.04
      );
    }

    const sixteenthSec = 60 / this.currentBpm / 4;
    const scheduleAheadSec = 0.14;
    this.nextStepCtxTime = ctx.currentTime + 0.04;

    const schedulerTick = () => {
      if (!this.isPlayingBeat || !this.ctx) return;
      if (this.ctx.state === 'suspended') {
        this.nextStepCtxTime = this.ctx.currentTime + 0.04;
        return;
      }

      // Catch up cleanly if the browser tab was backgrounded
      if (this.nextStepCtxTime < this.ctx.currentTime - 0.25) {
        this.nextStepCtxTime = this.ctx.currentTime + 0.04;
      }

      while (this.nextStepCtxTime < this.ctx.currentTime + scheduleAheadSec) {
        const swingOffset = this.step % 2 === 1 ? sixteenthSec * arr.swing : 0;
        const exactStepTime = this.nextStepCtxTime + swingOffset;
        this.scheduleStep(this.step, exactStepTime, styleId, this.currentBpm);
        this.step = (this.step + 1) % 128;
        this.nextStepCtxTime += sixteenthSec;
      }
    };

    schedulerTick();
    this.lookaheadTimerId = window.setInterval(schedulerTick, 25);
  }

  /**
   * Returns the exact sample-accurate AudioContext time of the upcoming strong beat (Beat 1/2/3/4)
   * so rapper vocals lock onto the hardware drum clock with < 1ms precision!
   */
  public getExactNextBeatCtxTime(): number {
    if (!this.ctx) return 0;
    if (!this.isPlayingBeat) return this.ctx.currentTime + 0.03;

    const sixteenthSec = 60 / this.currentBpm / 4;
    const mod4 = ((this.step % 4) + 4) % 4;
    const stepsUntilQuarter = mod4 === 0 ? 0 : 4 - mod4;
    let target = this.nextStepCtxTime + stepsUntilQuarter * sixteenthSec;
    // Give at least 35ms scheduling headroom so the audio thread never drops Bar 1's attack
    if (target < this.ctx.currentTime + 0.035) {
      target += sixteenthSec * 4;
    }
    return target;
  }

  public getTimeToNextBeatSec(): number {
    if (!this.isPlayingBeat || !this.ctx) return 0;
    const exactTarget = this.getExactNextBeatCtxTime();
    const diff = exactTarget - this.ctx.currentTime;
    return Math.max(0, Math.min((60 / this.currentBpm) * 1.25, diff));
  }

  public stopBeat(): void {
    this.isPlayingBeat = false;
    if (this.lookaheadTimerId !== null) {
      window.clearInterval(this.lookaheadTimerId);
      this.lookaheadTimerId = null;
    }
  }

  public stopAll(): void {
    this.stopBeat();
    this.stopVocals();
  }

  public getBeatPulse(): number {
    const elapsed = (performance.now() - this.lastBeatTime) / 1000;
    return Math.max(0, this.beatPulse - elapsed * 3.1);
  }

  public getVocalElapsedSec(): number {
    if (this.vocalPlaying && this.ctx && this.activeBufferSources.length > 0) {
      return Math.max(0, this.ctx.currentTime - this.vocalStartCtxTime);
    }
    if (this.currentAudioEl && !this.currentAudioEl.paused) {
      return this.currentAudioEl.currentTime || 0;
    }
    if (this.speechFallbackActive) {
      return Math.max(0, (performance.now() - this.speechFallbackStartMs) / 1000);
    }
    return 0;
  }

  public getVocalDurationSec(): number {
    return this.vocalDurationSec;
  }

  public isVocalActive(): boolean {
    return this.vocalPlaying || this.speechFallbackActive;
  }

  public getVocalEnergy(): number {
    if (this.vocalAnalyser && this.vocalDataArray && this.vocalPlaying) {
      this.vocalAnalyser.getByteTimeDomainData(this.vocalDataArray);
      let sum = 0;
      for (let i = 0; i < this.vocalDataArray.length; i += 1) {
        const v = (this.vocalDataArray[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / this.vocalDataArray.length);
      return Math.min(1, rms * 5.2);
    }
    if (this.speechFallbackActive) {
      const t = performance.now() * 0.019;
      return Math.max(0.14, Math.min(0.95, 0.5 + Math.sin(t) * 0.28 + Math.sin(t * 2.4) * 0.2));
    }
    return this.vocalEnergy * 0.9;
  }

  public triggerPunchlineDrop(): void {
    const ctx = this.ensureContext();
    const bus = this.getStudioBus();
    if (!ctx || !bus || this.isMuted) return;
    const now = ctx.currentTime;
    const arr = VIRAL_BEAT_ARRANGEMENTS[this.currentStyle] ?? VIRAL_BEAT_ARRANGEMENTS.boom_bap;
    const bar0 = arr.bars[0];
    if (this.mix.brass) {
      this.rack.playWarmBrass(bus, now, bar0.chordMidis, 0.65, 0.78);
    }
    if (this.mix.strings) {
      this.rack.playOrchestralStrings(bus, now, bar0.stringPadMidis, 1.1, 0.58);
    }
    this.playSfx('crowd_ohhh');
  }

  public playSfx(kind: 'punch' | 'crowd_ohhh' | 'horn' | 'victory'): void {
    const ctx = this.ensureContext();
    const bus = this.getStudioBus();
    if (!ctx || !this.masterComp || this.isMuted) return;
    const now = ctx.currentTime;

    if (kind === 'punch') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.28);
      gain.gain.setValueAtTime(0.42, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(gain);
      gain.connect(this.masterComp);
      osc.start(now);
      osc.stop(now + 0.34);
      return;
    }

    if (kind === 'horn' && bus) {
      this.rack.playWarmBrass(bus, now, [50, 57, 62, 65], 0.52, 0.72);
      return;
    }

    if (kind === 'crowd_ohhh') {
      if (!this.noiseBuffer) return;
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(560, now);
      filter.frequency.exponentialRampToValueAtTime(1180, now + 0.24);
      filter.frequency.exponentialRampToValueAtTime(720, now + 0.65);
      filter.Q.value = 2.0;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.005, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterComp);
      noise.start(now);
      noise.stop(now + 0.74);
      return;
    }

    if (kind === 'victory' && bus) {
      this.rack.playWarmBrass(bus, now, [50, 57, 62, 66], 0.58, 0.7);
      this.rack.playWarmBrass(bus, now + 0.3, [55, 62, 67, 71], 0.9, 0.8);
      this.rack.playOrchestralStrings(bus, now + 0.28, [67, 71, 74, 79], 1.5, 0.65);
    }
  }

  public stopVocals(): void {
    this.playbackToken += 1;
    this.speechFallbackActive = false;
    this.vocalPlaying = false;
    this.vocalEnergy = 0;
    this.vocalDurationSec = 0;

    if (this.activeSafetyTimer !== null) {
      window.clearTimeout(this.activeSafetyTimer);
      this.activeSafetyTimer = null;
    }
    if (this.activeHtmlAudioTimer !== null) {
      window.clearTimeout(this.activeHtmlAudioTimer);
      this.activeHtmlAudioTimer = null;
    }

    if (this.activeBufferSources.length > 0) {
      for (const src of this.activeBufferSources) {
        try {
          src.onended = null;
          src.stop();
          src.disconnect();
        } catch {
          // already stopped
        }
      }
      this.activeBufferSources = [];
    }
    if (this.currentAudioEl) {
      this.currentAudioEl.onended = null;
      this.currentAudioEl.onerror = null;
      this.currentAudioEl.pause();
      this.currentAudioEl.src = '';
      this.currentAudioEl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.applyBeatDucking();
  }

  /**
   * Decodes and plays WAV base64 audio through the Studio Vocal Mastering Chain:
   * - Awaits AudioContext resume so playback NEVER stalls or triggers early safety timeouts
   * - Segments vocal into individual bars on genuine breath pauses (>= 160ms)
   * - Locks EVERY bar onto the EXACT hardware AudioContext downbeat clock (ZERO drift!)
   * - OMITS duration clamp on the final bar so the last rhyme ALWAYS plays completely to the end
   * - Resolves `finished` ONLY after EVERY scheduled bar finishes playing (no opponent cut-in!)
   */
  public async playVocalWavBase64(
    base64Audio: string,
    bpm?: number,
    expectedBars = 4,
    mcSide: 'player' | 'rival' = 'player'
  ): Promise<VocalPlaybackHandle> {
    this.stopVocals();
    const myToken = this.playbackToken;
    const ctx = this.ensureContext();
    const targetBpm = bpm ?? this.currentBpm;

    if (ctx && this.vocalBus) {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        if (myToken !== this.playbackToken) {
          return { durationSec: 0, finished: Promise.resolve() };
        }

        const binaryStr = window.atob(base64Audio);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i += 1) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (myToken !== this.playbackToken) {
          return { durationSec: 0, finished: Promise.resolve() };
        }

        const channelData = audioBuffer.getChannelData(0);
        const segments = segmentVocalIntoBars(channelData, audioBuffer.sampleRate, expectedBars);
        const schedule = planBeatLockedBarSchedule(segments, targetBpm);

        if (schedule.items.length === 0) {
          throw new Error('Empty vocal schedule');
        }

        // Apply subtle contrasting stage microphone EQ so Player vs Rival feel unmistakably distinct
        if (this.vocalWarmthEq && this.vocalPresenceEq) {
          if (mcSide === 'player') {
            this.vocalWarmthEq.frequency.setTargetAtTime(220, ctx.currentTime, 0.02);
            this.vocalWarmthEq.gain.setTargetAtTime(3.0, ctx.currentTime, 0.02);
            this.vocalPresenceEq.frequency.setTargetAtTime(3000, ctx.currentTime, 0.02);
            this.vocalPresenceEq.gain.setTargetAtTime(3.6, ctx.currentTime, 0.02);
          } else {
            this.vocalWarmthEq.frequency.setTargetAtTime(320, ctx.currentTime, 0.02);
            this.vocalWarmthEq.gain.setTargetAtTime(1.4, ctx.currentTime, 0.02);
            this.vocalPresenceEq.frequency.setTargetAtTime(3800, ctx.currentTime, 0.02);
            this.vocalPresenceEq.gain.setTargetAtTime(4.8, ctx.currentTime, 0.02);
          }
        }

        if (this.vocalDelayNode) {
          this.vocalDelayNode.delayTime.setTargetAtTime(
            computeSyncedEchoDelaySec(targetBpm),
            ctx.currentTime,
            0.03
          );
        }

        // Lock Bar 1 onto the EXACT hardware sample clock of the upcoming drum downbeat!
        const baseStartCtxTime = this.isPlayingBeat
          ? this.getExactNextBeatCtxTime()
          : ctx.currentTime + 0.04;
        const beatWaitSec = Math.max(0, baseStartCtxTime - ctx.currentTime);

        const createdSources: AudioBufferSourceNode[] = [];
        // Compute exact true playback duration including the full unclipped tail of the final bar
        const lastItem = schedule.items[schedule.items.length - 1];
        const lastTrueSrcRemaining = Math.max(
          lastItem.srcDurationSec,
          audioBuffer.duration - lastItem.offsetSec
        );
        const lastTrueEffectiveDur = lastTrueSrcRemaining / lastItem.playbackRate;
        const totalDur = Math.max(
          1.5,
          lastItem.startOffsetFromDownbeatSec + lastTrueEffectiveDur
        );

        const finished = new Promise<void>((resolve) => {
          let settled = false;
          let endedCount = 0;

          const finishAll = () => {
            if (settled) return;
            settled = true;
            if (this.activeSafetyTimer !== null && myToken === this.playbackToken) {
              window.clearTimeout(this.activeSafetyTimer);
              this.activeSafetyTimer = null;
            }
            if (myToken === this.playbackToken && this.activeBufferSources === createdSources) {
              this.activeBufferSources = [];
              this.vocalPlaying = false;
              this.vocalEnergy = 0;
              this.applyBeatDucking();
            }
            resolve();
          };

          for (let i = 0; i < schedule.items.length; i += 1) {
            const item = schedule.items[i];
            const isLastBar = i === schedule.items.length - 1;
            const src = ctx.createBufferSource();
            src.buffer = audioBuffer;
            src.playbackRate.value = item.playbackRate;

            const env = ctx.createGain();
            const barStart = baseStartCtxTime + item.startOffsetFromDownbeatSec;
            const barDurOut = isLastBar ? lastTrueEffectiveDur : item.effectiveDurSec;
            const barEnd = barStart + barDurOut;
            const fadeIn = Math.min(0.012, barDurOut * 0.08);
            const fadeOut = Math.min(0.032, barDurOut * 0.12);

            env.gain.setValueAtTime(0.001, barStart);
            env.gain.linearRampToValueAtTime(1.0, barStart + fadeIn);
            env.gain.setValueAtTime(1.0, Math.max(barStart + fadeIn, barEnd - fadeOut));
            env.gain.linearRampToValueAtTime(0.001, barEnd + 0.015);

            src.connect(env);
            env.connect(this.vocalBus!);

            src.onended = () => {
              endedCount += 1;
              if (endedCount >= schedule.items.length) {
                finishAll();
              }
            };

            if (isLastBar) {
              // OMIT duration on the final bar so Web Audio NEVER clips the last rhyme!
              src.start(barStart, item.offsetSec);
            } else {
              src.start(barStart, item.offsetSec, item.srcDurationSec);
            }
            createdSources.push(src);
          }

          // Generous safety ceiling (cancelled immediately on stopVocals or natural completion)
          this.activeSafetyTimer = window.setTimeout(() => {
            if (myToken === this.playbackToken) {
              finishAll();
            }
          }, Math.round((beatWaitSec + totalDur + 6.5) * 1000));
        });

        this.activeBufferSources = createdSources;
        this.vocalStartCtxTime = baseStartCtxTime;
        this.vocalDurationSec = totalDur;
        this.vocalPlaying = true;
        this.applyBeatDucking();

        return { durationSec: totalDur, finished };
      } catch {
        // Fall through cleanly to HTMLAudioElement playback
      }
    }

    // Fallback: HTMLAudioElement
    return new Promise((resolveStart) => {
      const audio = new Audio(`data:audio/wav;base64,${base64Audio}`);
      audio.muted = this.isMuted;
      this.currentAudioEl = audio;

      let resolveEnd!: () => void;
      const finished = new Promise<void>((res) => {
        resolveEnd = res;
      });

      const done = () => {
        if (myToken === this.playbackToken) {
          this.vocalPlaying = false;
          this.vocalEnergy = 0;
          this.applyBeatDucking();
        }
        resolveEnd();
      };

      audio.onended = done;
      audio.onerror = done;

      const startPlayback = () => {
        if (myToken !== this.playbackToken || this.currentAudioEl !== audio) {
          resolveStart({ durationSec: 0, finished: Promise.resolve() });
          return;
        }
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 12.0;
        const rate = computeBeatLockedPlaybackRate(dur, targetBpm);
        audio.playbackRate = rate;
        const effectiveDur = dur / rate;
        this.vocalDurationSec = effectiveDur;
        this.vocalPlaying = true;
        this.applyBeatDucking();
        const waitMs = Math.round(this.getTimeToNextBeatSec() * 1000);
        this.activeHtmlAudioTimer = window.setTimeout(() => {
          if (myToken === this.playbackToken && this.currentAudioEl === audio) {
            audio.play().catch(done);
          }
        }, waitMs);
        resolveStart({ durationSec: effectiveDur, finished });
      };

      audio.onloadedmetadata = startPlayback;
      this.activeSafetyTimer = window.setTimeout(() => {
        if (myToken === this.playbackToken && !this.vocalPlaying && this.currentAudioEl === audio) {
          startPlayback();
        }
      }, 450);
    });
  }

  private async ensureBrowserVoicesLoaded(): Promise<SpeechSynthesisVoice[]> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const current = window.speechSynthesis.getVoices();
    if (current.length > 0) {
      this.cachedSpeechVoices = current;
      return current;
    }
    if (this.cachedSpeechVoices.length > 0) return this.cachedSpeechVoices;

    return new Promise<SpeechSynthesisVoice[]>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        const list = window.speechSynthesis.getVoices();
        this.cachedSpeechVoices = list;
        window.speechSynthesis.onvoiceschanged = null;
        resolve(list);
      };
      window.speechSynthesis.onvoiceschanged = finish;
      window.setTimeout(finish, 380);
    });
  }

  public playBrowserSpeechFallback(
    text: string,
    voiceProfile: VoiceProfileId,
    options?: {
      bars?: string[];
      bpm?: number;
      mcSide?: 'player' | 'rival';
      gender?: string;
    }
  ): VocalPlaybackHandle {
    this.stopVocals();
    const token = this.playbackToken;
    const targetBpm = options?.bpm ?? this.currentBpm;
    const rawBars =
      options?.bars && options.bars.length > 0
        ? options.bars.map((b) => b.trim()).filter(Boolean)
        : text
            .split(/\n+|(?<=[.!?])\s+/)
            .map((b) => b.trim())
            .filter(Boolean);
    const barsToSpeak = rawBars.length > 0 ? rawBars : [text];
    const wordCount = barsToSpeak.join(' ').trim().split(/\s+/).filter(Boolean).length;
    const bpmScale = Math.max(0.92, Math.min(1.24, targetBpm / 96));
    const estDuration = Math.max(7.2, Math.min(18, wordCount / (2.3 * bpmScale) + 1.5));

    if (this.isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return {
        durationSec: estDuration,
        finished: new Promise((resolve) => window.setTimeout(resolve, estDuration * 1000)),
      };
    }

    const def = VOICE_PROFILES.find((v) => v.id === voiceProfile) ?? VOICE_PROFILES[0];
    this.speechFallbackActive = true;
    this.speechFallbackStartMs = performance.now();
    this.vocalDurationSec = estDuration;
    this.applyBeatDucking();

    const finished = (async () => {
      const voices = await this.ensureBrowserVoicesLoaded();
      if (token !== this.playbackToken) return;

      const ptBrVoices = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith('pt-br'));
      const ptAnyVoices =
        ptBrVoices.length > 0
          ? ptBrVoices
          : voices.filter((v) => v.lang.toLowerCase().startsWith('pt'));

      const isRival = options?.mcSide === 'rival';
      const isFem = options?.gender === 'feminino';
      let chosenVoice: SpeechSynthesisVoice | undefined;
      if (ptAnyVoices.length > 0) {
        const femMatch = ptAnyVoices.find((v) =>
          /maria|francisca|luciana|thalita|vitoria|female|google português/i.test(v.name)
        );
        const maleMatch = ptAnyVoices.find((v) =>
          /daniel|antonio|felipe|ricardo|male/i.test(v.name)
        );
        if (isFem && femMatch) {
          chosenVoice = femMatch;
        } else if (!isFem && maleMatch) {
          chosenVoice = maleMatch;
        } else {
          chosenVoice = ptAnyVoices[isRival && ptAnyVoices.length > 1 ? 1 : 0];
        }
      }

      const sidePitchOffset = isRival ? -0.15 : 0.08;
      const genderPitchOffset = isFem ? 0.16 : options?.gender === 'androgeno' ? 0.06 : -0.04;
      const basePitch = Math.max(0.65, Math.min(1.48, def.speechPitch + sidePitchOffset + genderPitchOffset));
      const baseRate = Math.max(0.96, Math.min(1.32, def.speechRate * (0.94 + (targetBpm - 86) * 0.0028)));

      const initialBeatWaitMs = Math.round(this.getTimeToNextBeatSec() * 1000);
      if (initialBeatWaitMs > 20) {
        await new Promise((r) => window.setTimeout(r, initialBeatWaitMs));
      }
      if (token !== this.playbackToken) return;
      this.speechFallbackStartMs = performance.now();

      for (let i = 0; i < barsToSpeak.length; i += 1) {
        if (token !== this.playbackToken) return;
        const bar = barsToSpeak[i];
        const isClimaxBar = i >= barsToSpeak.length - 1;
        const isBuildBar = i === barsToSpeak.length - 2;

        const barPitch = Math.min(
          1.55,
          basePitch + (isClimaxBar ? 0.14 : isBuildBar ? 0.07 : i === 1 ? 0.03 : 0)
        );
        const barRate = Math.min(
          1.38,
          baseRate + (isClimaxBar ? 0.05 : isBuildBar ? 0.025 : 0)
        );

        await new Promise<void>((resolveBar) => {
          const utter = new SpeechSynthesisUtterance(bar);
          utter.lang = 'pt-BR';
          utter.pitch = barPitch;
          utter.rate = barRate;
          utter.volume = 1.0;
          if (chosenVoice) utter.voice = chosenVoice;

          let settled = false;
          const doneBar = () => {
            if (settled) return;
            settled = true;
            resolveBar();
          };
          utter.onend = doneBar;
          utter.onerror = doneBar;
          window.speechSynthesis.speak(utter);

          // Generous bar ceiling so browser speech NEVER cuts off a rhyme prematurely
          const maxBarMs = Math.max(4000, Math.min(9500, (bar.split(/\s+/).length / 1.45) * 1000 + 2800));
          window.setTimeout(doneBar, maxBarMs);
        });

        if (token !== this.playbackToken) return;

        if (i < barsToSpeak.length - 1 && this.isPlayingBeat) {
          const snapMs = Math.min(260, Math.round(this.getTimeToNextBeatSec() * 1000));
          if (snapMs > 25) {
            await new Promise((r) => window.setTimeout(r, snapMs));
          }
        }
      }

      if (token === this.playbackToken) {
        this.speechFallbackActive = false;
        this.applyBeatDucking();
      }
    })();

    return { durationSec: estDuration, finished };
  }

  // ============================================================================
  // SAMPLE-ACCURATE 8-BAR (128-STEP) VIRAL RAP INSTRUMENTAL & SOLO SCHEDULER
  // ============================================================================
  private scheduleStep(step128: number, time: number, style: BeatStyleId, bpm: number): void {
    const bus = this.getStudioBus();
    if (!bus) return;
    const arr = VIRAL_BEAT_ARRANGEMENTS[style] ?? VIRAL_BEAT_ARRANGEMENTS.boom_bap;
    const barIdx = Math.floor(step128 / 16) % arr.bars.length;
    const bar = arr.bars[barIdx];
    const s = step128 % 16;
    const beatSec = 60 / bpm;

    // 1. PUNCHY LAYERED STUDIO DRUMS + SUBTLE SIDECHAIN PUMP ON KICK
    const isKick =
      (style === 'boom_bap' && (s === 0 || s === 7 || s === 10 || (barIdx % 2 === 1 && s === 14))) ||
      (style === 'trap_pesado' && (s === 0 || s === 6 || s === 10 || (barIdx === 3 && s === 14))) ||
      (style === 'drill_uk_br' && (s === 0 || s === 3 || s === 11 || (barIdx % 2 === 1 && s === 14))) ||
      (style === 'funk_mandelao' && (s === 0 || s === 3 || s === 6 || s === 10 || s === 12)) ||
      (style === 'gfunk_west' && (s === 0 || s === 8 || s === 10 || (barIdx % 2 === 1 && s === 14))) ||
      (style === 'lofi_cypher' && (s === 0 || s === 9 || (barIdx === 3 && s === 14))) ||
      (style === 'grime_140' && (s === 0 || s === 6 || s === 12 || (barIdx === 7 && s === 14))) ||
      (style === 'beatbox_acapella' && (s === 0 || s === 6 || s === 8 || s === 14));

    const isSnare =
      (style === 'funk_mandelao' && (s === 4 || s === 10)) ||
      (style === 'drill_uk_br' && (s === 8 || s === 14)) ||
      (style !== 'funk_mandelao' && style !== 'drill_uk_br' && (s === 4 || s === 12));

    const isGhostSnare =
      (style === 'boom_bap' || style === 'lofi_cypher') && (s === 15 || (barIdx % 2 === 1 && s === 11));

    const isTrapRoll =
      (style === 'trap_pesado' || style === 'drill_uk_br') &&
      (s === 13 || s === 14 || s === 15 || (barIdx % 2 === 1 && s === 7));
    const isHat = isTrapRoll || s % 2 === 0;
    const isOpenHat = s === 2 || s === 10;

    if (this.mix.drums) {
      if (isKick) {
        const kickVel = s === 0 ? 1.0 : 0.84;
        this.rack.playStudioKick(bus, time, midiToFreq(bar.bassMidi), kickVel, style);
        this.triggerSidechainPump(time, style === 'lofi_cypher' ? 0.8 : 0.72);
        this.beatPulse = 1.0;
        this.lastBeatTime = performance.now();
      }
      if (isSnare) {
        this.rack.playStudioSnare(bus, time, 0.96, style);
        this.beatPulse = Math.max(this.beatPulse, 0.78);
        this.lastBeatTime = performance.now();
      } else if (isGhostSnare) {
        this.rack.playStudioSnare(bus, time, 0.34, style);
      }
      if (isHat) {
        const vel = isOpenHat ? 0.62 : s % 4 === 0 ? 0.52 : isTrapRoll ? 0.38 : 0.32;
        const pan = isTrapRoll ? (s % 2 === 0 ? -0.25 : 0.25) : 0.14;
        this.rack.playStudioHiHat(bus, time, vel, isOpenHat && !isTrapRoll, pan);
      }
    } else if (isKick) {
      this.beatPulse = 0.65;
      this.lastBeatTime = performance.now();
    }

    // 2. DEEP WARM GLIDING 808 / SUB BASSLINE
    if (this.mix.bass) {
      if (s === 0) {
        this.rack.playStudio808(bus, time, bar.bassMidi, beatSec * 2.1, undefined, 0.88);
      } else if (
        (style === 'trap_pesado' || style === 'drill_uk_br') &&
        s === 10
      ) {
        this.rack.playStudio808(
          bus,
          time,
          bar.bassMidi,
          beatSec * 1.45,
          bar.bassSlideMidi ?? bar.bassMidi + 7,
          0.82
        );
      } else if (style === 'funk_mandelao' && (s === 6 || s === 12)) {
        this.rack.playStudio808(bus, time, bar.bassMidi + (s === 12 ? 3 : 0), beatSec * 0.9, undefined, 0.84);
      } else if (style !== 'trap_pesado' && style !== 'drill_uk_br' && s === 8) {
        this.rack.playStudio808(bus, time, bar.bassMidi + (barIdx % 2 === 1 ? 5 : 0), beatSec * 1.4, undefined, 0.72);
      }
    }

    // 3. WARM CHORD FOUNDATION (Grand Piano / Velvet Rhodes / Acoustic Guitar)
    if (this.mix.keys) {
      if (arr.chordInstrument === 'piano' && (s === 0 || (style === 'boom_bap' && (s === 6 || s === 12)))) {
        const dur = s === 0 ? beatSec * 2.4 : beatSec * 0.9;
        this.rack.playGrandPianoChord(bus, time, bar.chordMidis, dur, s === 0 ? 0.54 : 0.42);
      } else if (arr.chordInstrument === 'rhodes' && (s === 0 || s === 10)) {
        this.rack.playRhodesChord(bus, time, bar.chordMidis, s === 0 ? beatSec * 2.6 : beatSec * 1.4, 0.56);
      } else if (arr.chordInstrument === 'guitar' && s === 0) {
        // Gentle fingerpicked chord strum on downbeat
        bar.chordMidis.forEach((m, idx) => {
          this.rack.playGuitarNote(bus, time + idx * 0.028, m, beatSec * 2.2, 0.52, -0.25 + idx * 0.16);
        });
      }
    }

    // 4. LUSH ORCHESTRAL STRINGS PAD (Emotional Backing Swell)
    if (this.mix.strings && style !== 'beatbox_acapella' && s === 0) {
      this.rack.playOrchestralStrings(
        bus,
        time,
        bar.stringPadMidis,
        beatSec * 3.85,
        barIdx >= 4 ? 0.52 : 0.36
      );
    }

    // 5. WARM CINEMATIC BRASS ACCENTS (Metais)
    if (this.mix.brass && bar.brassSteps?.includes(s)) {
      const brassMidis = [bar.bassMidi + 12, ...bar.chordMidis.slice(0, 2)];
      this.rack.playWarmBrass(bus, time, brassMidis, beatSec * 0.95, style === 'funk_mandelao' ? 0.66 : 0.52);
    }

    // 6. VIRAL EMOTIONAL RAP INSTRUMENTAL SOLO (Bars 1-4 Hook, Bars 5-8 Soaring Emotional Solo!)
    const soloNote = bar.soloNotes[s];
    if (soloNote) {
      const durSec = Math.max(0.22, soloNote.durBeats * beatSec);
      const vel = (soloNote.vel ?? 0.78) * (barIdx >= 4 ? 1.04 : 0.92);

      if (arr.leadInstrument === 'guitar' && this.mix.keys) {
        this.rack.playGuitarNote(bus, time, soloNote.midi, durSec * 1.15, vel, 0.22);
      } else if (arr.leadInstrument === 'piano' && this.mix.keys) {
        this.rack.playGrandPianoNote(bus, time, soloNote.midi, durSec * 1.25, vel, 0.18);
      } else if (arr.leadInstrument === 'violin' && this.mix.strings) {
        this.rack.playSoloStringNote(bus, time, soloNote.midi, durSec * 1.1, vel, 0.18);
      } else if (arr.leadInstrument === 'gfunk' && this.mix.keys) {
        this.rack.playGFunkWhistle(
          bus,
          time,
          soloNote.glideFrom ?? soloNote.midi - 2,
          soloNote.midi,
          durSec,
          vel
        );
      } else if (arr.leadInstrument === 'brass_flute' && (this.mix.brass || this.mix.keys)) {
        this.rack.playSoloStringNote(bus, time, soloNote.midi, durSec * 0.9, vel * 0.85, -0.15);
      } else if (arr.leadInstrument === 'beatbox' && this.mix.beatboxVocals) {
        this.playVocalChop(bus.ctx, time, midiToFreq(soloNote.midi), durSec * 0.65);
      }
    }

    // 7. Subtle Incredibox Vocal Hype Chop on Bar 2 / Bar 4 backbeats
    if (this.mix.beatboxVocals && (barIdx % 2 === 1) && (s === 4 || s === 12)) {
      this.playVocalChop(bus.ctx, time, midiToFreq(bar.chordMidis[0] + 12), 0.13);
    }
  }

  private triggerSidechainPump(time: number, depth = 0.74): void {
    if (!this.sidechainGain) return;
    const g = this.sidechainGain.gain;
    g.cancelScheduledValues(time);
    g.setValueAtTime(1.0, time);
    g.linearRampToValueAtTime(depth, time + 0.014);
    g.exponentialRampToValueAtTime(1.0, time + 0.22);
  }

  private playVocalChop(ctx: AudioContext, time: number, freq: number, duration: number): void {
    if (!this.melodicDryBus) return;
    const osc = ctx.createOscillator();
    const formantA = ctx.createBiquadFilter();
    const formantB = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq * 0.97, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.04, time + duration * 0.55);

    formantA.type = 'bandpass';
    formantA.frequency.value = 720;
    formantA.Q.value = 4.2;

    formantB.type = 'bandpass';
    formantB.frequency.value = 1820;
    formantB.Q.value = 4.8;

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.075, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

    osc.connect(formantA);
    osc.connect(formantB);
    formantA.connect(gain);
    formantB.connect(gain);
    gain.connect(this.melodicDryBus);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }

  public playFnfNoteSynth(lane: 0 | 1 | 2 | 3, quality: 'perfect' | 'good' | 'miss'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterComp || this.isMuted) return;
    const now = ctx.currentTime;

    if (quality === 'miss') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.14);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(this.masterComp);
      osc.start(now);
      osc.stop(now + 0.16);
      return;
    }

    const laneFreqs = [261.63, 311.13, 349.23, 392.0];
    const formantFreqs = [680, 920, 1480, 1920];
    const freq = laneFreqs[lane];

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq * 0.98, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.03);

    filter.type = 'bandpass';
    filter.frequency.value = formantFreqs[lane];
    filter.Q.value = 3.2;

    const peak = quality === 'perfect' ? 0.17 : 0.12;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterComp);
    osc.start(now);
    osc.stop(now + 0.21);
  }
}

export const audioEngine = new CyphaAudioEngine();
