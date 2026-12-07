import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBattleRewards,
  calculateCareerTier,
  calculateTrackRoyalties,
  canRecordRelease,
  computeOfficialVerdict,
  computeRoundHypeBalance,
  sortGlobalRankings,
  validateBattlePrompt,
} from './rules';
import { createDefaultCareerProfile, VENUES } from '../data/catalog';
import type { BattleRound, JudgeVerdict, RankingEntry } from '../types/game';

test('validateBattlePrompt rejects empty or overly short topics and accepts valid prompts', () => {
  assert.equal(validateBattlePrompt('', '').valid, false);
  assert.equal(validateBattlePrompt('   ', 'detalhes').valid, false);
  assert.equal(validateBattlePrompt('rap', '').valid, false);
  assert.equal(validateBattlePrompt('IA contra criatividade humana', 'Falar de boom bap').valid, true);
});

test('computeOfficialVerdict handles unanimous, majority, and 2-2 tie-breaker properly', () => {
  const unanimous: JudgeVerdict[] = [
    { judgeId: '1', judgeName: 'A', inspiredBy: 'X', winnerVote: 'player', playerScore: 9.5, rivalScore: 8.0, reasoning: '', favoriteBar: '' },
    { judgeId: '2', judgeName: 'B', inspiredBy: 'Y', winnerVote: 'player', playerScore: 9.2, rivalScore: 8.4, reasoning: '', favoriteBar: '' },
    { judgeId: '3', judgeName: 'C', inspiredBy: 'Z', winnerVote: 'player', playerScore: 9.0, rivalScore: 8.1, reasoning: '', favoriteBar: '' },
    { judgeId: '4', judgeName: 'D', inspiredBy: 'W', winnerVote: 'player', playerScore: 9.4, rivalScore: 8.5, reasoning: '', favoriteBar: '' },
  ];
  const uResult = computeOfficialVerdict(unanimous);
  assert.equal(uResult.winner, 'player');
  assert.equal(uResult.playerVotes, 4);
  assert.match(uResult.decisionLabel, /Unânime/);

  const tieRivalWins: JudgeVerdict[] = [
    { judgeId: '1', judgeName: 'A', inspiredBy: 'X', winnerVote: 'player', playerScore: 8.5, rivalScore: 8.4, reasoning: '', favoriteBar: '' },
    { judgeId: '2', judgeName: 'B', inspiredBy: 'Y', winnerVote: 'player', playerScore: 8.2, rivalScore: 8.0, reasoning: '', favoriteBar: '' },
    { judgeId: '3', judgeName: 'C', inspiredBy: 'Z', winnerVote: 'rival', playerScore: 7.0, rivalScore: 9.5, reasoning: '', favoriteBar: '' },
    { judgeId: '4', judgeName: 'D', inspiredBy: 'W', winnerVote: 'rival', playerScore: 7.5, rivalScore: 9.6, reasoning: '', favoriteBar: '' },
  ];
  const tResult = computeOfficialVerdict(tieRivalWins);
  assert.equal(tResult.winner, 'rival');
  assert.equal(tResult.playerVotes, 2);
  assert.equal(tResult.rivalVotes, 2);
  assert.match(tResult.decisionLabel, /Desempate/);
});

test('calculateCareerTier advances tiers and calculates bounded progress', () => {
  const t0 = calculateCareerTier(0);
  assert.equal(t0.current.id, 'esquina');
  assert.equal(t0.progressPercent, 0);

  const tMid = calculateCareerTier(400);
  assert.equal(tMid.current.id, 'underground');
  assert.equal(tMid.current.unlocksAlbum, true);

  const tMax = calculateCareerTier(2500);
  assert.equal(tMax.current.id, 'lenda');
  assert.equal(tMax.next, null);
  assert.equal(tMax.progressPercent, 100);
});

test('calculateBattleRewards grants fame, cash, streak, and unlocks higher venues', () => {
  const profile = createDefaultCareerProfile();
  const venue = VENUES[0];
  const verdict = {
    winner: 'player' as const,
    playerVotes: 3,
    rivalVotes: 1,
    playerAvgScore: 9.2,
    rivalAvgScore: 8.1,
    decisionLabel: 'Decisão por Maioria (3-1)',
  };

  const { updatedProfile, reward } = calculateBattleRewards(profile, verdict, venue, 'rap');
  assert.equal(reward.won, true);
  assert.ok(reward.fameEarned >= 100);
  assert.ok(reward.cashEarned >= 800);
  assert.equal(updatedProfile.wins, 1);
  assert.equal(updatedProfile.winStreak, 1);
  assert.ok(updatedProfile.unlockedVenueIds.includes('rooftop_tokyo'));
  assert.equal(reward.promotedToTier, 'Destaque da Batalha');
});

