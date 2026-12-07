import type { BattleMode, BattleTurn, ReactionType } from '../types/game';

export type VisemeCode = 'REST' | 'AA' | 'EE' | 'OO' | 'MBP' | 'FV' | 'PERC';

export interface VisemeKeyframe {
  time: number; // seconds from start of turn
  duration: number;
  viseme: VisemeCode;
  jawOpen: number; // 0..1
  mouthWidth: number; // 0.5..1.4
  lipRound: number; // 0..1
  barIndex: number;
  wordIndex: number;
  isPunchlinePeak: boolean;
}

export interface LipSyncSample {
  viseme: VisemeCode;
  jawOpen: number;
  mouthWidth: number;
  lipRound: number;
  activeBarIndex: number;
  activeWordIndex: number;
  isPunchlinePeak: boolean;
}

export interface RhymeQualityMetrics {
  rhymeDensity: number; // 0..10
  multisyllabicScore: number; // 0..10
  punchlineImpact: number; // 0..10
  overallQuality: number; // 0..10
}

export type JudgeReactionState =
  | 'neutral'
  | 'skeptical'
  | 'nod'
  | 'impressed'
  | 'mind_blown'
  | 'standing_ovation';

export interface Judge3DPose {
  judgeIndex: number;
  state: JudgeReactionState;
  headPitch: number;
  headYaw: number;
  torsoLean: number;
  leftArmRaise: number;
  rightArmRaise: number;
  standingOffset: number;
  reactionLabel: string;
}

export interface Performer3DPose {
  rootY: number;
  torsoPitch: number;
  torsoYaw: number;
  headPitch: number;
  headYaw: number;
  micArmPitch: number;
  micArmYaw: number;
  freeArmPitch: number;
  freeArmYaw: number;
  kneeBend: number;
  hitRecoil: number;
}

export type StageCameraPreset =
  | 'auto_director'
  | 'wide_stage'
  | 'player_closeup'
  | 'rival_closeup'
  | 'judges_panel';

export interface CameraTargetRig {
  position: [number, number, number];
  lookAt: [number, number, number];
  fov: number;
}

function charToViseme(ch: string, isBeatboxToken: boolean): {
  viseme: VisemeCode;
  jawOpen: number;
  mouthWidth: number;
  lipRound: number;
} {
  if (isBeatboxToken) {
    if ('bkpt'.includes(ch)) {
      return { viseme: 'PERC', jawOpen: 0.72, mouthWidth: 0.85, lipRound: 0.65 };
    }
    if ('sxfhvz'.includes(ch)) {
      return { viseme: 'FV', jawOpen: 0.35, mouthWidth: 1.25, lipRound: 0.15 };
    }
    return { viseme: 'OO', jawOpen: 0.58, mouthWidth: 0.72, lipRound: 0.85 };
  }

  if ('aáàâã'.includes(ch)) {
    return { viseme: 'AA', jawOpen: 0.85, mouthWidth: 1.05, lipRound: 0.15 };
  }
  if ('eéêiíy'.includes(ch)) {
    return { viseme: 'EE', jawOpen: 0.48, mouthWidth: 1.32, lipRound: 0.05 };
  }
  if ('oóôõuú'.includes(ch)) {
    return { viseme: 'OO', jawOpen: 0.62, mouthWidth: 0.68, lipRound: 0.9 };
  }
  if ('mbp'.includes(ch)) {
    return { viseme: 'MBP', jawOpen: 0.08, mouthWidth: 0.92, lipRound: 0.35 };
  }
  if ('fvszcx'.includes(ch)) {
    return { viseme: 'FV', jawOpen: 0.28, mouthWidth: 1.16, lipRound: 0.1 };
  }
  return { viseme: 'REST', jawOpen: 0.2, mouthWidth: 1.0, lipRound: 0.1 };
}

/**
 * Generates a phoneme/viseme timeline synchronized with the 4 bars of a battle turn
 * and the current beat BPM so 3D jaw and mouth shapes stay locked to the lyrics.
 */
