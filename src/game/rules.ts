import { CAREER_TIERS, VENUES } from '../data/catalog';
import type {
  BattleMode,
  BattleRewardSummary,
  BattleRound,
  CareerProfile,
  CareerTier,
  CrowdVoteScore,
  JudgeVerdict,
  RankingEntry,
  VenueDefinition,
} from '../types/game';

export interface PromptValidationResult {
  valid: boolean;
  error?: string;
}

export function validateBattlePrompt(topic: string, details: string): PromptValidationResult {
  const cleanTopic = topic.trim();
  if (!cleanTopic) {
    return {
      valid: false,
      error: 'Digite o assunto principal da batalha antes de subir ao palco.',
    };
  }
  if (cleanTopic.length < 4) {
    return {
      valid: false,
      error: 'O assunto da batalha precisa ter pelo menos 4 caracteres.',
    };
  }
  if (cleanTopic.length > 220) {
    return {
      valid: false,
      error: 'O assunto principal deve ter no máximo 220 caracteres.',
    };
  }
  if (details.trim().length > 500) {
    return {
      valid: false,
      error: 'Os detalhes extras devem ter no máximo 500 caracteres.',
    };
  }
  return { valid: true };
}

export interface OfficialVerdictSummary {
  winner: 'player' | 'rival';
  playerVotes: number;
  rivalVotes: number;
  playerAvgScore: number;
  rivalAvgScore: number;
  decisionLabel: string;
}

export function computeOfficialVerdict(judges: JudgeVerdict[]): OfficialVerdictSummary {
  if (judges.length === 0) {
    return {
      winner: 'player',
      playerVotes: 0,
      rivalVotes: 0,
      playerAvgScore: 0,
      rivalAvgScore: 0,
      decisionLabel: 'Sem votos',
    };
  }

  let playerVotes = 0;
  let rivalVotes = 0;
  let playerTotal = 0;
  let rivalTotal = 0;

  for (const j of judges) {
    if (j.winnerVote === 'player') {
      playerVotes += 1;
    } else {
      rivalVotes += 1;
    }
    playerTotal += j.playerScore;
    rivalTotal += j.rivalScore;
  }

  const playerAvgScore = Number((playerTotal / judges.length).toFixed(1));
  const rivalAvgScore = Number((rivalTotal / judges.length).toFixed(1));

  let winner: 'player' | 'rival';
  if (playerVotes > rivalVotes) {
    winner = 'player';
  } else if (rivalVotes > playerVotes) {
    winner = 'rival';
  } else {
    // Split 2-2 tie-breaker uses total judge points
    winner = playerTotal >= rivalTotal ? 'player' : 'rival';
  }

  let decisionLabel = 'Decisão Dividida';
  if (playerVotes === judges.length || rivalVotes === judges.length) {
    decisionLabel = 'Vitória Unânime (4-0)';
  } else if (Math.abs(playerVotes - rivalVotes) === 2) {
    decisionLabel = 'Decisão por Maioria (3-1)';
  } else {
    decisionLabel = 'Empate Técnico — Desempate por Nota (2-2)';
  }

  return {
    winner,
    playerVotes,
    rivalVotes,
    playerAvgScore,
    rivalAvgScore,
    decisionLabel,
  };
}

export function calculateCareerTier(fame: number): {
  current: CareerTier;
  next: CareerTier | null;
  progressPercent: number;
} {
  let current = CAREER_TIERS[0];
  let next: CareerTier | null = CAREER_TIERS[1] ?? null;

  for (let i = 0; i < CAREER_TIERS.length; i += 1) {
    if (fame >= CAREER_TIERS[i].minFame) {
      current = CAREER_TIERS[i];
      next = CAREER_TIERS[i + 1] ?? null;
    }
  }

  if (!next) {
    return { current, next: null, progressPercent: 100 };
  }

  const span = Math.max(1, next.minFame - current.minFame);
  const gained = Math.max(0, fame - current.minFame);
  const progressPercent = Math.min(100, Math.round((gained / span) * 100));

  return { current, next, progressPercent };
}

