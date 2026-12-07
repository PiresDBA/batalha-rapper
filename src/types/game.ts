export type BattleMode = 'rap' | 'beatbox';

export type GenderOption = 'masculino' | 'feminino' | 'androgeno' | 'nao_binario';

export type AvatarSpeciesId =
  | 'humano'
  | 'robo'
  | 'raposa'
  | 'marciano'
  | 'androgeno'
  | 'lobo'
  | 'oni';

export type EthnicityId =
  | 'negra_afro'
  | 'parda_br'
  | 'latina_mestica'
  | 'indigena'
  | 'asiatica_oriental'
  | 'sul_asiatica'
  | 'oriente_medio'
  | 'branca_europeia';

export type HairStyleId =
  | 'dreads'
  | 'trancas'
  | 'black_power'
  | 'fade'
  | 'longo'
  | 'coque'
  | 'moicano'
  | 'raspado';

export type OutfitStyleId =
  | 'street_hoodie'
  | 'jaqueta_couro'
  | 'camisa_oversized'
  | 'terno_luxo'
  | 'regata_basquete'
  | 'bomber_urbana';

export type AccessoryId =
  | 'corrente_ouro'
  | 'oculos_escuros'
  | 'bone_aba_reta'
  | 'bandana'
  | 'fone_pescoco'
  | 'nenhum';

export type VoiceProfileId =
  | 'grave_imponente'
  | 'agressiva_speedflow'
  | 'melodica_trap'
  | 'rouca_oldschool'
  | 'lirica_suave'
  | 'energetica_aguda'
  | 'beatbox_percussiva';

export type BeatStyleId =
  | 'boom_bap'
  | 'trap_pesado'
  | 'drill_uk_br'
  | 'funk_mandelao'
  | 'gfunk_west'
  | 'lofi_cypher'
  | 'grime_140'
  | 'beatbox_acapella';

export type ReactionType =
  | 'hype'
  | 'punchline'
  | 'shocked'
  | 'scoff'
  | 'respect'
  | 'beatbox_drop'
  | 'aggressive';

export interface CharacterConfig {
  name: string;
  stageTag: string;
  avatarSpecies: AvatarSpeciesId;
  gender: GenderOption;
  ethnicity: EthnicityId;
  skinTone: string;
  hairStyle: HairStyleId;
  hairColor: string;
  outfitStyle: OutfitStyleId;
  outfitColor: string;
  accessory: AccessoryId;
  voiceProfile: VoiceProfileId;
}

export interface VenueDefinition {
  id: string;
  name: string;
  cityCountry: string;
  category: string;
  description: string;
  imageUrl?: string;
  fameRequired: number;
  unlockCost: number;
  rewardMultiplier: number;
  accentColor: string;
  ambientTop: string;
  ambientBottom: string;
  stageFloorColor: string;
  spotlightColor: string;
  proceduralTheme:
    | 'photo'
    | 'periferia_quadra'
    | 'avenida_neon'
    | 'bronx_praca'
    | 'londres_tunel'
    | 'casa_beverly'
    | 'estadio_mundial';
}

export interface BeatStyleDefinition {
  id: BeatStyleId;
  name: string;
  bpm: number;
  vibe: string;
  bassFreq: number;
  swing: number;
}

export interface VoiceProfileDefinition {
  id: VoiceProfileId;
  name: string;
  description: string;
  ttsVoiceName: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  ttsStyleInstruction: string;
  speechPitch: number;
  speechRate: number;
}

export interface JudgeDefinition {
  id: string;
  name: string;
  inspiredBy: string;
  origin: string;
  focus: string;
  avatarBg: string;
  avatarAccent: string;
  initials: string;
  skinTone: string;
  hairStyle: HairStyleId;
  accessory: AccessoryId;
}

