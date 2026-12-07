import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTurnVisemeTimeline,
  computeCameraTargetRig,
  computeJudges3DPose,
  computePerformer3DPose,
  evaluateTurnRhymeQuality,
  sampleLipSyncAtTime,
} from './lipSyncAndChoreography';
import type { BattleTurn } from '../types/game';

test('buildTurnVisemeTimeline maps 4 bars into timed viseme keyframes with punchline peak', () => {
  const bars = [
    'Chego no palco trazendo a verdade da rua',
    'Minha métrica corta e o grave continua',
    'Quatro jurados atentos em cada sílaba',
    'Na última linha eu fecho com punchline absurda',
  ];
  const timeline = buildTurnVisemeTimeline(bars, 'rap', 8);
  assert.ok(timeline.length >= 16);

  const startSample = sampleLipSyncAtTime(timeline, 0.2, 0.5);
  assert.equal(startSample.activeBarIndex, 0);
  assert.ok(startSample.jawOpen >= 0 && startSample.jawOpen <= 1);

  const endSample = sampleLipSyncAtTime(timeline, 7.2, 0.8);
  assert.equal(endSample.activeBarIndex, 3);
  assert.equal(endSample.isPunchlinePeak, true);
});

test('beatbox timeline generates percussive visemes cleanly', () => {
  const timeline = buildTurnVisemeTimeline(
    ['[B-T-K-PF-KSSSH] drop pesado', '[BRRR-T-K] subgrave'],
    'beatbox',
    4
  );
  const hasPerc = timeline.some((k) => k.viseme === 'PERC');
  assert.equal(hasPerc, true);
});

test('evaluateTurnRhymeQuality scores rich rhyming high-intensity turns above flat lines', () => {
  const strongTurn: BattleTurn = {
    mcSide: 'player',
    mcName: 'MC Kairo',
    bars: [
      'A rima verdadeira atravessa a cidade inteira',
      'Não tem algoritmo que segure essa fogueira',
      'Na laje ou na mansão mantenho a mesma bandeira',
      'Com multissilábica pesada e atitude guerreira',
    ],
    deliveryStyle: 'Agressiva',
    punchlineHighlight: 'Com multissilábica pesada e atitude guerreira',
    intensity: 10,
    mcAnimation: 'punchline',
    opponentReaction: 'shocked',
    crowdChant: 'PESADO!',
  };

  const weakTurn: BattleTurn = {
    ...strongTurn,
    bars: ['eu vim aqui', 'olhar o som', 'e ver quem', 'fica bem'],
    intensity: 6,
  };

  const qStrong = evaluateTurnRhymeQuality(strongTurn, 'rap');
  const qWeak = evaluateTurnRhymeQuality(weakTurn, 'rap');
  assert.ok(qStrong.overallQuality > qWeak.overallQuality);
  assert.ok(qStrong.overallQuality >= 8.5);
});

test('computeJudges3DPose triggers standing ovation / mind blown for high quality and skeptical for low quality', () => {
  const elitePoses = computeJudges3DPose(
    { rhymeDensity: 9.6, multisyllabicScore: 9.4, punchlineImpact: 9.8, overallQuality: 9.6 },
    'player',
    0.8,
    2.5,
    true
  );
  assert.equal(elitePoses.length, 4);
  assert.ok(elitePoses.every((p) => p.state === 'standing_ovation' || p.state === 'mind_blown'));
  assert.ok(elitePoses.some((p) => p.standingOffset > 0.2));

  const weakPoses = computeJudges3DPose(
    { rhymeDensity: 5.5, multisyllabicScore: 5.5, punchlineImpact: 6.0, overallQuality: 5.7 },
    'rival',
    0.2,
    1.0,
    false
  );
  assert.ok(weakPoses.every((p) => p.state === 'skeptical'));
});

test('computePerformer3DPose differentiates active beatbox, active rap, and shocked opponent', () => {
  const beatboxPose = computePerformer3DPose({
    isActive: true,
    animation: 'beatbox_drop',
    mode: 'beatbox',
    beatPulse: 0.9,
    vocalEnergy: 0.8,
    elapsedSec: 1.2,
    isPunchlinePeak: false,
  });
  // Both hands raised near mouth for beatbox mic cupping
  assert.ok(beatboxPose.micArmPitch > 1.3);
  assert.ok(beatboxPose.freeArmPitch > 1.2);

  const shockedPose = computePerformer3DPose({
    isActive: false,
    animation: 'shocked',
    mode: 'rap',
    beatPulse: 0.5,
    vocalEnergy: 0,
    elapsedSec: 2.0,
    isPunchlinePeak: true,
  });
  assert.ok(shockedPose.hitRecoil > 0.2);
  assert.ok(shockedPose.torsoPitch < -0.1);
});

test('computeCameraTargetRig switches smoothly between presets and auto director', () => {
  const wide = computeCameraTargetRig('wide_stage', 'player', false, 7.5);
  const judgeCam = computeCameraTargetRig('judges_panel', 'player', false, 7.5);
  const autoClimax = computeCameraTargetRig('auto_director', 'rival', true, 9.2);
  assert.notDeepEqual(wide.position, judgeCam.position);
  assert.ok(autoClimax.fov > 30 && autoClimax.fov < 60);
});