export function buildTurnVisemeTimeline(
  bars: string[],
  mode: BattleMode,
  totalDurationSec: number
): VisemeKeyframe[] {
  const safeBars = bars.length > 0 ? bars : ['...'];
  const duration = Math.max(2, totalDurationSec);
  const barDuration = duration / safeBars.length;
  const keyframes: VisemeKeyframe[] = [];

  for (let b = 0; b < safeBars.length; b += 1) {
    const barText = safeBars[b].trim();
    const words = barText.split(/\s+/).filter(Boolean);
    const barStart = b * barDuration;
    const isPunchlineBar = b === safeBars.length - 1;

    if (words.length === 0) {
      keyframes.push({
        time: barStart,
        duration: barDuration,
        viseme: 'REST',
        jawOpen: 0.05,
        mouthWidth: 1.0,
        lipRound: 0.1,
        barIndex: b,
        wordIndex: 0,
        isPunchlinePeak: false,
      });
      continue;
    }

    // Reserve a tiny breath gap at the end of each bar
    const speakWindow = barDuration * 0.9;
    const wordDur = speakWindow / words.length;

    for (let w = 0; w < words.length; w += 1) {
      const word = words[w];
      const lower = word.toLowerCase();
      const isBeatboxWord = mode === 'beatbox' || word.startsWith('[') || /[A-Z]{3,}/.test(word);
      const wordStart = barStart + w * wordDur;

      // Extract syllable-driving characters (vowels + percussive plosives)
      const drivers: string[] = [];
      for (let i = 0; i < lower.length; i += 1) {
        const ch = lower[i];
        if ('aáàâãeéêiíoóôõuúmbpfvszk'.includes(ch)) {
          drivers.push(ch);
        }
      }
      const sampled = drivers.length > 0 ? drivers.slice(0, 4) : ['a'];
      const sliceDur = wordDur / sampled.length;

      for (let s = 0; s < sampled.length; s += 1) {
        const shape = charToViseme(sampled[s], isBeatboxWord);
        keyframes.push({
          time: wordStart + s * sliceDur,
          duration: sliceDur,
          viseme: shape.viseme,
          jawOpen: shape.jawOpen,
          mouthWidth: shape.mouthWidth,
          lipRound: shape.lipRound,
          barIndex: b,
          wordIndex: w,
          isPunchlinePeak: isPunchlineBar && w >= Math.floor(words.length / 2),
        });
      }
    }

    // Micro-breath between bars
    keyframes.push({
      time: barStart + speakWindow,
      duration: barDuration - speakWindow,
      viseme: 'REST',
      jawOpen: 0.06,
      mouthWidth: 1.0,
      lipRound: 0.1,
      barIndex: b,
      wordIndex: Math.max(0, words.length - 1),
      isPunchlinePeak: isPunchlineBar,
    });
  }

  return keyframes;
}

export function sampleLipSyncAtTime(
  timeline: VisemeKeyframe[],
  elapsedSec: number,
  liveAudioEnergy: number
): LipSyncSample {
  if (timeline.length === 0) {
    return {
      viseme: 'REST',
      jawOpen: Math.min(0.85, liveAudioEnergy * 0.7),
      mouthWidth: 1.0,
      lipRound: 0.1,
      activeBarIndex: 0,
      activeWordIndex: 0,
      isPunchlinePeak: false,
    };
  }

  let active = timeline[timeline.length - 1];
  for (let i = 0; i < timeline.length; i += 1) {
    const kf = timeline[i];
    if (elapsedSec >= kf.time && elapsedSec <= kf.time + kf.duration) {
      active = kf;
      break;
    }
    if (elapsedSec < kf.time) {
      active = timeline[Math.max(0, i - 1)];
      break;
    }
  }

  const audioBoost = Math.max(0, Math.min(1, liveAudioEnergy));
  // Blend deterministic phoneme lip shape with real-time audio envelope
  const jawOpen =
    active.viseme === 'REST'
      ? Math.min(0.25, audioBoost * 0.3)
      : Math.min(1, active.jawOpen * 0.65 + audioBoost * 0.45);

  return {
    viseme: active.viseme,
    jawOpen,
    mouthWidth: active.mouthWidth,
    lipRound: active.lipRound,
    activeBarIndex: active.barIndex,
    activeWordIndex: active.wordIndex,
    isPunchlinePeak: active.isPunchlinePeak,
  };
}

function extractEndingSuffix(line: string): string {
  const cleaned = line
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  const last = words[words.length - 1] ?? '';
  return last.slice(-3);
}

/**
 * Evaluates rhyme quality from the generated battle turn text & intensity
 * to drive real-time 3D judge reactions during the performance.
 */
