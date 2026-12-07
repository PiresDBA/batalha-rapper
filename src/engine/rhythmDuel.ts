export type RhythmLane = 0 | 1 | 2 | 3; // 0: Left, 1: Down, 2: Up, 3: Right
export type RhythmPose = 'idle' | 'left' | 'down' | 'up' | 'right' | 'miss';
export type RhythmGrade = 'perfect' | 'good' | 'miss';

export interface RhythmNote {
  id: string;
  lane: RhythmLane;
  targetTimeMs: number;
  judged?: RhythmGrade;
}

export interface RhythmDuelState {
  notes: RhythmNote[];
  score: number;
  combo: number;
  maxCombo: number;
  hits: number;
  perfects: number;
  misses: number;
  lastGrade: RhythmGrade | null;
  lastPose: RhythmPose;
}

export const LANE_META: ReadonlyArray<{
  lane: RhythmLane;
  arrow: string;
  keyHint: string;
  pose: RhythmPose;
  color: string;
}> = [
  { lane: 0, arrow: '←', keyHint: 'A', pose: 'left', color: '#E8569D' },
  { lane: 1, arrow: '↓', keyHint: 'S', pose: 'down', color: '#4EC5F1' },
  { lane: 2, arrow: '↑', keyHint: 'W', pose: 'up', color: '#3FD982' },
  { lane: 3, arrow: '→', keyHint: 'D', pose: 'right', color: '#E5A93B' },
];

export const PERFECT_WINDOW_MS = 105;
export const GOOD_WINDOW_MS = 215;
export const MISS_AFTER_MS = 240;

/**
 * Generates a musical 4-lane Friday Night Funkin'-style rhythm note chart synced to BPM.
 */
export function generateRhythmChart(
  startMs: number,
  bpm: number,
  durationMs: number,
  seed = 1
): RhythmNote[] {
  const safeBpm = Math.max(72, Math.min(165, bpm));
  const beatMs = (60 / safeBpm) * 1000;
  // Musical 8-beat phrase patterns (classic FNF call-and-response feel)
  const patterns: RhythmLane[][] = [
    [0, 1, 2, 3, 2, 1, 3, 0],
    [0, 2, 1, 3, 0, 3, 2, 1],
    [1, 1, 2, 3, 0, 2, 3, 2],
    [3, 2, 1, 0, 1, 3, 2, 0],
  ];
  const pattern = patterns[Math.abs(seed) % patterns.length];
  const notes: RhythmNote[] = [];

  // Lead-in of 2 beats so the player sees the first arrows approaching smoothly
  let cursor = startMs + beatMs * 2;
  let stepIdx = 0;

  while (cursor < startMs + durationMs) {
    const lane = pattern[stepIdx % pattern.length];
    notes.push({
      id: `fnf-${seed}-${stepIdx}-${Math.round(cursor)}`,
      lane,
      targetTimeMs: Math.round(cursor),
    });

    // Add occasional energetic half-beat double tap on beat 4 & 8
    const stepDelay = stepIdx % 4 === 3 ? beatMs * 0.5 : beatMs;
    cursor += stepDelay;
    stepIdx += 1;
  }

  return notes;
}

export function createInitialRhythmState(notes: RhythmNote[]): RhythmDuelState {
  return {
    notes,
    score: 0,
    combo: 0,
    maxCombo: 0,
    hits: 0,
    perfects: 0,
    misses: 0,
    lastGrade: null,
    lastPose: 'idle',
  };
}

/**
 * Evaluates a player lane press at `nowMs` against the nearest unjudged note in that lane.
 * Returns the updated state, grade, and tug-of-war hype delta.
 */
export function evaluateRhythmHit(
  state: RhythmDuelState,
  lane: RhythmLane,
  nowMs: number
): { state: RhythmDuelState; grade: RhythmGrade; hypeDelta: number } {
  let bestIdx = -1;
  let bestAbsDelta = Infinity;

  for (let i = 0; i < state.notes.length; i += 1) {
    const note = state.notes[i];
    if (note.lane !== lane || note.judged) continue;
    const absDelta = Math.abs(note.targetTimeMs - nowMs);
    if (absDelta < bestAbsDelta) {
      bestAbsDelta = absDelta;
      bestIdx = i;
    }
  }

  if (bestIdx === -1 || bestAbsDelta > GOOD_WINDOW_MS) {
    return {
      state: {
        ...state,
        combo: 0,
        misses: state.misses + 1,
        lastGrade: 'miss',
        lastPose: 'miss',
      },
      grade: 'miss',
      hypeDelta: -3,
    };
  }

  const grade: RhythmGrade = bestAbsDelta <= PERFECT_WINDOW_MS ? 'perfect' : 'good';
  const nextCombo = state.combo + 1;
  const comboMult = 1 + Math.min(2, Math.floor(nextCombo / 5) * 0.25);
  const basePoints = grade === 'perfect' ? 150 : 90;
  const points = Math.round(basePoints * comboMult);
  const nextNotes = state.notes.map((n, idx) =>
    idx === bestIdx ? { ...n, judged: grade } : n
  );

  return {
    state: {
      notes: nextNotes,
      score: state.score + points,
      combo: nextCombo,
      maxCombo: Math.max(state.maxCombo, nextCombo),
      hits: state.hits + 1,
      perfects: state.perfects + (grade === 'perfect' ? 1 : 0),
      misses: state.misses,
      lastGrade: grade,
      lastPose: LANE_META[lane].pose,
    },
    grade,
    hypeDelta: grade === 'perfect' ? 4 : 2,
  };
}

/**
 * Sweeps unjudged notes that have passed beyond `MISS_AFTER_MS` and marks them missed.
 */
export function sweepMissedRhythmNotes(
  state: RhythmDuelState,
  nowMs: number
): { state: RhythmDuelState; newlyMissed: number } {
  let newlyMissed = 0;
  const nextNotes = state.notes.map((note) => {
    if (!note.judged && nowMs - note.targetTimeMs > MISS_AFTER_MS) {
      newlyMissed += 1;
      return { ...note, judged: 'miss' as RhythmGrade };
    }
    return note;
  });

  if (newlyMissed === 0) {
    return { state, newlyMissed: 0 };
  }

  return {
    state: {
      ...state,
      notes: nextNotes,
      combo: 0,
      misses: state.misses + newlyMissed,
      lastGrade: 'miss',
      lastPose: 'miss',
    },
    newlyMissed,
  };
}

/**
 * Computes normalized accuracy percentage (0-100).
 */
export function computeRhythmAccuracy(state: RhythmDuelState): number {
  const total = state.hits + state.misses;
  if (total === 0) return 100;
  return Math.round(((state.perfects + (state.hits - state.perfects) * 0.72) / total) * 100);
}
