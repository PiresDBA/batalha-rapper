import type {
  BattleMode,
  BattleRewardSummary,
  BattleScript,
  BeatStyleId,
  CareerProfile,
  CharacterConfig,
  JudgeVerdict,
  RankingEntry,
  StudioTrack,
  VoiceProfileId,
} from '../types/game';

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchAppState(): Promise<{
  profile: CareerProfile;
  rankings: RankingEntry[];
  tracks: StudioTrack[];
}> {
  const res = await fetch('/api/state');
  return handleJson(res);
}

export async function saveProfile(payload: {
  mcName?: string;
  country?: string;
  character?: CharacterConfig;
}): Promise<{ profile: CareerProfile; rankings: RankingEntry[] }> {
  const res = await fetch('/api/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function generateBattle(payload: {
  topic: string;
  details: string;
  mode: BattleMode;
  venueId: string;
  beatStyle: BeatStyleId;
  challengeWords?: string[];
  finalRoundAcapella?: boolean;
  player: CharacterConfig;
  rival: CharacterConfig;
}): Promise<BattleScript> {
  const res = await fetch('/api/battle/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function completeBattle(payload: {
  judges: JudgeVerdict[];
  venueId: string;
  mode: BattleMode;
}): Promise<{
  profile: CareerProfile;
  reward: BattleRewardSummary;
  rankings: RankingEntry[];
}> {
  const res = await fetch('/api/battle/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function synthesizeVoice(payload: {
  text: string;
  bars?: string[];
  voiceProfile: VoiceProfileId;
  lockedVoiceName?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  gender?: string;
  avatarSpecies?: string;
  mode?: BattleMode;
  intensity?: number;
  bpm?: number;
}): Promise<{ audioBase64: string; mimeType: string; voiceName?: string; fallback?: boolean }> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function generateStudioTrack(payload: {
  title: string;
  albumName: string;
  releaseType: 'single' | 'album';
  theme: string;
  beatStyle: BeatStyleId;
}): Promise<{ lyrics: string[]; tracklist: string[] }> {
  const res = await fetch('/api/studio/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function publishStudioTrack(payload: {
  title: string;
  albumName: string;
  releaseType: 'single' | 'album';
  beatStyle: BeatStyleId;
  voiceProfile: VoiceProfileId;
  theme: string;
  lyrics: string[];
  tracklist: string[];
  coverPalette: [string, string, string];
  coverPattern: StudioTrack['coverPattern'];
}): Promise<{
  track: StudioTrack;
  profile: CareerProfile;
  tracks: StudioTrack[];
  rankings: RankingEntry[];
}> {
  const res = await fetch('/api/studio/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function recordTrackPlay(trackId: string): Promise<{
  track: StudioTrack;
  profile: CareerProfile;
  rankings: RankingEntry[];
}> {
  const res = await fetch(`/api/streaming/${encodeURIComponent(trackId)}/play`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function likeTrack(trackId: string): Promise<{
  track: StudioTrack;
  profile: CareerProfile;
  rankings: RankingEntry[];
}> {
  const res = await fetch(`/api/streaming/${encodeURIComponent(trackId)}/like`, {
    method: 'POST',
  });
  return handleJson(res);
}

export async function unlockVenue(venueId: string): Promise<{ profile: CareerProfile }> {
  const res = await fetch('/api/venues/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ venueId }),
  });
  return handleJson(res);
}

export async function completeDance(payload: {
  bonusFame: number;
  bonusCoins: number;
}): Promise<{ profile: CareerProfile; rankings: RankingEntry[] }> {
  const res = await fetch('/api/dance/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}