test('canRecordRelease enforces career milestones and cash costs', () => {
  const starter = createDefaultCareerProfile();
  assert.equal(canRecordRelease(starter, 'single').allowed, false);
  assert.equal(canRecordRelease(starter, 'album').allowed, false);

  const rising = { ...starter, wins: 1, fame: 180, cash: 900 };
  assert.equal(canRecordRelease(rising, 'single').allowed, true);
  assert.equal(canRecordRelease(rising, 'album').allowed, false);

  const star = { ...starter, wins: 3, fame: 420, cash: 1800 };
  assert.equal(canRecordRelease(star, 'album').allowed, true);
});

test('computeRoundHypeBalance stays clamped within stage meter limits', () => {
  const round: BattleRound = {
    roundNumber: 1,
    roundTitle: 'Abertura',
    playerTurn: {
      mcSide: 'player',
      mcName: 'MC A',
      bars: ['A'],
      deliveryStyle: 'Forte',
      punchlineHighlight: 'A',
      intensity: 10,
      mcAnimation: 'punchline',
      opponentReaction: 'shocked',
      crowdChant: 'OHHH!',
    },
    rivalTurn: {
      mcSide: 'rival',
      mcName: 'MC B',
      bars: ['B'],
      deliveryStyle: 'Calmo',
      punchlineHighlight: 'B',
      intensity: 2,
      mcAnimation: 'hype',
      opponentReaction: 'scoff',
      crowdChant: 'PESADO!',
    },
    roundWinner: 'player',
    crowdEnergy: 90,
  };
  const balance = computeRoundHypeBalance(round, 'player');
  assert.ok(balance >= 12 && balance <= 88);
  assert.ok(balance > 70);
});

test('sortGlobalRankings sorts by fame descending and filters by specialty', () => {
  const entries: RankingEntry[] = [
    { id: '1', mcName: 'A', country: 'BR', tierTitle: 'T', specialty: 'rap', fame: 300, wins: 3, losses: 1, peakScore: 8.8, totalStreams: 1000 },
    { id: '2', mcName: 'B', country: 'JP', tierTitle: 'T', specialty: 'beatbox', fame: 900, wins: 9, losses: 1, peakScore: 9.5, totalStreams: 5000 },
    { id: '3', mcName: 'C', country: 'US', tierTitle: 'T', specialty: 'hibrido', fame: 600, wins: 6, losses: 2, peakScore: 9.1, totalStreams: 3000 },
  ];
  const all = sortGlobalRankings(entries, 'all');
  assert.deepEqual(all.map((e) => e.id), ['2', '3', '1']);

  const beatboxOnly = sortGlobalRankings(entries, 'beatbox');
  assert.deepEqual(beatboxOnly.map((e) => e.id), ['2', '3']);
});

test('calculateTrackRoyalties scales positively with streams and likes', () => {
  const r = calculateTrackRoyalties(2000, 100);
  assert.ok(r.cash > 400);
  assert.ok(r.fame > 50);
});

test('applyVenueUnlock unlocks prestigious venues with coins or fame', async () => {
  const { applyVenueUnlock, canUnlockVenue } = await import('./rules');
  const tokyo = VENUES.find((v) => v.id === 'rooftop_tokyo')!;
  const starter = createDefaultCareerProfile(); // fame 60, cash 500
  assert.equal(canUnlockVenue(starter, tokyo).canBuyNow, false);

  const richStarter = { ...starter, cash: 750 };
  assert.equal(canUnlockVenue(richStarter, tokyo).canBuyNow, true);
  const res = applyVenueUnlock(richStarter, tokyo);
  assert.equal(res.success, true);
  assert.equal(res.updatedProfile.cash, 750 - tokyo.unlockCost);
  assert.ok(res.updatedProfile.unlockedVenueIds.includes('rooftop_tokyo'));
});

test('computeChampionStats, detectMatchedChallengeWords, computeCrowdVoteBonus, and isAcapellaRound work cleanly', async () => {
  const {
    computeChampionStats,
    detectMatchedChallengeWords,
    computeCrowdVoteBonus,
    isAcapellaRound,
  } = await import('./rules');

  const stats = computeChampionStats({
    ...createDefaultCareerProfile(),
    wins: 4,
    losses: 1,
    fame: 360,
    peakScore: 9.4,
    winStreak: 2,
  });
  assert.equal(stats.winRate, 80);
  assert.ok(stats.mics >= 15);
  assert.ok(stats.fireRating >= 4.7 && stats.fireRating <= 5.0);

  const matched = detectMatchedChallengeWords(
    ['Pisei no asfalto quente com a coroa brilhando!', 'Minha rima cai feito trovao no palco!'],
    ['COROA', 'ASFALTO', 'TROVÃO', 'DIAMANTE']
  );
  assert.deepEqual(matched, ['COROA', 'ASFALTO', 'TROVÃO']);

  const vote = computeCrowdVoteBonus({ flow: 5, punchline: 5, rhythm: 4 });
  assert.equal(vote.averageStars, 4.7);
  assert.ok(vote.hypeDelta >= 10);

  assert.equal(isAcapellaRound(4, 5, true), false);
  assert.equal(isAcapellaRound(5, 5, true), true);
  assert.equal(isAcapellaRound(5, 5, false), false);
});


