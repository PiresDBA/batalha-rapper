/**
 * Pure audio DSP & beat-grid synchronization utilities to lock rapper vocals strictly
 * onto the live musical beat grid:
 * 1. Scans leading/trailing silence so the MC's first syllable lands dead-on Beat 1.
 * 2. Segments a vocal WAV buffer into individual rap bars along natural breath valleys.
 * 3. Plans a beat-locked bar schedule so EVERY bar drops on a strong downbeat (Beat 1 / Beat 3)
 *    with natural playbackRate bounds [0.93, 1.16].
 * 4. Computes BPM-synced slapback echo delay and guaranteed-distinct battle voices.
 */

export interface VocalSegment {
  startSec: number;
  endSec: number;
}

export interface ScheduledVocalBar {
  offsetSec: number;
  srcDurationSec: number;
  startOffsetFromDownbeatSec: number;
  playbackRate: number;
  effectiveDurSec: number;
}

export function findLeadingSilenceSec(
  channelData: Float32Array,
  sampleRate: number,
  threshold = 0.014,
  maxTrimSec = 0.65
): number {
  if (!channelData.length || sampleRate <= 0) return 0;
  const maxSamples = Math.min(channelData.length, Math.floor(maxTrimSec * sampleRate));
  for (let i = 0; i < maxSamples; i += 1) {
    if (Math.abs(channelData[i]) >= threshold) {
      // Back off 12ms so we never clip a soft plosive consonant ('p', 't', 'b')
      const safeSample = Math.max(0, i - Math.floor(sampleRate * 0.012));
      return safeSample / sampleRate;
    }
  }
  return 0;
}

export function findTrailingActiveEndSec(
  channelData: Float32Array,
  sampleRate: number,
  threshold = 0.012
): number {
  if (!channelData.length || sampleRate <= 0) return 0;
  for (let i = channelData.length - 1; i >= 0; i -= 1) {
    if (Math.abs(channelData[i]) >= threshold) {
      const safeEnd = Math.min(channelData.length, i + Math.floor(sampleRate * 0.04));
      return safeEnd / sampleRate;
    }
  }
  return channelData.length / sampleRate;
}

/**
 * Segments a mono vocal buffer into up to `expectedBars` (default 4) phrase chunks
 * by detecting natural breath/silence valleys between rap bars.
 */
export function segmentVocalIntoBars(
  channelData: Float32Array,
  sampleRate: number,
  expectedBars = 4
): VocalSegment[] {
  if (!channelData.length || sampleRate <= 0) return [];
  const totalSec = channelData.length / sampleRate;
  const startSec = findLeadingSilenceSec(channelData, sampleRate, 0.014, Math.min(1.5, totalSec * 0.35));
  const endSec = Math.max(startSec + 0.4, findTrailingActiveEndSec(channelData, sampleRate, 0.012));
  const activeDur = endSec - startSec;

  if (expectedBars <= 1 || activeDur < 2.2) {
    return [{ startSec, endSec }];
  }

  // Compute 20ms frame RMS envelope across the active region
  const frameSec = 0.02;
  const frameSamples = Math.max(1, Math.floor(sampleRate * frameSec));
  const startIdx = Math.floor(startSec * sampleRate);
  const endIdx = Math.min(channelData.length, Math.floor(endSec * sampleRate));
  const frameCount = Math.floor((endIdx - startIdx) / frameSamples);
  if (frameCount < 20) return [{ startSec, endSec }];

  const rmsList: number[] = new Array(frameCount);
  const activeRms: number[] = [];
  for (let f = 0; f < frameCount; f += 1) {
    let sumSq = 0;
    const base = startIdx + f * frameSamples;
    for (let k = 0; k < frameSamples; k += 1) {
      const v = channelData[base + k];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / frameSamples);
    rmsList[f] = rms;
    if (rms > 0.01) activeRms.push(rms);
  }

  activeRms.sort((a, b) => a - b);
  const medianRms = activeRms.length > 0 ? activeRms[Math.floor(activeRms.length * 0.5)] : 0.06;
  const valleyThreshold = Math.max(0.009, Math.min(0.036, medianRms * 0.2));

  // Collect all contiguous low-energy breath valleys >= 160ms (8 frames) so we NEVER slice mid-word!
  const valleys: Array<{ centerSec: number; startSec: number; endSec: number; durSec: number }> = [];
  let runStart = -1;
  for (let f = 0; f < frameCount; f += 1) {
    if (rmsList[f] < valleyThreshold) {
      if (runStart === -1) runStart = f;
    } else if (runStart !== -1) {
      const len = f - runStart;
      if (len >= 8) {
        const vStart = startSec + runStart * frameSec;
        const vEnd = startSec + f * frameSec;
        valleys.push({
          startSec: vStart,
          endSec: vEnd,
          centerSec: (vStart + vEnd) * 0.5,
          durSec: vEnd - vStart,
        });
      }
      runStart = -1;
    }
  }

  if (valleys.length === 0) {
    return [{ startSec, endSec: totalSec }];
  }

  // Pick up to (expectedBars - 1) split valleys closest to ideal equal-bar divisions
  const targetSplits = expectedBars - 1;
  const chosenValleys: Array<{ startSec: number; endSec: number; centerSec: number }> = [];
  const used = new Set<number>();

  for (let s = 1; s <= targetSplits; s += 1) {
    const idealTime = startSec + (activeDur * s) / expectedBars;
    let bestIdx = -1;
    let bestScore = -Infinity;

    for (let vIdx = 0; vIdx < valleys.length; vIdx += 1) {
      if (used.has(vIdx)) continue;
      const v = valleys[vIdx];
      const maxDrift = (activeDur / expectedBars) * 0.52;
      const dist = Math.abs(v.centerSec - idealTime);
      if (dist > maxDrift) continue;
      const score = v.durSec * 2.4 - dist * 1.1;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = vIdx;
      }
    }

    if (bestIdx !== -1) {
      used.add(bestIdx);
      chosenValleys.push(valleys[bestIdx]);
    }
  }

  if (chosenValleys.length === 0) {
    return [{ startSec, endSec: totalSec }];
  }

  chosenValleys.sort((a, b) => a.centerSec - b.centerSec);

  const segments: VocalSegment[] = [];
  let cursorStart = startSec;
  for (const v of chosenValleys) {
    // Generous tail padding up to valley midpoint so trailing rhyme consonants NEVER get clipped
    const segEnd = Math.min(endSec, Math.max(cursorStart + 0.45, Math.min(v.centerSec, v.startSec + 0.085)));
    if (segEnd - cursorStart >= 0.5) {
      segments.push({ startSec: cursorStart, endSec: segEnd });
      cursorStart = Math.max(segEnd, v.endSec - 0.025);
    }
  }
  // ALWAYS let the final bar run cleanly through the full trailing tail of the WAV!
  const finalEnd = Math.min(totalSec, Math.max(endSec, totalSec - 0.01));
  if (finalEnd - cursorStart >= 0.35) {
    segments.push({ startSec: cursorStart, endSec: finalEnd });
  } else if (segments.length > 0) {
    segments[segments.length - 1].endSec = finalEnd;
  }

  return segments.length > 0 ? segments : [{ startSec, endSec: finalEnd }];
}

