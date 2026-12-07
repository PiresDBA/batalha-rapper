import { useCallback, useEffect, useState } from 'react';
import {
  completeBattle,
  completeDance,
  fetchAppState,
  generateBattle,
  saveProfile,
  unlockVenue,
} from './api/client';
import { audioEngine } from './audio/beatEngine';
import { ArenaSetupView } from './components/ArenaSetupView';
import { BattleStageView } from './components/BattleStageView';
import { CareerStudioView } from './components/CareerStudioView';
import { FlowStreamView } from './components/FlowStreamView';
import { GlobalRankingView } from './components/GlobalRankingView';
import { TitleScreen } from './components/TitleScreen';
import { createDefaultCareerProfile, RIVAL_PRESETS } from './data/catalog';
import type {
  AppView,
  BattleMode,
  BattleScript,
  BeatStyleId,
  CareerProfile,
  CharacterConfig,
  HostPresenterId,
  RankingEntry,
  StudioTrack,
} from './types/game';

export default function App() {
  const [view, setView] = useState<AppView>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'arena';
      }
    }
    return 'title';
  });

  const [profile, setProfile] = useState<CareerProfile>(() => createDefaultCareerProfile());
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [tracks, setTracks] = useState<StudioTrack[]>([]);
  const [activeBattle, setActiveBattle] = useState<BattleScript | null>(null);
  const [stageInitialActivity, setStageInitialActivity] = useState<'battle' | 'dance'>('battle');
  const [initialDanceTrackId, setInitialDanceTrackId] = useState<string | undefined>(undefined);
  const [isGeneratingBattle, setIsGeneratingBattle] = useState(false);
  const [battleError, setBattleError] = useState<string | null>(null);

  useEffect(() => {
    fetchAppState()
      .then((data) => {
        setProfile(data.profile);
        setRankings(data.rankings);
        setTracks(data.tracks);
      })
      .catch(() => {
        // Initial defaults remain usable if server is booting
      });
  }, []);

  useEffect(() => {
    if (view === 'title') {
      document.body.dataset.state = 'title';
    } else if (view !== 'stage') {
      document.body.dataset.state = 'playing';
      audioEngine.stopAll();
    }
  }, [view]);

  const handleUpdateCharacter = useCallback(
    (char: CharacterConfig, mcName: string, country: string) => {
      setProfile((prev) => ({
        ...prev,
        mcName,
        country,
        character: char,
      }));
      saveProfile({ mcName, country, character: char })
        .then((res) => {
          setProfile(res.profile);
          setRankings(res.rankings);
        })
        .catch(() => {});
    },
    []
  );

  const handleUnlockVenue = useCallback(async (venueId: string) => {
    const res = await unlockVenue(venueId);
    setProfile(res.profile);
  }, []);

  const handleStartBattle = useCallback(
    async (config: {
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
    }) => {
      setIsGeneratingBattle(true);
      setBattleError(null);
      try {
        const script = await generateBattle(config);
        setActiveBattle({
          ...script,
          hostPresenterId: config.hostPresenterId ?? 'mc_comando',
        });
        setStageInitialActivity('battle');
        setInitialDanceTrackId(undefined);
        setView('stage');
      } catch (err) {
        setBattleError(
          err instanceof Error ? err.message : 'Não foi possível gerar os 5 rounds da batalha.'
        );
      } finally {
        setIsGeneratingBattle(false);
      }
    },
    []
  );

  const handleBattleFinished = useCallback(async (battle: BattleScript) => {
    try {
      const res = await completeBattle({
        judges: battle.judges,
        venueId: battle.venueId,
        mode: battle.mode,
      });
      setProfile(res.profile);
      setRankings(res.rankings);
      return res.reward;
    } catch {
      return null;
    }
  }, []);

  const handleDanceFinished = useCallback(async (bonusFame: number, bonusCoins: number) => {
    try {
      const res = await completeDance({ bonusFame, bonusCoins });
      setProfile(res.profile);
      setRankings(res.rankings);
    } catch {
      setProfile((prev) => ({
        ...prev,
        fame: prev.fame + bonusFame,
        cash: prev.cash + bonusCoins,
      }));
    }
  }, []);

  const handleLaunchDanceWithTrack = useCallback(
    (track: StudioTrack) => {
      const fallbackBattle: BattleScript = activeBattle ?? {
        id: `dance-${Date.now()}`,
        topic: track.theme,
        details: track.title,
        mode: 'rap',
        venueId: profile.unlockedVenueIds[0] || 'rua_beco_sp',
        beatStyle: track.beatStyle,
        player: profile.character,
        rival: RIVAL_PRESETS[0],
        rounds: [
          {
            roundNumber: 1,
            roundTitle: track.title,
            roundWinner: 'player',
            crowdEnergy: 90,
            playerTurn: {
              mcSide: 'player',
              mcName: profile.mcName,
              bars: track.lyrics.slice(0, 4),
              deliveryStyle: 'Dance',
              punchlineHighlight: track.lyrics[0] || '',
              intensity: 9,
              mcAnimation: 'hype',
              opponentReaction: 'respect',
              crowdChant: 'DANÇA!',
            },
            rivalTurn: {
              mcSide: 'rival',
              mcName: RIVAL_PRESETS[0].name,
              bars: track.lyrics.slice(0, 4),
              deliveryStyle: 'Dance',
              punchlineHighlight: track.lyrics[0] || '',
              intensity: 8,
              mcAnimation: 'hype',
              opponentReaction: 'respect',
              crowdChant: 'RITMO!',
            },
          },
        ],
        judges: [],
        officialWinner: 'player',
        summaryHeadline: `Batalha de Dança — ${track.title}`,
        createdAt: new Date().toISOString(),
      };

      setActiveBattle(fallbackBattle);
      setStageInitialActivity('dance');
      setInitialDanceTrackId(track.id);
      setView('stage');
    },
    [activeBattle, profile]
  );

  if (view === 'title') {
    return (
      <TitleScreen
        onStart={() => setView('arena')}
        onJumpToView={(target) => setView(target)}
        playerName={profile.mcName}
        fame={profile.fame}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0E0E11] text-[#F4F2EC] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-[57px] bg-[#111116] border-b border-white/10 px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setView('title')}
          className="font-display text-2xl font-extrabold tracking-wider text-[#F4F2EC] hover:text-[#E5A93B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          CYPHA ARENA
        </button>

        {/* Zone 2: 4 concise single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto" aria-label="Navegação principal">
          {(
            [
              ['arena', 'Arena'],
              ['studio', 'Carreira & Estúdio'],
              ['streaming', 'FlowStream'],
              ['ranking', 'Ranking Global'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                view === id || (view === 'stage' && id === 'arena')
                  ? 'text-[#F4F2EC] border-[#E5A93B]'
                  : 'text-[#9E9A8F] border-transparent hover:text-[#F4F2EC]'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single compact primary career indicator / CTA */}
        <div className="hidden sm:flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setView('studio')}
            className="px-3.5 py-1.5 text-xs font-mono font-semibold text-[#111114] bg-[#E5A93B] hover:bg-[#EEB850] rounded transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer"
          >
            {profile.fame} Fama · {profile.cash}m
          </button>
        </div>
      </header>

      <main className="flex-1">
        {view === 'arena' && (
          <ArenaSetupView
            profile={profile}
            onUpdateCharacter={handleUpdateCharacter}
            onUnlockVenue={handleUnlockVenue}
            onStartBattle={handleStartBattle}
            isGenerating={isGeneratingBattle}
            apiError={battleError}
          />
        )}

        {view === 'stage' && activeBattle && (
          <BattleStageView
            battle={activeBattle}
            tracks={tracks}
            initialActivity={stageInitialActivity}
            initialDanceTrackId={initialDanceTrackId}
            onBattleFinished={handleBattleFinished}
            onDanceFinished={handleDanceFinished}
            onExitToArena={() => setView('arena')}
            onGoToStudio={() => setView('studio')}
          />
        )}

        {view === 'studio' && (
          <CareerStudioView
            profile={profile}
            onUnlockVenue={handleUnlockVenue}
            onTrackPublished={({ profile: p, tracks: t, rankings: r }) => {
              setProfile(p);
              setTracks(t);
              setRankings(r);
            }}
            onGoToStreaming={() => setView('streaming')}
          />
        )}

        {view === 'streaming' && (
          <FlowStreamView
            tracks={tracks}
            profile={profile}
            onSyncUpdates={({ track, profile: p, rankings: r }) => {
              setTracks((prev) => prev.map((x) => (x.id === track.id ? track : x)));
              setProfile(p);
              setRankings(r);
            }}
            onLaunchDanceWithTrack={handleLaunchDanceWithTrack}
          />
        )}

        {view === 'ranking' && <GlobalRankingView rankings={rankings} />}
      </main>
    </div>
  );
}
