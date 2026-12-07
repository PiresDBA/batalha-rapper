import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBeatLockedPlaybackRate,
  computeDelayToNextBeatSec,
  computeSyncedEchoDelaySec,
  findLeadingSilenceSec,
  planBeatLockedBarSchedule,
  resolveDistinctBattleVoice,
  segmentVocalIntoBars,
} from './vocalSync';

test('findLeadingSilenceSec trims quiet lead-in while preserving plosive attack margin', () => {
  const sampleRate = 24000;
  const buf = new Float32Array(sampleRate * 2);
  // First 0.30s silent, then strong vocal wave
  const onsetSample = Math.floor(0.3 * sampleRate);
  for (let i = onsetSample; i < buf.length; i += 1) {
    buf[i] = Math.sin(i * 0.05) * 0.45;
  }
  const trim = findLeadingSilenceSec(buf, sampleRate);
  assert.ok(trim > 0.27 && trim < 0.3, `Expected ~0.288s trim, got ${trim}`);
});

test('segmentVocalIntoBars splits a 4-bar vocal waveform cleanly along breath valleys', () => {
  const sr = 24000;
  // 10.4 seconds total: 0.2s lead-in, 4 bars of 2.1s vocal separated by 0.35s breath pauses
  const buf = new Float32Array(Math.floor(sr * 10.4));
  const barWindows = [
    [0.2, 2.3],
    [2.65, 4.75],
    [5.1, 7.2],
    [7.55, 9.8],
  ];
  for (const [s, e] of barWindows) {
    const i0 = Math.floor(s * sr);
    const i1 = Math.floor(e * sr);
    for (let i = i0; i < i1; i += 1) {
      buf[i] = Math.sin(i * 0.06) * 0.35;
    }
  }
  const segs = segmentVocalIntoBars(buf, sr, 4);
  assert.equal(segs.length, 4, `Expected 4 segmented bars, got ${segs.length}`);
  assert.ok(segs[0].startSec < 0.25 && segs[0].endSec > 2.2);
  assert.ok(segs[3].startSec > 7.3 && segs[3].endSec > 9.7);
});

test('planBeatLockedBarSchedule snaps every bar to an even musical downbeat without overlap', () => {
  const bpm = 96; // 0.625s per beat, 2.5s per 4-beat bar
  const beatSec = 60 / bpm;
  const segs = [
    { startSec: 0.2, endSec: 2.35 },
    { startSec: 2.7, endSec: 4.95 },
    { startSec: 5.3, endSec: 7.4 },
    { startSec: 7.8, endSec: 10.1 },
  ];
  const plan = planBeatLockedBarSchedule(segs, bpm);
  assert.equal(plan.items.length, 4);
  assert.equal(plan.items[0].startOffsetFromDownbeatSec, 0);

  for (let i = 0; i < plan.items.length; i += 1) {
    const item = plan.items[i];
    assert.ok(item.playbackRate >= 0.93 && item.playbackRate <= 1.16);
    // Every bar start must land on an exact even beat grid (Beat 1 or Beat 3)
    const beatPos = item.startOffsetFromDownbeatSec / beatSec;
    assert.ok(Math.abs(beatPos - Math.round(beatPos / 2) * 2) < 1e-6);
    if (i > 0) {
      const prev = plan.items[i - 1];
      assert.ok(
        item.startOffsetFromDownbeatSec >= prev.startOffsetFromDownbeatSec + prev.effectiveDurSec - 0.005,
        'Bars must never overlap'
      );
    }
  }
});

test('computeDelayToNextBeatSec quantizes cleanly to quarter-note downbeat', () => {
  const delayOnBeat = computeDelayToNextBeatSec(8, 120, 0.01);
  assert.equal(delayOnBeat, 0);
  const delayMidBeat = computeDelayToNextBeatSec(1, 120, 0.0);
  assert.ok(Math.abs(delayMidBeat - 0.375) < 0.01);
});

test('computeBeatLockedPlaybackRate stays within natural vocal range [0.95, 1.16]', () => {
  const rateSlow = computeBeatLockedPlaybackRate(11.4, 92);
  const rateFast = computeBeatLockedPlaybackRate(8.2, 140);
  const rateExtreme = computeBeatLockedPlaybackRate(25.0, 140);
  assert.ok(rateSlow >= 0.95 && rateSlow <= 1.16);
  assert.ok(rateFast >= 0.95 && rateFast <= 1.16);
  assert.ok(rateExtreme >= 0.95 && rateExtreme <= 1.16);
});

test('computeSyncedEchoDelaySec scales inversely with BPM', () => {
  const slowEcho = computeSyncedEchoDelaySec(86);
  const fastEcho = computeSyncedEchoDelaySec(140);
  assert.ok(slowEcho > fastEcho);
  assert.ok(fastEcho >= 0.08 && slowEcho <= 0.24);
});

test('resolveDistinctBattleVoice guarantees Player and Rival never collide on same voice or register', () => {
  const pVoice = resolveDistinctBattleVoice('Charon', 'masculino');
  const rVoice = resolveDistinctBattleVoice('Charon', 'masculino', pVoice);
  assert.notEqual(pVoice, rVoice);
  // Even when Rival asks for Fenrir (deep_male) while Player is Charon (deep_male),
  // resolver enforces a contrasting vocal register (Puck, bright_male) for unmistakable difference!
  const contrastedRival = resolveDistinctBattleVoice('Fenrir', 'masculino', 'Charon');
  assert.equal(contrastedRival, 'Puck');
  const femVoice = resolveDistinctBattleVoice('Charon', 'feminino');
  assert.equal(femVoice, 'Kore');
});