export function calculateBattleRewards(
  profile: CareerProfile,
  verdict: OfficialVerdictSummary,
  venue: VenueDefinition,
  mode: BattleMode
): { updatedProfile: CareerProfile; reward: BattleRewardSummary } {
  const won = verdict.winner === 'player';
  const prevTier = calculateCareerTier(profile.fame).current;
  const newStreak = won ? profile.winStreak + 1 : 0;
  const streakBonus = won ? Math.min(0.6, (newStreak - 1) * 0.15) : 0;
  const modeBonus = mode === 'beatbox' ? 1.1 : 1.0;

  const baseFame = won ? 110 : 30;
  const baseCash = won ? 850 : 200;
  const baseFollowers = won ? 1400 : 250;

  const multiplier = venue.rewardMultiplier * (1 + streakBonus) * modeBonus;
  const scoreQuality = Math.max(0.85, verdict.playerAvgScore / 8.5);

  const fameEarned = Math.round(baseFame * multiplier * scoreQuality);
  const cashEarned = Math.round(baseCash * multiplier * scoreQuality);
  const followersEarned = Math.round(baseFollowers * multiplier * scoreQuality);

  const nextFame = profile.fame + fameEarned;
  const nextTier = calculateCareerTier(nextFame).current;

  const newlyUnlockedVenueIds = VENUES.filter(
    (v) => v.fameRequired <= nextFame && !profile.unlockedVenueIds.includes(v.id)
  ).map((v) => v.id);

  const unlockedVenueIds = Array.from(
    new Set([...profile.unlockedVenueIds, ...newlyUnlockedVenueIds])
  );

  const updatedProfile: CareerProfile = {
    ...profile,
    fame: nextFame,
    cash: profile.cash + cashEarned,
    followers: profile.followers + followersEarned,
    wins: profile.wins + (won ? 1 : 0),
    losses: profile.losses + (won ? 0 : 1),
    winStreak: newStreak,
    bestStreak: Math.max(profile.bestStreak, newStreak),
    rapWins: profile.rapWins + (won && mode === 'rap' ? 1 : 0),
    beatboxWins: profile.beatboxWins + (won && mode === 'beatbox' ? 1 : 0),
    peakScore: Math.max(profile.peakScore, verdict.playerAvgScore),
    unlockedVenueIds,
  };

  return {
    updatedProfile,
    reward: {
      won,
      fameEarned,
      cashEarned,
      followersEarned,
      newStreak,
      newlyUnlockedVenueIds,
      promotedToTier: nextTier.id !== prevTier.id ? nextTier.title : null,
    },
  };
}

export function computeRoundHypeBalance(round: BattleRound, activeSide: 'player' | 'rival'): number {
  const playerPower = round.playerTurn.intensity;
  const rivalPower = round.rivalTurn.intensity;
  const delta = (playerPower - rivalPower) * 4;
  const activePush = activeSide === 'player' ? 8 : -8;
  return Math.max(12, Math.min(88, Math.round(50 + delta + activePush)));
}

export function calculateTrackRoyalties(streams: number, likes: number): {
  cash: number;
  fame: number;
} {
  const cash = Math.round(streams * 0.18 + likes * 1.5);
  const fame = Math.round(streams * 0.015 + likes * 0.4);
  return { cash, fame };
}

export function sortGlobalRankings(
  entries: RankingEntry[],
  filter: 'all' | 'rap' | 'beatbox'
): RankingEntry[] {
  const filtered =
    filter === 'all'
      ? [...entries]
      : entries.filter((e) => e.specialty === filter || e.specialty === 'hibrido');

  return filtered.sort((a, b) => {
    if (b.fame !== a.fame) return b.fame - a.fame;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return b.totalStreams - a.totalStreams;
  });
}

export function canRecordRelease(
  profile: CareerProfile,
  releaseType: 'single' | 'album'
): { allowed: boolean; reason?: string; cost: number } {
  const cost = releaseType === 'single' ? 400 : 1200;
  if (releaseType === 'single') {
    if (profile.wins < 1 && profile.fame < 120) {
      return {
        allowed: false,
        cost,
        reason: 'Vença pelo menos 1 batalha (ou alcance 120 de Fama) para gravar seu primeiro Single.',
      };
    }
  } else {
    if (profile.fame < 300) {
      return {
        allowed: false,
        cost,
        reason: 'Alcance 300 de Fama na carreira para gravar e lançar seu Disco Completo (Álbum).',
      };
    }
  }
  if (profile.cash < cost) {
    return {
      allowed: false,
      cost,
      reason: `Saldo insuficiente. Você precisa de ${cost.toLocaleString('pt-BR')} moedas para produzir no estúdio.`,
    };
  }
  return { allowed: true, cost };
}