/**
 * Schedules each segmented vocal bar onto a strict musical 4/4 downbeat grid at `bpm`
 * so EVERY single rap bar lands squarely on a kick/snare downbeat without robotic pitch warp.
 */
export function planBeatLockedBarSchedule(
  segments: VocalSegment[],
  bpm: number
): { items: ScheduledVocalBar[]; totalDurationSec: number } {
  if (segments.length === 0) return { items: [], totalDurationSec: 0 };
  const safeBpm = Math.max(70, Math.min(170, bpm));
  const beatSec = 60 / safeBpm;

  const items: ScheduledVocalBar[] = [];
  let cursorBeats = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const srcDur = Math.max(0.35, seg.endSec - seg.startSec);
    const rawBeats = srcDur / beatSec;

    // Snap each rap bar cleanly to a musical 2, 4, 6, or 8 beat slot
    let slotBeats: number;
    if (rawBeats <= 2.25) slotBeats = 2;
    else if (rawBeats <= 4.55) slotBeats = 4;
    else if (rawBeats <= 6.8) slotBeats = 6;
    else slotBeats = Math.ceil(rawBeats / 2) * 2;

    const targetDur = slotBeats * beatSec;
    // Never slow down an energetic rap bar when it already fits cleanly inside the pocket;
    // only gently tighten slightly long bars up to 1.15x so every bar snaps onto the downbeat.
    const idealRate = srcDur > targetDur * 0.96 ? srcDur / (targetDur * 0.96) : 1.0;
    const playbackRate = Number(Math.max(0.98, Math.min(1.15, idealRate)).toFixed(3));
    const effectiveDurSec = srcDur / playbackRate;

    const startOffsetFromDownbeatSec = cursorBeats * beatSec;
    items.push({
      offsetSec: seg.startSec,
      srcDurationSec: srcDur,
      startOffsetFromDownbeatSec,
      playbackRate,
      effectiveDurSec,
    });

    // Advance next bar cleanly onto the next even strong downbeat (Beat 1 or Beat 3)
    const usedBeats = effectiveDurSec / beatSec;
    const nextGridStep = Math.max(slotBeats, Math.ceil((usedBeats + 0.08) / 2) * 2);
    cursorBeats += nextGridStep;
  }

  const last = items[items.length - 1];
  const totalDurationSec = last ? last.startOffsetFromDownbeatSec + last.effectiveDurSec : 0;
  return { items, totalDurationSec };
}

/**
 * Computes how long to wait (in seconds) until the next strong quarter-note beat
 * so the MC always enters right on the kick/snare downbeat.
 */