export function evaluateTurnRhymeQuality(
  turn: BattleTurn,
  mode: BattleMode
): RhymeQualityMetrics {
  const bars = turn.bars.filter((b) => b.trim().length > 0);
  if (bars.length === 0) {
    return { rhymeDensity: 5, multisyllabicScore: 5, punchlineImpact: 5, overallQuality: 5 };
  }

  const suffixes = bars.map(extractEndingSuffix).filter((s) => s.length >= 2);
  let rhymePairs = 0;
  for (let i = 0; i < suffixes.length; i += 1) {
    for (let j = i + 1; j < suffixes.length; j += 1) {
      if (suffixes[i].slice(-2) === suffixes[j].slice(-2)) {
        rhymePairs += 1;
      }
    }
  }

  const avgWordLen =
    bars
      .join(' ')
      .split(/\s+/)
      .filter(Boolean)
      .reduce((acc, w) => acc + w.length, 0) /
    Math.max(1, bars.join(' ').split(/\s+/).filter(Boolean).length);

  const beatboxRichness =
    mode === 'beatbox'
      ? Math.min(10, 6.2 + (turn.beatboxNotation?.length ?? 0) * 0.14)
      : 0;

  const rhymeDensity =
    mode === 'beatbox'
      ? Number(beatboxRichness.toFixed(1))
      : Number(Math.min(10, 5.8 + rhymePairs * 1.35).toFixed(1));

  const multisyllabicScore = Number(
    Math.min(10, 5.2 + Math.max(0, avgWordLen - 3.6) * 1.45).toFixed(1)
  );
  const punchlineImpact = Number(Math.max(5.5, Math.min(10, turn.intensity)).toFixed(1));

  const overallQuality = Number(
    Math.min(10, rhymeDensity * 0.35 + multisyllabicScore * 0.25 + punchlineImpact * 0.4).toFixed(1)
  );

  return {
    rhymeDensity,
    multisyllabicScore,
    punchlineImpact,
    overallQuality,
  };
}

/**
 * Computes live 3D poses for the 4 famous-rapper-inspired judges based on rhyme quality,
 * beat pulse, and each judge's distinct critical personality.
 *   0: Mestre Brown (truth & weight -> slow deep nod, standing on >= 9.0)
 *   1: K-Dot Lamar (complex metrics -> analytical head tilt / rhythm nod)
 *   2: Slim Marshall (speedflow/multisyllabics -> intense hands-up / mind blown)
 *   3: Queen Onika (stage presence/punchlines -> hype waves & crowd approval)
 */
export function computeJudges3DPose(
  quality: RhymeQualityMetrics,
  activeSide: 'player' | 'rival',
  beatPulse: number,
  elapsedSec: number,
  isPunchlinePeak: boolean
): Judge3DPose[] {
  const lookYaw = activeSide === 'player' ? -0.22 : 0.22;

  const judgeSpecs = [
    {
      // Mestre Brown: values punchline impact & weight
      score: quality.punchlineImpact * 0.6 + quality.overallQuality * 0.4,
      labels: {
        skeptical: 'Avaliando postura',
        nod: 'Respeitou o peso',
        impressed: 'Mandou a real!',
        mind_blown: 'PESADO DEMAIS!',
        standing_ovation: 'DE PÉ NA BANCADA!',
      },
    },
    {
      // K-Dot Lamar: values rhyme density & multisyllabics
      score: quality.rhymeDensity * 0.55 + quality.multisyllabicScore * 0.45,
      labels: {
        skeptical: 'Métrica simples',
        nod: 'Boa construção',
        impressed: 'Duplo sentido fino',
        mind_blown: 'MÉTRICA ABSURDA!',
        standing_ovation: 'OBRA-PRIMA!',
      },
    },
    {
      // Slim Marshall: values multisyllabics & speed
      score: quality.multisyllabicScore * 0.5 + quality.punchlineImpact * 0.5,
      labels: {
        skeptical: 'Faltou ataque',
        nod: 'Flow encaixado',
        impressed: 'Multissilábica braba',
        mind_blown: 'EXPLODIU O MIC!',
        standing_ovation: 'NOCAUTE TÉCNICO!',
      },
    },
    {
      // Queen Onika: values stage energy & overall charisma
      score: quality.overallQuality * 0.6 + quality.punchlineImpact * 0.4,
      labels: {
        skeptical: 'Cadê a presença?',
        nod: 'Pegou a plateia',
        impressed: 'Dominou o palco!',
        mind_blown: 'RAINHA APROVOU!',
        standing_ovation: 'COROA GARANTIDA!',
      },
    },
  ];

  return judgeSpecs.map((spec, idx) => {
    const effective = spec.score + (isPunchlinePeak ? 0.55 : 0);
    let state: JudgeReactionState = 'neutral';
    let reactionLabel = 'Observando';
    let headPitch = Math.sin(elapsedSec * 2 + idx) * 0.05;
    let torsoLean = 0;
    let leftArmRaise = 0.05;
    let rightArmRaise = 0.05;
    let standingOffset = 0;

    if (effective >= 9.2 && isPunchlinePeak) {
      state = 'standing_ovation';
      reactionLabel = spec.labels.standing_ovation;
      standingOffset = 0.32;
      torsoLean = 0.16;
      leftArmRaise = 1.35 + beatPulse * 0.25;
      rightArmRaise = 1.45 + beatPulse * 0.25;
      headPitch = -0.18 + Math.sin(elapsedSec * 8 + idx) * 0.12;
    } else if (effective >= 8.5) {
      state = 'mind_blown';
      reactionLabel = spec.labels.mind_blown;
      standingOffset = 0.12;
      torsoLean = -0.14;
      leftArmRaise = 0.95 + Math.sin(elapsedSec * 7 + idx) * 0.18;
      rightArmRaise = 1.05 + Math.cos(elapsedSec * 7 + idx) * 0.18;
      headPitch = -0.22 + beatPulse * 0.16;
    } else if (effective >= 7.6) {
      state = 'impressed';
      reactionLabel = spec.labels.impressed;
      torsoLean = 0.12;
      headPitch = 0.16 * beatPulse + 0.06;
      rightArmRaise = 0.65 + beatPulse * 0.2;
      leftArmRaise = 0.2;
    } else if (effective >= 6.8) {
      state = 'nod';
      reactionLabel = spec.labels.nod;
      headPitch = 0.14 * beatPulse;
      rightArmRaise = 0.25;
    } else {
      state = 'skeptical';
      reactionLabel = spec.labels.skeptical;
      torsoLean = -0.08;
      headPitch = -0.04;
    }

    return {
      judgeIndex: idx,
      state,
      headPitch,
      headYaw: lookYaw + (state === 'skeptical' ? Math.sin(elapsedSec * 5) * 0.18 : 0),
      torsoLean,
      leftArmRaise,
      rightArmRaise,
      standingOffset,
      reactionLabel,
    };
  });
}