export function canUnlockVenue(
  profile: CareerProfile,
  venue: VenueDefinition
): { unlocked: boolean; canBuyNow: boolean; reason?: string } {
  if (profile.unlockedVenueIds.includes(venue.id)) {
    return { unlocked: true, canBuyNow: false };
  }
  if (profile.fame >= venue.fameRequired) {
    return { unlocked: false, canBuyNow: true };
  }
  if (profile.cash >= venue.unlockCost && venue.unlockCost > 0) {
    return { unlocked: false, canBuyNow: true };
  }
  return {
    unlocked: false,
    canBuyNow: false,
    reason: `Requer ${venue.fameRequired} de Fama ou ${venue.unlockCost.toLocaleString('pt-BR')} moedas.`,
  };
}

export function applyVenueUnlock(
  profile: CareerProfile,
  venue: VenueDefinition
): { success: boolean; updatedProfile: CareerProfile; error?: string } {
  if (profile.unlockedVenueIds.includes(venue.id)) {
    return { success: true, updatedProfile: profile };
  }
  // Free unlock if player already reached the Fame threshold
  if (profile.fame >= venue.fameRequired) {
    return {
      success: true,
      updatedProfile: {
        ...profile,
        unlockedVenueIds: [...profile.unlockedVenueIds, venue.id],
      },
    };
  }
  // Otherwise allow unlocking early by spending Virtual Coins
  if (profile.cash >= venue.unlockCost) {
    return {
      success: true,
      updatedProfile: {
        ...profile,
        cash: profile.cash - venue.unlockCost,
        unlockedVenueIds: [...profile.unlockedVenueIds, venue.id],
      },
    };
  }
  return {
    success: false,
    updatedProfile: profile,
    error: `Você precisa de ${venue.fameRequired} de Fama ou ${venue.unlockCost.toLocaleString('pt-BR')} moedas para desbloquear ${venue.name}.`,
  };
}

export function computeChampionStats(profile: CareerProfile): {
  mics: number;
  fireRating: number;
  winRate: number;
} {
  const totalMatches = profile.wins + profile.losses;
  const winRate = totalMatches > 0 ? Math.round((profile.wins / totalMatches) * 100) : 100;
  const mics = Math.max(1, profile.wins * 3 + Math.floor(profile.fame / 45));
  const baseFire =
    profile.peakScore > 0 ? Math.min(5.0, Math.max(3.2, Number((profile.peakScore / 2).toFixed(1)))) : 4.2;
  const streakLift = Math.min(0.4, profile.winStreak * 0.1);
  const fireRating = Number(Math.min(5.0, baseFire + streakLift).toFixed(1));
  return { mics, fireRating, winRate };
}

function normalizePortuguese(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function detectMatchedChallengeWords(bars: string[], challengeWords?: string[]): string[] {
  if (!challengeWords || challengeWords.length === 0) return [];
  const joined = normalizePortuguese(bars.join(' '));
  return challengeWords.filter((word) => {
    const clean = normalizePortuguese(word.trim());
    return clean.length > 0 && joined.includes(clean);
  });
}

export function computeCrowdVoteBonus(vote: CrowdVoteScore): {
  averageStars: number;
  hypeDelta: number;
} {
  const clampStar = (v: number) => Math.max(1, Math.min(5, Math.round(v)));
  const avg = (clampStar(vote.flow) + clampStar(vote.punchline) + clampStar(vote.rhythm)) / 3;
  const averageStars = Number(avg.toFixed(1));
  const hypeDelta = Math.round((avg - 3) * 7);
  return { averageStars, hypeDelta };
}

export function isAcapellaRound(
  roundNumber: number,
  totalRounds: number,
  finalRoundAcapella?: boolean
): boolean {
  return Boolean(finalRoundAcapella) && roundNumber >= totalRounds;
}


