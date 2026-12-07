import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRhythmAccuracy,
  createInitialRhythmState,
  evaluateRhythmHit,
  generateRhythmChart,
  sweepMissedRhythmNotes,
} from './rhythmDuel';

test('generateRhythmChart produces BPM-synced notes within duration with 2-beat lead-in', () => {
  const notes = generateRhythmChart(1000, 120, 8000, 2);
  assert.ok(notes.length >= 10, 'Should generate at least 10 notes in 8s at 120 BPM');
  // At 120 BPM, 1 beat = 500ms, lead-in = 1000ms -> first note at 2000ms
  assert.equal(notes[0].targetTimeMs, 2000);
  for (const n of notes) {
    assert.ok(n.lane >= 0 && n.lane <= 3);
    assert.ok(n.targetTimeMs < 9000);
  }
});

test('evaluateRhythmHit grades perfect, good, and miss accurately and updates combo & pose', () => {
  const notes = [
    { id: 'n1', lane: 0 as const, targetTimeMs: 2000 },
    { id: 'n2', lane: 2 as const, targetTimeMs: 2500 },
  ];
  let state = createInitialRhythmState(notes);

  // Perfect hit within 40ms
  const r1 = evaluateRhythmHit(state, 0, 2040);
  assert.equal(r1.grade, 'perfect');
  assert.equal(r1.state.combo, 1);
  assert.equal(r1.state.lastPose, 'left');
  assert.ok(r1.hypeDelta > 0);
  state = r1.state;

  // Good hit at 160ms offset
  const r2 = evaluateRhythmHit(state, 2, 2660);
  assert.equal(r2.grade, 'good');
  assert.equal(r2.state.combo, 2);
  assert.equal(r2.state.lastPose, 'up');
  state = r2.state;

  // Pressing wrong lane causes miss and resets combo
  const r3 = evaluateRhythmHit(state, 3, 2700);
  assert.equal(r3.grade, 'miss');
  assert.equal(r3.state.combo, 0);
  assert.equal(r3.state.maxCombo, 2);
  assert.ok(r3.hypeDelta < 0);
});

test('sweepMissedRhythmNotes marks late unjudged notes as miss and computes accuracy', () => {
  const notes = [
    { id: 'n1', lane: 1 as const, targetTimeMs: 1000 },
    { id: 'n2', lane: 3 as const, targetTimeMs: 3000 },
  ];
  const initial = createInitialRhythmState(notes);
  const swept = sweepMissedRhythmNotes(initial, 1400);
  assert.equal(swept.newlyMissed, 1);
  assert.equal(swept.state.misses, 1);
  assert.equal(swept.state.notes[0].judged, 'miss');
  assert.equal(swept.state.notes[1].judged, undefined);
  assert.equal(computeRhythmAccuracy(swept.state), 0);
});