export function computeDelayToNextBeatSec(
  currentStep64: number,
  bpm: number,
  elapsedSinceLastStepSec: number
): number {
  const safeBpm = Math.max(70, Math.min(170, bpm));
  const sixteenthSec = 60 / safeBpm / 4;
  // Quarter notes fall on step % 4 === 0 (0, 4, 8, 12...)
  const mod4 = ((currentStep64 % 4) + 4) % 4;
  const stepsRemaining = mod4 === 0 ? 0 : 4 - mod4;
  const rawDelay = stepsRemaining * sixteenthSec - Math.max(0, elapsedSinceLastStepSec);
  if (rawDelay <= 0.025) return 0;
  return Math.min(sixteenthSec * 4, rawDelay);
}

/**
 * Computes a natural playbackRate (clamped strictly to [0.95, 1.16]) that gently nudges
 * the trimmed vocal duration toward the nearest musical 2-bar / 4-bar / 6-bar phrase at `bpm`.
 */
export function computeBeatLockedPlaybackRate(
  trimmedDurationSec: number,
  bpm: number
): number {
  if (!Number.isFinite(trimmedDurationSec) || trimmedDurationSec <= 1.2) return 1.0;
  const safeBpm = Math.max(70, Math.min(170, bpm));
  const beatSec = 60 / safeBpm;
  const barSec = beatSec * 4;

  const barsEst = trimmedDurationSec / barSec;
  const targetBars = Math.max(2, Math.min(10, Math.round(barsEst / 2) * 2));
  const targetSec = targetBars * barSec;

  const idealRate = trimmedDurationSec / targetSec;
  const bpmBias = safeBpm >= 128 ? 1.04 : safeBpm <= 88 ? 0.98 : 1.0;
  const blended = idealRate * 0.65 + bpmBias * 0.35;
  return Number(Math.max(0.95, Math.min(1.16, blended)).toFixed(3));
}

/**
 * Computes BPM-synced slapback echo delay time (seconds) for the stage vocal chain.
 */
export function computeSyncedEchoDelaySec(bpm: number): number {
  const safeBpm = Math.max(70, Math.min(170, bpm));
  return Number(Math.max(0.08, Math.min(0.24, (60 / safeBpm) * 0.375)).toFixed(3));
}

export type GeminiBattleVoiceName = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

/**
 * Vocal register grouping so Player and Rival NEVER share the same or overly similar register
 * (e.g. Charon & Fenrir are both deep bass-baritone males — we enforce unmistakable vocal contrast!).
 */
const VOICE_REGISTER: Record<GeminiBattleVoiceName, 'deep_male' | 'bright_male' | 'female'> = {
  Charon: 'deep_male',
  Fenrir: 'deep_male',
  Puck: 'bright_male',
  Kore: 'female',
  Zephyr: 'female',
};

/**
 * Resolves two guaranteed-distinct, maximally contrasted Gemini prebuilt voices for Player vs Rival
 * so the audience IMMEDIATELY hears two completely different voices across all 5 rounds.
 */
export function resolveDistinctBattleVoice(
  preferredVoice: GeminiBattleVoiceName,
  gender: string | undefined,
  avoidVoice?: string
): GeminiBattleVoiceName {
  let chosen: GeminiBattleVoiceName = preferredVoice;
  if (gender === 'feminino' && VOICE_REGISTER[chosen] !== 'female') {
    chosen = 'Kore';
  } else if (gender === 'androgeno' && VOICE_REGISTER[chosen] === 'deep_male') {
    chosen = 'Zephyr';
  }

  const avoidKey =
    avoidVoice && avoidVoice in VOICE_REGISTER
      ? (avoidVoice as GeminiBattleVoiceName)
      : undefined;
  const avoidRegister = avoidKey ? VOICE_REGISTER[avoidKey] : undefined;

  // Reject BOTH exact voice match AND same vocal register (e.g. Charon vs Fenrir)
  if (avoidKey && (chosen === avoidKey || VOICE_REGISTER[chosen] === avoidRegister)) {
    const contrastPool: GeminiBattleVoiceName[] =
      gender === 'feminino'
        ? ['Kore', 'Zephyr', 'Puck', 'Fenrir', 'Charon']
        : gender === 'androgeno' || gender === 'nao_binario'
        ? ['Zephyr', 'Puck', 'Kore', 'Charon', 'Fenrir']
        : avoidRegister === 'deep_male'
        ? ['Puck', 'Kore', 'Zephyr', 'Fenrir', 'Charon']
        : avoidRegister === 'bright_male'
        ? ['Charon', 'Fenrir', 'Kore', 'Zephyr', 'Puck']
        : ['Charon', 'Puck', 'Fenrir', 'Zephyr', 'Kore'];

    const distinctRegisterPick = contrastPool.find(
      (v) => v !== avoidKey && VOICE_REGISTER[v] !== avoidRegister
    );
    const fallbackPick = contrastPool.find((v) => v !== avoidKey);
    chosen = distinctRegisterPick ?? fallbackPick ?? chosen;
  }

  return chosen;
}