export interface BattleTurn {
  mcSide: 'player' | 'rival';
  mcName: string;
  bars: string[];
  beatboxNotation?: string;
  deliveryStyle: string;
  punchlineHighlight: string;
  intensity: number; // 1-10
  mcAnimation: ReactionType;
  opponentReaction: ReactionType;
  crowdChant: string;
}

export interface BattleRound {
  roundNumber: number;
  roundTitle: string;
  playerTurn: BattleTurn;
  rivalTurn: BattleTurn;
  roundWinner: 'player' | 'rival';
  crowdEnergy: number; // 0-100
}

export interface JudgeVerdict {
  judgeId: string;
  judgeName: string;
  inspiredBy: string;
  winnerVote: 'player' | 'rival';
  playerScore: number; // 0-10
  rivalScore: number; // 0-10
  reasoning: string;
  favoriteBar: string;
}

export type HostPresenterId = 'mc_comando' | 'dj_relampago' | 'cyber_host' | 'dama_do_mic';

export interface HostPresenterDefinition {
  id: HostPresenterId;
  name: string;
  title: string;
  style: string;
  introCallout: string;
  roundCallouts: string[];
  hypeChants: string[];
  accentColor: string;
}

export interface BattleScript {
  id: string;
  topic: string;
  details: string;
  mode: BattleMode;
  venueId: string;
  beatStyle: BeatStyleId;
  hostPresenterId?: HostPresenterId;
  challengeWords?: string[];
  finalRoundAcapella?: boolean;
  player: CharacterConfig;
  rival: CharacterConfig;
  rounds: BattleRound[];
  judges: JudgeVerdict[];
  officialWinner: 'player' | 'rival';
  summaryHeadline: string;
  createdAt: string;
}

export interface OpenChallengeItem {
  id: string;
  rivalIndex: number;
  callOutQuote: string;
  topic: string;
  details: string;
  beatStyle: BeatStyleId;
  mode: BattleMode;
  venueId: string;
  challengeWords?: string[];
  finalRoundAcapella?: boolean;
  fireRating: number;
  wagerFame: number;
}

export interface CrowdVoteScore {
  flow: number;       // 1-5
  punchline: number;  // 1-5
  rhythm: number;     // 1-5
}

export interface CareerTier {
  id: string;
  title: string;
  minFame: number;
  nextFame: number | null;
  perk: string;
  unlocksSingle: boolean;
  unlocksAlbum: boolean;
}

export interface CareerProfile {
  playerId: string;
  mcName: string;
  country: string;
  fame: number;
  cash: number;
  followers: number;
  wins: number;
  losses: number;
  winStreak: number;
  bestStreak: number;
  beatboxWins: number;
  rapWins: number;
  peakScore: number;
  unlockedVenueIds: string[];
  character: CharacterConfig;
}

export interface StudioTrack {
  id: string;
  title: string;
  albumName: string;
  releaseType: 'single' | 'album';
  artistName: string;
  artistId: string;
  artistCountry: string;
  beatStyle: BeatStyleId;
  voiceProfile: VoiceProfileId;
  theme: string;
  lyrics: string[];
  tracklist: string[];
  coverPalette: [string, string, string];
  coverPattern: 'vinyl' | 'blocks' | 'waves' | 'horizon';
  streams: number;
  likes: number;
  durationSec: number;
  createdAt: string;
  isPlayerRelease?: boolean;
}

export interface RankingEntry {
  id: string;
  mcName: string;
  country: string;
  tierTitle: string;
  specialty: 'rap' | 'beatbox' | 'hibrido';
  fame: number;
  wins: number;
  losses: number;
  peakScore: number;
  totalStreams: number;
  isCurrentPlayer?: boolean;
}

export interface BattleRewardSummary {
  won: boolean;
  fameEarned: number;
  cashEarned: number;
  followersEarned: number;
  newStreak: number;
  newlyUnlockedVenueIds: string[];
  promotedToTier: string | null;
}

export type AppView = 'title' | 'arena' | 'stage' | 'studio' | 'streaming' | 'ranking';