/**
 * Computes articulated 3D skeletal pose for each MC (active rapper or listening opponent).
 */
export function computePerformer3DPose(params: {
  isActive: boolean;
  animation: ReactionType;
  mode: BattleMode;
  beatPulse: number;
  vocalEnergy: number;
  elapsedSec: number;
  isPunchlinePeak: boolean;
}): Performer3DPose {
  const { isActive, animation, mode, beatPulse, vocalEnergy, elapsedSec, isPunchlinePeak } = params;

  if (isActive) {
    const groove = beatPulse * 0.12;
    const punchBoost = isPunchlinePeak ? 1 : 0;

    if (mode === 'beatbox' || animation === 'beatbox_drop') {
      // Cupping mic closely with both hands, sharp rhythmic chest/head pops
      return {
        rootY: groove * 0.9,
        torsoPitch: 0.22 + beatPulse * 0.12,
        torsoYaw: Math.sin(elapsedSec * 3.5) * 0.14,
        headPitch: 0.14 + vocalEnergy * 0.22,
        headYaw: Math.sin(elapsedSec * 5.2) * 0.1,
        micArmPitch: 1.48 + beatPulse * 0.1,
        micArmYaw: -0.35,
        freeArmPitch: 1.38 + beatPulse * 0.16,
        freeArmYaw: 0.42,
        kneeBend: 0.14 + beatPulse * 0.1,
        hitRecoil: 0,
      };
    }

    if (animation === 'aggressive' || (animation === 'punchline' && punchBoost > 0)) {
      return {
        rootY: groove * 1.15 + punchBoost * 0.08,
        torsoPitch: 0.26 + punchBoost * 0.14,
        torsoYaw: Math.sin(elapsedSec * 4) * 0.16,
        headPitch: 0.1 + beatPulse * 0.2,
        headYaw: Math.sin(elapsedSec * 3) * 0.12,
        micArmPitch: 1.38 + vocalEnergy * 0.15,
        micArmYaw: -0.18,
        freeArmPitch: 1.15 + Math.sin(elapsedSec * 7.5) * 0.45 + punchBoost * 0.35,
        freeArmYaw: 0.35 + Math.cos(elapsedSec * 6) * 0.25,
        kneeBend: 0.16 + beatPulse * 0.12,
        hitRecoil: 0,
      };
    }

    // Standard rhythmic rap flow ('hype' / 'punchline')
    return {
      rootY: groove,
      torsoPitch: 0.12 + beatPulse * 0.08,
      torsoYaw: Math.sin(elapsedSec * 2.2) * 0.15,
      headPitch: 0.08 + beatPulse * 0.18,
      headYaw: Math.sin(elapsedSec * 1.9) * 0.1,
      micArmPitch: 1.32 + vocalEnergy * 0.12,
      micArmYaw: -0.22,
      freeArmPitch: 0.72 + Math.sin(elapsedSec * 5.2) * 0.38,
      freeArmYaw: 0.22 + Math.sin(elapsedSec * 3.1) * 0.2,
      kneeBend: 0.08 + beatPulse * 0.08,
      hitRecoil: 0,
    };
  }

  // Opponent dynamic listening / reaction animations
  if (animation === 'shocked' && isPunchlinePeak) {
    return {
      rootY: 0,
      torsoPitch: -0.24,
      torsoYaw: -0.14,
      headPitch: -0.22,
      headYaw: 0.18,
      micArmPitch: 0.45,
      micArmYaw: 0.1,
      freeArmPitch: 0.95,
      freeArmYaw: -0.35,
      kneeBend: 0.12,
      hitRecoil: 0.28,
    };
  }

  if (animation === 'scoff') {
    return {
      rootY: beatPulse * 0.03,
      torsoPitch: -0.06,
      torsoYaw: 0.12,
      headPitch: -0.05,
      headYaw: Math.sin(elapsedSec * 6.5) * 0.26,
      micArmPitch: 0.32,
      micArmYaw: 0.05,
      freeArmPitch: 0.55,
      freeArmYaw: 0.35,
      kneeBend: 0.03,
      hitRecoil: 0,
    };
  }

  if (animation === 'respect') {
    return {
      rootY: beatPulse * 0.06,
      torsoPitch: 0.06,
      torsoYaw: 0,
      headPitch: 0.18 * beatPulse,
      headYaw: 0,
      micArmPitch: 0.42,
      micArmYaw: 0,
      freeArmPitch: 0.78 + beatPulse * 0.18,
      freeArmYaw: 0.15,
      kneeBend: 0.06,
      hitRecoil: 0,
    };
  }

  // Default waiting stance with subtle groove
  return {
    rootY: beatPulse * 0.04,
    torsoPitch: 0.02,
    torsoYaw: Math.sin(elapsedSec * 1.4) * 0.06,
    headPitch: beatPulse * 0.08,
    headYaw: 0,
    micArmPitch: 0.35,
    micArmYaw: 0,
    freeArmPitch: 0.25,
    freeArmYaw: 0.1,
    kneeBend: 0.04,
    hitRecoil: 0,
  };
}

export function computeCameraTargetRig(
  preset: StageCameraPreset,
  activeSide: 'player' | 'rival',
  isPunchlinePeak: boolean,
  overallQuality: number
): CameraTargetRig {
  if (preset === 'wide_stage') {
    return { position: [0, 2.55, 7.6], lookAt: [0, 1.35, -0.4], fov: 44 };
  }
  if (preset === 'player_closeup') {
    return { position: [-1.15, 2.1, 3.65], lookAt: [-1.55, 1.72, 0.2], fov: 36 };
  }
  if (preset === 'rival_closeup') {
    return { position: [1.15, 2.1, 3.65], lookAt: [1.55, 1.72, 0.2], fov: 36 };
  }
  if (preset === 'judges_panel') {
    return { position: [0, 2.08, 1.55], lookAt: [0, 1.48, -2.55], fov: 40 };
  }

  // Auto Director: dynamically frames active MC, punches in on climax, or cuts to judges on 8.8+ bars
  if (isPunchlinePeak && overallQuality >= 8.8) {
    return { position: [0.25, 2.2, 4.9], lookAt: [0, 1.38, -1.6], fov: 41 };
  }
  if (activeSide === 'player') {
    return isPunchlinePeak
      ? { position: [-0.85, 2.05, 4.35], lookAt: [-1.35, 1.65, 0.15], fov: 38 }
      : { position: [-0.6, 2.35, 6.2], lookAt: [-0.55, 1.45, -0.25], fov: 42 };
  }
  return isPunchlinePeak
    ? { position: [0.85, 2.05, 4.35], lookAt: [1.35, 1.65, 0.15], fov: 38 }
    : { position: [0.6, 2.35, 6.2], lookAt: [0.55, 1.45, -0.25], fov: 42 };
}
