import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  FastForward,
  Flame,
  Gamepad2,
  Megaphone,
  Mic,
  Music,
  Pause,
  Play,
  Send,
  SkipForward,
  Star,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BEAT_STYLES, HD_AVATAR_ART, HOST_PRESENTERS, JUDGES, VENUES, VOICE_PROFILES } from '../data/catalog';
import { audioEngine, type OrchestraMix } from '../audio/beatEngine';
import { resolveDistinctBattleVoice } from '../audio/vocalSync';
import { synthesizeVoice } from '../api/client';
import {
  buildTurnVisemeTimeline,
  evaluateTurnRhymeQuality,
  sampleLipSyncAtTime,
  type Judge3DPose,
  type LipSyncSample,
  type RhymeQualityMetrics,
  type StageCameraPreset,
  type VisemeKeyframe,
} from '../engine/lipSyncAndChoreography';
import {
  computeRhythmAccuracy,
  createInitialRhythmState,
  evaluateRhythmHit,
  generateRhythmChart,
  LANE_META,
  sweepMissedRhythmNotes,
  type RhythmDuelState,
  type RhythmLane,
  type RhythmPose,
} from '../engine/rhythmDuel';
import {
  computeCrowdVoteBonus,
  computeOfficialVerdict,
  computeRoundHypeBalance,
  detectMatchedChallengeWords,
  isAcapellaRound,
} from '../game/rules';
import {
  Stage3DViewport,
  type DanceMoveId,
} from '../engine/stage3d/Stage3DViewport';
import type {
  BattleRewardSummary,
  BattleScript,
  CrowdVoteScore,
  StudioTrack,
  VenueDefinition,
} from '../types/game';

interface BattleStageViewProps {
  battle: BattleScript;
  tracks: StudioTrack[];
  initialActivity?: 'battle' | 'dance';
  initialDanceTrackId?: string;
  onBattleFinished: (battle: BattleScript) => Promise<BattleRewardSummary | null>;
  onDanceFinished: (bonusFame: number, bonusCoins: number) => Promise<void>;
  onExitToArena: () => void;
  onGoToStudio: () => void;
}

const DANCE_DURATION_SEC = 24;

export function BattleStageView({
  battle,
  tracks,
  initialActivity = 'battle',
  initialDanceTrackId,
  onBattleFinished,
  onDanceFinished,
  onExitToArena,
  onGoToStudio,
}: BattleStageViewProps) {
  const venue: VenueDefinition = useMemo(
    () => VENUES.find((v) => v.id === battle.venueId) ?? VENUES[0],
    [battle.venueId]
  );
  const beatDef = useMemo(
    () => BEAT_STYLES.find((b) => b.id === battle.beatStyle) ?? BEAT_STYLES[0],
    [battle.beatStyle]
  );

  const hostPresenter = useMemo(
    () =>
      HOST_PRESENTERS.find((h) => h.id === battle.hostPresenterId) ?? HOST_PRESENTERS[0],
    [battle.hostPresenterId]
  );

  // Stage activity: 5-round battle -> 4-judge verdict -> optional dance battle with generated tracks!
  const [stageActivity, setStageActivity] = useState<'battle' | 'verdict' | 'dance'>(initialActivity);
  const [roundIdx, setRoundIdx] = useState(0); // 0..4
  const [turnSide, setTurnSide] = useState<'player' | 'rival'>('player');
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [orchestraMix, setOrchestraMix] = useState<OrchestraMix>(() => audioEngine.getOrchestraMix());
  const [vocalPhase, setVocalPhase] = useState<'loading' | 'performing' | 'outro'>('performing');
  const [cameraPreset, setCameraPreset] = useState<StageCameraPreset>('auto_director');
  const [dockCollapsed, setDockCollapsed] = useState(false);

  // BattleVerso-style Live Waveform Meter & Interactive Crowd Star Voting
  const [waveTick, setWaveTick] = useState(0);
  const [crowdVote, setCrowdVote] = useState<CrowdVoteScore>({ flow: 4, punchline: 4, rhythm: 4 });
  const [crowdVoteSubmitted, setCrowdVoteSubmitted] = useState(false);

  // Friday Night Funkin' (FNF) 4-Lane Rhythm Duel state
  const [fnfEnabled, setFnfEnabled] = useState(battle.mode === 'beatbox');
  const [fnfClockMs, setFnfClockMs] = useState(() => performance.now());
  const [fnfState, setFnfState] = useState<RhythmDuelState>(() =>
    createInitialRhythmState(generateRhythmChart(performance.now(), beatDef.bpm, 22000, 1))
  );
  const [fnfFlashLane, setFnfFlashLane] = useState<RhythmLane | null>(null);

  // Batalha de Sangue Host callout & beRap / Mad Verse live freestyle punchline
  const [hostCallout, setHostCallout] = useState(() => hostPresenter.introCallout);
  const [freestyleOpen, setFreestyleOpen] = useState(false);
  const [freestyleInput, setFreestyleInput] = useState('');
  const [freestyleBanner, setFreestyleBanner] = useState<string | null>(null);
  const [isListeningMic, setIsListeningMic] = useState(false);

  // Live synced lyric & crowd / judge readouts
  const [activeBarIndex, setActiveBarIndex] = useState(0);
  const [crowdChant, setCrowdChant] = useState('MÃOS PRO ALTO!');
  const [hypeBalance, setHypeBalance] = useState(50);
  const [liveJudges, setLiveJudges] = useState<Judge3DPose[]>([]);
  const [reward, setReward] = useState<BattleRewardSummary | null>(null);
  const [verdictSubmitted, setVerdictSubmitted] = useState(false);

  // Dance battle state
  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    initialDanceTrackId || tracks[0]?.id || ''
  );
  const [danceTimeLeft, setDanceTimeLeft] = useState(DANCE_DURATION_SEC);
  const [playerDanceScore, setPlayerDanceScore] = useState(0);
  const [rivalDanceScore, setRivalDanceScore] = useState(0);
  const [danceCombo, setDanceCombo] = useState(0);
  const [danceFeedback, setDanceFeedback] = useState('Pressione A / W / S / D ou clique nos passos no ritmo!');
  const [danceFinishedSummary, setDanceFinishedSummary] = useState<{
    won: boolean;
    fame: number;
    coins: number;
  } | null>(null);

  const selectedDanceTrack = useMemo(
    () => tracks.find((t) => t.id === selectedTrackId) ?? tracks[0] ?? null,
    [tracks, selectedTrackId]
  );

  // High-frequency refs shared with 60 FPS Three.js loop (zero React churn)
  const lipSyncRef = useRef<LipSyncSample>({
    viseme: 'REST',
    jawOpen: 0,
    mouthWidth: 1,
    lipRound: 0,
    activeBarIndex: 0,
    activeWordIndex: 0,
    isPunchlinePeak: false,
  });
  const qualityRef = useRef<RhymeQualityMetrics>({
    rhymeDensity: 8.2,
    multisyllabicScore: 8.0,
    punchlineImpact: 8.4,
    overallQuality: 8.2,
  });
  const crowdEnergyRef = useRef<number>(78);
  const playerDanceMoveRef = useRef<{ move: DanceMoveId; until: number }>({ move: 'idle', until: 0 });
  const rivalDanceMoveRef = useRef<{ move: DanceMoveId; until: number }>({ move: 'idle', until: 0 });
  const fnfPoseRef = useRef<{ pose: RhythmPose; until: number }>({ pose: 'idle', until: 0 });
  const timelineRef = useRef<VisemeKeyframe[]>([]);
  const turnElapsedRef = useRef(0);
  const turnDurationRef = useRef(11.5);
  const isAudioDrivenRef = useRef(false);
  const ttsCacheRef = useRef<Map<string, Promise<string | null>>>(new Map());

  // Lock two guaranteed-distinct Gemini voice timbres ONCE per battle so neither MC ever switches voice!
  const lockedBattleVoices = useMemo(() => {
    const pDef = VOICE_PROFILES.find((v) => v.id === battle.player.voiceProfile) ?? VOICE_PROFILES[0];
    const rDef = VOICE_PROFILES.find((v) => v.id === battle.rival.voiceProfile) ?? VOICE_PROFILES[1] ?? VOICE_PROFILES[0];
    const playerVoice = resolveDistinctBattleVoice(pDef.ttsVoiceName, battle.player.gender);
    const rivalVoice = resolveDistinctBattleVoice(rDef.ttsVoiceName, battle.rival.gender, playerVoice);
    return { player: playerVoice, rival: rivalVoice };
  }, [battle.id, battle.player.voiceProfile, battle.player.gender, battle.rival.voiceProfile, battle.rival.gender]);

  useEffect(() => {
    ttsCacheRef.current.clear();
  }, [battle.id]);

  const currentRound = battle.rounds[roundIdx] ?? battle.rounds[0];
  const currentTurn = turnSide === 'player' ? currentRound.playerTurn : currentRound.rivalTurn;
  const activeCharacter = turnSide === 'player' ? battle.player : battle.rival;
  const isCurrentRoundAcapella =
    stageActivity === 'battle' &&
    isAcapellaRound(roundIdx + 1, battle.rounds.length, battle.finalRoundAcapella);

  const matchedChallengeWords = useMemo(() => {
    if (!battle.challengeWords || battle.challengeWords.length === 0) return [];
    const seenBars = battle.rounds
      .slice(0, roundIdx + 1)
      .flatMap((r) => [...r.playerTurn.bars, ...r.rivalTurn.bars]);
    return detectMatchedChallengeWords(seenBars, battle.challengeWords);
  }, [battle.challengeWords, battle.rounds, roundIdx]);

  // Subtle ~8Hz waveform animation pulse for the BattleVerso dual-MC audio visualizer
  useEffect(() => {
    if (stageActivity !== 'battle' || isPaused) return;
    const id = window.setInterval(() => setWaveTick((t) => (t + 1) % 60), 125);
    return () => window.clearInterval(id);
  }, [stageActivity, isPaused]);

  // Keep body data-state synchronized for accessibility & testing
  useEffect(() => {
    if (stageActivity === 'verdict') {
      document.body.dataset.state = 'gameover';
    } else if (isPaused) {
      document.body.dataset.state = 'paused';
    } else {
      document.body.dataset.state = 'playing';
    }
  }, [stageActivity, isPaused]);

  // Start & stop procedural backing beat (automatically drops beat on Round 5 Acapella!)
  useEffect(() => {
    audioEngine.setMuted(isMuted);
    if (isPaused || stageActivity === 'verdict' || isCurrentRoundAcapella) {
      audioEngine.stopBeat();
      return;
    }
    const styleToPlay =
      stageActivity === 'dance' && selectedDanceTrack
        ? selectedDanceTrack.beatStyle
        : battle.beatStyle;
    audioEngine.startBeat(styleToPlay);
    return () => {
      audioEngine.stopBeat();
    };
  }, [battle.beatStyle, stageActivity, selectedDanceTrack, isPaused, isMuted, isCurrentRoundAcapella]);

  useEffect(() => {
    return () => {
      audioEngine.stopAll();
    };
  }, []);

  const openVerdict = useCallback(async () => {
    audioEngine.stopAll();
    setStageActivity('verdict');
    if (!verdictSubmitted) {
      setVerdictSubmitted(true);
      audioEngine.playSfx('victory');
      const res = await onBattleFinished(battle);
      if (res) setReward(res);
    }
  }, [battle, onBattleFinished, verdictSubmitted]);

  // Prefetch helper so next turn's expressive locked Gemini 4 Live vocal starts instantly on beat
  const getOrPrefetchTurnAudio = useCallback(
    (rIdx: number, side: 'player' | 'rival'): Promise<string | null> => {
      const round = battle.rounds[rIdx];
      if (!round) return Promise.resolve(null);
      const key = `${battle.id}-${rIdx}-${side}`;
      const existing = ttsCacheRef.current.get(key);
      if (existing) return existing;

      const turn = side === 'player' ? round.playerTurn : round.rivalTurn;
      const char = side === 'player' ? battle.player : battle.rival;
      const lockedVoiceName = side === 'player' ? lockedBattleVoices.player : lockedBattleVoices.rival;

      const promise = synthesizeVoice({
        text: turn.bars.join('. '),
        bars: turn.bars,
        voiceProfile: char.voiceProfile,
        lockedVoiceName,
        gender: char.gender,
        avatarSpecies: char.avatarSpecies || 'humano',
        mode: battle.mode,
        intensity: turn.intensity,
        bpm: beatDef.bpm,
      })
        .then((res) => res.audioBase64 || null)
        .catch(() => null);

      ttsCacheRef.current.set(key, promise);
      return promise;
    },
    [battle, beatDef.bpm, lockedBattleVoices]
  );

  const advanceTurn = useCallback(() => {
    if (turnSide === 'player') {
      setTurnSide('rival');
    } else if (roundIdx < battle.rounds.length - 1) {
      setRoundIdx((r) => r + 1);
      setTurnSide('player');
    } else {
      openVerdict();
    }
  }, [turnSide, roundIdx, battle.rounds.length, openVerdict]);

  // Trigger audio-locked turn performance: NEVER cuts off a rhyme before the full verse finishes!
  useEffect(() => {
    if (stageActivity !== 'battle' || !currentTurn || isPaused) return;

    const quality = evaluateTurnRhymeQuality(currentTurn, battle.mode);
    qualityRef.current = quality;
    crowdEnergyRef.current = currentRound.crowdEnergy;
    setHypeBalance(computeRoundHypeBalance(currentRound, turnSide));
    setCrowdChant(currentTurn.crowdChant || 'PESADO!');
    setActiveBarIndex(0);
    turnElapsedRef.current = 0;

    const wordCount = currentTurn.bars.join(' ').trim().split(/\s+/).filter(Boolean).length;
    const silentReadingDuration = Math.max(10.5, Math.min(18, Math.ceil(wordCount / 2.2) + 1.8));
    turnDurationRef.current = silentReadingDuration;
    timelineRef.current = buildTurnVisemeTimeline(
      currentTurn.bars,
      battle.mode,
      silentReadingDuration
    );

    let cancelled = false;
    let outroTimeoutId: number | null = null;
    let prefetchTimeoutId: number | null = null;
    const spokenText = currentTurn.bars.join('. ');

    const runAudioTurn = async () => {
      if (!voiceEnabled || isMuted) {
        isAudioDrivenRef.current = false;
        setVocalPhase('performing');
        return;
      }

      isAudioDrivenRef.current = true;
      setVocalPhase('loading');

      const base64Audio = await getOrPrefetchTurnAudio(roundIdx, turnSide);
      if (cancelled) return;

      const handle = base64Audio
        ? await audioEngine.playVocalWavBase64(
            base64Audio,
            beatDef.bpm,
            currentTurn.bars.length,
            turnSide
          )
        : audioEngine.playBrowserSpeechFallback(spokenText, activeCharacter.voiceProfile, {
            bars: currentTurn.bars,
            bpm: beatDef.bpm,
            mcSide: turnSide,
            gender: activeCharacter.gender,
          });

      if (cancelled) {
        audioEngine.stopVocals();
        return;
      }

      // Rebuild viseme & lyric bar timeline to match the EXACT real audio duration!
      const exactDur = Math.max(4.0, handle.durationSec);
      turnDurationRef.current = exactDur;
      timelineRef.current = buildTurnVisemeTimeline(currentTurn.bars, battle.mode, exactDur);
      turnElapsedRef.current = 0;
      setVocalPhase('performing');

      // Stagger background prefetch of next turn by 2.5s to avoid concurrent TTS rate-limit bursts
      prefetchTimeoutId = window.setTimeout(() => {
        if (cancelled) return;
        if (turnSide === 'player') {
          void getOrPrefetchTurnAudio(roundIdx, 'rival');
        } else if (roundIdx < battle.rounds.length - 1) {
          void getOrPrefetchTurnAudio(roundIdx + 1, 'player');
        }
      }, 2500);

      // Strict turn lock: wait until the MC finishes EVERY SINGLE WORD & syllable!
      await handle.finished;
      if (cancelled) return;

      // Double-check neither Web Audio vocal nor SpeechSynthesis is still speaking before handing off mic
      const waitDeadline = performance.now() + 4500;
      while (!cancelled && performance.now() < waitDeadline) {
        const speechBusy =
          typeof window !== 'undefined' &&
          'speechSynthesis' in window &&
          window.speechSynthesis.speaking;
        if (!audioEngine.isVocalActive() && !speechBusy) break;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 90));
      }
      if (cancelled) return;

      // Let the final rhyme echo and the crowd roar for 1.15s before the opponent steps up
      setVocalPhase('outro');
      crowdEnergyRef.current = Math.min(100, currentRound.crowdEnergy + 18);
      outroTimeoutId = window.setTimeout(() => {
        if (!cancelled) {
          advanceTurn();
        }
      }, 1150);
    };

    void runAudioTurn();

    return () => {
      cancelled = true;
      if (outroTimeoutId !== null) window.clearTimeout(outroTimeoutId);
      if (prefetchTimeoutId !== null) window.clearTimeout(prefetchTimeoutId);
      audioEngine.stopVocals();
    };
  }, [
    stageActivity,
    roundIdx,
    turnSide,
    beatDef.bpm,
    battle.mode,
    battle.rounds.length,
    currentRound,
    currentTurn,
    activeCharacter.voiceProfile,
    activeCharacter.gender,
    voiceEnabled,
    isMuted,
    isPaused,
    getOrPrefetchTurnAudio,
    advanceTurn,
  ]);

  // Synced Battle Timeline Clock (locks lip-sync & highlighted bar directly to real vocal playback time!)
  useEffect(() => {
    if (stageActivity !== 'battle' || isPaused) return;

    let punchSfxPlayed = false;
    const interval = window.setInterval(() => {
      if (isAudioDrivenRef.current) {
        if (vocalPhase === 'loading') {
          // Keep mouth calm while hyping on beat waiting for mic entrance
          lipSyncRef.current = {
            viseme: 'REST',
            jawOpen: 0.04,
            mouthWidth: 1.0,
            lipRound: 0,
            activeBarIndex: 0,
            activeWordIndex: 0,
            isPunchlinePeak: false,
          };
          return;
        }
        const liveAudioSec = audioEngine.getVocalElapsedSec();
        turnElapsedRef.current =
          liveAudioSec > 0 ? liveAudioSec : Math.min(turnDurationRef.current, turnElapsedRef.current + 0.08);
      } else {
        turnElapsedRef.current += 0.08;
      }

      const sample = sampleLipSyncAtTime(
        timelineRef.current,
        turnElapsedRef.current,
        audioEngine.getVocalEnergy()
      );
      lipSyncRef.current = sample;
      setActiveBarIndex((prev) => (prev !== sample.activeBarIndex ? sample.activeBarIndex : prev));

      if (sample.isPunchlinePeak && !punchSfxPlayed) {
        punchSfxPlayed = true;
        audioEngine.triggerPunchlineDrop();
        crowdEnergyRef.current = Math.min(100, currentRound.crowdEnergy + 16);
      }

      // Silent/Muted fallback advances only after full reading duration completes
      if (!isAudioDrivenRef.current && turnElapsedRef.current >= turnDurationRef.current) {
        advanceTurn();
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [stageActivity, isPaused, vocalPhase, currentRound.crowdEnergy, advanceTurn]);

  // Dance Battle Loop & Controls
  const triggerPlayerDanceMove = useCallback(
    (move: DanceMoveId, label: string) => {
      if (stageActivity !== 'dance' || danceFinishedSummary || isPaused) return;
      const now = performance.now();
      playerDanceMoveRef.current = { move, until: now + 900 };
      const pulse = audioEngine.getBeatPulse();
      const timingQuality = pulse > 0.45 ? 'PERFEITO!' : 'NO RITMO!';
      const pts = pulse > 0.45 ? 140 : 95;
      setDanceCombo((c) => {
        const next = c + 1;
        setPlayerDanceScore((s) => s + pts + next * 15);
        return next;
      });
      setDanceFeedback(`${timingQuality} ${label}`);
      crowdEnergyRef.current = Math.min(100, crowdEnergyRef.current + 6);
      if (pulse > 0.45) {
        audioEngine.playSfx('crowd_ohhh');
      }
    },
    [stageActivity, danceFinishedSummary, isPaused]
  );

  // Update Batalha de Sangue Host round callout on round changes
  useEffect(() => {
    if (stageActivity !== 'battle') return;
    const line =
      hostPresenter.roundCallouts[roundIdx % hostPresenter.roundCallouts.length] ??
      hostPresenter.introCallout;
    setHostCallout(line);
  }, [roundIdx, stageActivity, hostPresenter]);

  // Friday Night Funkin' (FNF) Rhythm Chart Refill & 30Hz Note Scroll + Auto-Miss Sweep
  useEffect(() => {
    if (!fnfEnabled || stageActivity !== 'battle' || isPaused) return;
    const nowStart = performance.now();
    setFnfState((prev) => {
      const hasUpcoming = prev.notes.some((n) => !n.judged && n.targetTimeMs > nowStart - 200);
      if (hasUpcoming) return prev;
      return {
        ...prev,
        notes: generateRhythmChart(nowStart, beatDef.bpm, 22000, roundIdx + 1),
      };
    });

    const interval = window.setInterval(() => {
      const now = performance.now();
      setFnfClockMs(now);
      setFnfState((prev) => {
        const swept = sweepMissedRhythmNotes(prev, now);
        let nextState = swept.state;
        // Refill chart seamlessly when all notes have passed
        const remaining = nextState.notes.filter((n) => !n.judged && n.targetTimeMs > now - 300);
        if (remaining.length < 3) {
          nextState = {
            ...nextState,
            notes: [
              ...nextState.notes.slice(-6),
              ...generateRhythmChart(now + 400, beatDef.bpm, 18000, Math.floor(now) % 97),
            ],
          };
        }
        return nextState;
      });
    }, 33);

    return () => window.clearInterval(interval);
  }, [fnfEnabled, stageActivity, isPaused, beatDef.bpm, roundIdx]);

  const triggerFnfLane = useCallback(
    (lane: RhythmLane) => {
      if (!fnfEnabled || stageActivity !== 'battle' || isPaused) return;
      const now = performance.now();
      setFnfFlashLane(lane);
      window.setTimeout(() => setFnfFlashLane((cur) => (cur === lane ? null : cur)), 140);

      setFnfState((prev) => {
        const res = evaluateRhythmHit(prev, lane, now);
        audioEngine.playFnfNoteSynth(lane, res.grade);
        fnfPoseRef.current = {
          pose: res.state.lastPose,
          until: now + 380,
        };
        setHypeBalance((hb) => Math.max(12, Math.min(88, hb + res.hypeDelta)));
        if (res.grade === 'perfect') {
          crowdEnergyRef.current = Math.min(100, crowdEnergyRef.current + 3);
        }
        return res.state;
      });
    },
    [fnfEnabled, stageActivity, isPaused]
  );

  const handleHostHypeShout = useCallback(() => {
    const chants = hostPresenter.hypeChants;
    const picked = chants[Math.floor(Math.random() * chants.length)] ?? 'FAZ BARULHO!';
    setHostCallout(`${picked} — ${hostPresenter.name.toUpperCase()} LEVANTA A PLATEIA!`);
    setCrowdChant(picked);
    crowdEnergyRef.current = Math.min(100, crowdEnergyRef.current + 12);
    setHypeBalance((prev) => Math.min(88, prev + 4));
    audioEngine.playSfx('horn');
    audioEngine.playSfx('crowd_ohhh');
  }, [hostPresenter]);

  // beRap / Mad Verse City Live Freestyle Punchline Drop
  const handleDropFreestyle = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const text = freestyleInput.trim();
      if (text.length < 4) return;
      setFreestyleBanner(text);
      setFreestyleInput('');
      setCrowdChant('IMPROVISO INSANO!');
      setHostCallout(`FREESTYLE AO VIVO! "${text.slice(0, 52)}" — A RODA EXPLODIU!`);
      crowdEnergyRef.current = 100;
      qualityRef.current = {
        rhymeDensity: 9.4,
        multisyllabicScore: 9.1,
        punchlineImpact: 9.7,
        overallQuality: 9.4,
      };
      setHypeBalance((prev) => Math.min(88, prev + 10));
      fnfPoseRef.current = { pose: 'up', until: performance.now() + 900 };
      audioEngine.playSfx('crowd_ohhh');
      audioEngine.playSfx('punch');
      window.setTimeout(() => {
        setFreestyleBanner((cur) => (cur === text ? null : cur));
      }, 6500);
    },
    [freestyleInput]
  );

  const handleToggleVoiceDictation = useCallback(() => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void } }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; interimResults: boolean; onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void } }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setHostCallout('Microfone nativo indisponível neste navegador — digite sua rima abaixo!');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = 'pt-BR';
      rec.interimResults = false;
      setIsListeningMic(true);
      rec.onresult = (ev) => {
        const transcript = ev.results[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setFreestyleInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onend = () => setIsListeningMic(false);
      rec.onerror = () => setIsListeningMic(false);
      rec.start();
    } catch {
      setIsListeningMic(false);
    }
  }, []);

  // Keyboard shortcuts (H collapse dock, WASD/Arrows for FNF rhythm OR Dance Battle!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((c) => !c);
        return;
      }
      if (stageActivity === 'battle' && fnfEnabled && !isPaused) {
        if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') {
          e.preventDefault();
          triggerFnfLane(0);
          return;
        }
        if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') {
          e.preventDefault();
          triggerFnfLane(1);
          return;
        }
        if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') {
          e.preventDefault();
          triggerFnfLane(2);
          return;
        }
        if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') {
          e.preventDefault();
          triggerFnfLane(3);
          return;
        }
      }
      if (stageActivity === 'dance' && !danceFinishedSummary) {
        if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft' || e.key === '1') {
          triggerPlayerDanceMove('toprock', 'Toprock Lateral');
        } else if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp' || e.key === '2') {
          triggerPlayerDanceMove('spin', 'Giro 360°');
        } else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown' || e.key === '3') {
          triggerPlayerDanceMove('freeze', 'Freeze Clássico');
        } else if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight' || e.key === '4') {
          triggerPlayerDanceMove('slide', 'Slide / Moonwalk');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stageActivity, fnfEnabled, isPaused, danceFinishedSummary, triggerFnfLane, triggerPlayerDanceMove]);

  // Dance Battle Timer & Rival Auto-Choreography
  useEffect(() => {
    if (stageActivity !== 'dance' || isPaused || danceFinishedSummary) return;

    const moves: DanceMoveId[] = ['toprock', 'spin', 'freeze', 'slide'];
    const timer = window.setInterval(() => {
      setDanceTimeLeft((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
      // Rival dances rhythmically every second
      const chosen = moves[Math.floor(Math.random() * moves.length)];
      rivalDanceMoveRef.current = { move: chosen, until: performance.now() + 950 };
      setRivalDanceScore((s) => s + 75 + Math.floor(Math.random() * 45));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [stageActivity, isPaused, danceFinishedSummary]);

  const finishDanceBattle = useCallback(async () => {
    if (danceFinishedSummary) return;
    const won = playerDanceScore >= rivalDanceScore;
    const fame = won ? 65 : 25;
    const coins = won ? 450 : 150;
    setDanceFinishedSummary({ won, fame, coins });
    audioEngine.playSfx('victory');
    await onDanceFinished(fame, coins);
  }, [danceFinishedSummary, playerDanceScore, rivalDanceScore, onDanceFinished]);

  useEffect(() => {
    if (stageActivity === 'dance' && danceTimeLeft === 0 && !danceFinishedSummary) {
      finishDanceBattle();
    }
  }, [stageActivity, danceTimeLeft, danceFinishedSummary, finishDanceBattle]);

  const startDanceShowdown = () => {
    setStageActivity('dance');
    setDanceTimeLeft(DANCE_DURATION_SEC);
    setPlayerDanceScore(0);
    setRivalDanceScore(0);
    setDanceCombo(0);
    setDanceFinishedSummary(null);
    setIsPaused(false);
    crowdEnergyRef.current = 88;
    audioEngine.playSfx('horn');
  };

  const officialVerdict = useMemo(() => computeOfficialVerdict(battle.judges), [battle.judges]);

  return (
    <div className="relative w-full h-[calc(100vh-57px)] min-h-[620px] bg-[#0E0E11] overflow-hidden select-none">
      {/* Full-Viewport 3D Virtual Stage */}
      <Stage3DViewport
        venue={venue}
        player={battle.player}
        rival={battle.rival}
        mode={battle.mode}
        stageActivity={stageActivity}
        activeSide={turnSide}
        activeAnim={currentTurn?.mcAnimation ?? 'hype'}
        opponentAnim={currentTurn?.opponentReaction ?? 'scoff'}
        cameraPreset={cameraPreset}
        lipSyncRef={lipSyncRef}
        qualityRef={qualityRef}
        crowdEnergyRef={crowdEnergyRef}
        playerDanceMoveRef={playerDanceMoveRef}
        rivalDanceMoveRef={rivalDanceMoveRef}
        fnfPoseRef={fnfPoseRef}
        onJudgesLiveUpdate={setLiveJudges}
        paused={isPaused}
      />

      {/* TOP HUD STRIP (Pointer-events-none wrapper, solid rgba surfaces, zero backdrop-blur) */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 z-10 p-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Top-Left: Venue & Round/Activity Status */}
          <div className="pointer-events-auto bg-[#111116]/92 border border-white/12 rounded-md px-4 py-2 flex items-center gap-4">
            <div>
              <div className="text-[11px] font-mono text-[#E5A93B] uppercase tracking-wider">
                {stageActivity === 'dance'
                  ? 'Batalha de Dança 3D'
                  : battle.mode === 'beatbox'
                  ? `Beatbox · Round ${roundIdx + 1}/5`
                  : `Rap · Round ${roundIdx + 1}/5`}
              </div>
              <div className="font-display text-xl font-bold text-[#F4F2EC] leading-none mt-0.5">
                {venue.name} · {venue.cityCountry}
              </div>
            </div>
            <div className="hidden sm:block h-8 w-px bg-white/12" />
            <div className="hidden sm:block text-xs text-[#B8B4A8] max-w-[260px] truncate">
              {stageActivity === 'dance'
                ? `Som: ${selectedDanceTrack?.title ?? 'Batida Livre'} (${selectedDanceTrack?.artistName ?? 'DJ'})`
                : currentRound.roundTitle}
            </div>
          </div>

          {/* Top-Center: Hype / Dance Scoreboard */}
          {stageActivity === 'battle' && (
            <div className="bg-[#111116]/92 border border-white/12 rounded-md px-4 py-2 min-w-[280px] flex-1 max-w-md">
              <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
                <span className={turnSide === 'player' ? 'text-[#E5A93B]' : 'text-[#D0CCC0]'}>
                  {battle.player.name}
                </span>
                <span className="font-mono text-[11px] text-[#E5A93B] flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5" /> Público: {crowdChant}
                </span>
                <span className={turnSide === 'rival' ? 'text-[#DC3838]' : 'text-[#D0CCC0]'}>
                  {battle.rival.name}
                </span>
              </div>
              <div className="h-2 w-full bg-[#24242E] rounded-full overflow-hidden flex">
                <div
                  className="h-full bg-[#E5A93B] transition-transform duration-300 origin-left"
                  style={{ width: `${hypeBalance}%` }}
                />
                <div
                  className="h-full bg-[#DC3838] flex-1"
                />
              </div>
            </div>
          )}

          {stageActivity === 'dance' && (
            <div className="bg-[#111116]/92 border border-white/12 rounded-md px-5 py-2 flex items-center gap-6 font-mono tabular-nums">
              <div>
                <div className="text-[10px] text-[#E5A93B] uppercase">{battle.player.name}</div>
                <div className="text-xl font-bold text-[#F4F2EC]">{playerDanceScore}</div>
              </div>
              <div className="text-center">
                <div className="text-[10px] text-[#9E9A8F] uppercase">Tempo</div>
                <div className="text-xl font-bold text-[#E5A93B]">{danceTimeLeft}s</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-[#DC3838] uppercase">{battle.rival.name}</div>
                <div className="text-xl font-bold text-[#F4F2EC]">{rivalDanceScore}</div>
              </div>
            </div>
          )}

          {/* Top-Right: Exit & Quick Mute */}
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !isMuted;
                setIsMuted(next);
                audioEngine.setMuted(next);
              }}
              aria-label={isMuted ? 'Ativar áudio' : 'Silenciar áudio'}
              className="w-9 h-9 rounded-md bg-[#111116]/92 border border-white/12 text-[#F4F2EC] flex items-center justify-center hover:border-[#E5A93B] cursor-pointer"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                audioEngine.stopAll();
                onExitToArena();
              }}
              className="px-3.5 h-9 rounded-md bg-[#111116]/92 border border-white/12 text-xs font-medium text-[#D8D4C9] hover:text-white hover:border-white/30 cursor-pointer whitespace-nowrap"
            >
              Sair do Palco
            </button>
          </div>
        </div>

        {/* Batalha de Sangue Host Broadcast + Live 4-Judge Real-Time Reaction Strip */}
        {stageActivity === 'battle' && (
          <div className="flex flex-col items-center gap-1.5">
            <div className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-1 rounded bg-[#111116]/90 border border-white/12 text-[11px] max-w-[min(780px,92vw)]">
              <span
                className="font-mono font-bold uppercase whitespace-nowrap shrink-0"
                style={{ color: hostPresenter.accentColor }}
              >
                {hostPresenter.name}
              </span>
              <span className="text-[#6F6C64]" aria-hidden="true">|</span>
              <span className="text-[#E8E4DA] truncate">{hostCallout}</span>
              <button
                type="button"
                onClick={handleHostHypeShout}
                className="ml-1 px-2 py-0.5 rounded bg-[#282216] border border-[#E5A93B]/60 text-[#E5A93B] hover:bg-[#E5A93B] hover:text-[#111114] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Megaphone className="w-3 h-3" /> Hype
              </button>
            </div>

            {liveJudges.length === 4 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {JUDGES.map((j, idx) => {
                  const pose = liveJudges[idx];
                  const isHigh = pose?.state === 'standing_ovation' || pose?.state === 'mind_blown';
                  return (
                    <div
                      key={j.id}
                      className={`px-3 py-1 rounded bg-[#111116]/88 border text-[11px] flex items-center gap-2 ${
                        isHigh ? 'border-[#E5A93B] text-[#F4F2EC]' : 'border-white/10 text-[#B8B4A8]'
                      }`}
                    >
                      <span className="font-semibold text-[#F4F2EC]">{j.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className={isHigh ? 'text-[#E5A93B] font-semibold' : 'text-[#A5A196]'}>
                        {pose?.reactionLabel ?? 'Observando'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* FRIDAY NIGHT FUNKIN' (FNF) 4-LANE RHYTHM DUEL OVERLAY (Right Edge, Non-Blocking) */}
      {stageActivity === 'battle' && fnfEnabled && (
        <aside
          aria-label="Duelo Rítmico Friday Night Funkin"
          className="absolute right-4 top-[138px] z-20 w-[204px] bg-[#101016]/94 border border-[#E5A93B]/45 rounded-lg p-2.5 shadow-2xl space-y-2"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-display font-bold tracking-wide text-[#E5A93B] uppercase">
              Ritmo FNF
            </span>
            <span className="font-mono text-[#F4F2EC] tabular-nums">
              {fnfState.combo}x · {computeRhythmAccuracy(fnfState)}%
            </span>
          </div>

          {/* 4 Vertical Arrow Lanes with Top Receptor Bar */}
          <div className="relative h-[200px] bg-[#09090D] border border-white/10 rounded overflow-hidden">
            {/* Receptor Hit Line */}
            <div className="absolute top-[16px] left-0 right-0 h-[32px] border-y border-[#E5A93B]/35 bg-[#E5A93B]/5 pointer-events-none" />

            <div className="grid grid-cols-4 h-full">
              {LANE_META.map((meta) => {
                const isFlashing = fnfFlashLane === meta.lane;
                const laneNotes = fnfState.notes.filter(
                  (n) =>
                    n.lane === meta.lane &&
                    !n.judged &&
                    n.targetTimeMs - fnfClockMs > -180 &&
                    n.targetTimeMs - fnfClockMs < 1450
                );
                return (
                  <div key={meta.lane} className="relative border-r last:border-r-0 border-white/5">
                    {/* Clickable Top Receptor Pad */}
                    <button
                      type="button"
                      onClick={() => triggerFnfLane(meta.lane)}
                      aria-label={`Seta FNF ${meta.keyHint}`}
                      className="absolute top-[16px] left-1/2 -translate-x-1/2 w-9 h-8 rounded border flex items-center justify-center text-sm font-bold transition-transform cursor-pointer z-10"
                      style={{
                        borderColor: isFlashing ? '#FFFFFF' : meta.color,
                        backgroundColor: isFlashing ? meta.color : '#161620',
                        color: isFlashing ? '#0B0B10' : meta.color,
                        transform: isFlashing ? 'scale(1.12)' : 'scale(1)',
                      }}
                    >
                      {meta.arrow}
                    </button>

                    {/* Rising BPM-Synced Notes */}
                    {laneNotes.map((note) => {
                      const deltaMs = note.targetTimeMs - fnfClockMs;
                      // 0ms -> top 18px (inside receptor); 1400ms -> bottom 178px
                      const topPx = 18 + (deltaMs / 1400) * 160;
                      return (
                        <div
                          key={note.id}
                          className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-8 h-7 rounded flex items-center justify-center text-xs font-extrabold text-[#0B0B10] shadow"
                          style={{
                            top: `${Math.max(4, Math.min(182, topPx))}px`,
                            backgroundColor: meta.color,
                          }}
                        >
                          {meta.arrow}
                        </div>
                      );
                    })}

                    <div className="absolute bottom-1 left-0 right-0 text-center text-[9px] font-mono text-[#7E7B72]">
                      {meta.keyHint}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono">
            <span
              className={
                fnfState.lastGrade === 'perfect'
                  ? 'text-[#3FD982] font-bold'
                  : fnfState.lastGrade === 'good'
                  ? 'text-[#E5A93B] font-bold'
                  : fnfState.lastGrade === 'miss'
                  ? 'text-[#DC3838] font-bold'
                  : 'text-[#9E9A8F]'
              }
            >
              {fnfState.lastGrade === 'perfect'
                ? 'PERFEITO!'
                : fnfState.lastGrade === 'good'
                ? 'BOM!'
                : fnfState.lastGrade === 'miss'
                ? 'ERROU!'
                : 'A S W D / Setas'}
            </span>
            <span className="text-[#D8D4C9] tabular-nums">{fnfState.score} pts</span>
          </div>
        </aside>
      )}

      {/* UNIFIED COLLAPSIBLE BOTTOM DOCK (Lyrics + Playback / Dance Controls) */}
      {stageActivity !== 'verdict' && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 z-20 w-[min(1040px,96vw)] transition-transform duration-200 ${
            dockCollapsed ? 'bottom-0 translate-y-[calc(100%-34px)]' : 'bottom-3'
          }`}
        >
          {/* Collapse / Expand Handle */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="px-4 py-1 bg-[#14141B]/95 border border-b-0 border-white/15 rounded-t-md text-[11px] font-medium text-[#B8B4A8] hover:text-white flex items-center gap-1.5 cursor-pointer"
            >
              {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {dockCollapsed ? 'Mostrar Controles (H)' : 'Ocultar Controles (H)'}
            </button>
          </div>

          {/* Dock Body */}
          <div className="bg-[#121218]/95 border border-white/15 rounded-lg p-4 space-y-3 shadow-2xl">
            {stageActivity === 'battle' && currentTurn && (
              <>
                {/* BattleVerso-Style Dual Live Audio Waveform Duel Strip */}
                <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 pb-2.5 border-b border-white/10">
                  {/* Player Waveform */}
                  <div className="md:col-span-5 flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-10 h-11 rounded overflow-hidden border shrink-0 bg-[#0B0B10] ${
                        turnSide === 'player' ? 'border-[#E5A93B]' : 'border-white/15 opacity-70'
                      }`}
                    >
                      <img
                        src={HD_AVATAR_ART[battle.player.avatarSpecies || 'humano'].imageUrl}
                        alt={battle.player.name}
                        referrerPolicy="no-referrer"
                        style={
                          HD_AVATAR_ART[battle.player.avatarSpecies || 'humano'].cssFilter
                            ? { filter: HD_AVATAR_ART[battle.player.avatarSpecies || 'humano'].cssFilter }
                            : undefined
                        }
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-semibold text-[#E5A93B] truncate">{battle.player.name}</span>
                        <span className="font-mono text-[#9E9A8F]">
                          {turnSide === 'player' ? 'NO MIC' : 'OUVINDO'}
                        </span>
                      </div>
                      <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                        {Array.from({ length: 18 }).map((_, i) => {
                          const live = turnSide === 'player' && !isPaused;
                          const energy = live ? Math.max(0.22, audioEngine.getVocalEnergy(), audioEngine.getBeatPulse() * 0.7) : 0.14;
                          const pct = Math.min(
                            100,
                            Math.round((0.18 + Math.abs(Math.sin(waveTick * 0.65 + i * 0.7)) * energy * 1.15) * 100)
                          );
                          return (
                            <span
                              key={i}
                              className={`flex-1 rounded-xs transition-all duration-100 ${
                                live ? 'bg-[#E5A93B]' : 'bg-white/15'
                              }`}
                              style={{ height: `${Math.max(18, pct)}%` }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Center VS / Acapella / 3-Word Challenge Tracker */}
                  <div className="md:col-span-2 flex flex-col items-center justify-center text-center">
                    {isCurrentRoundAcapella ? (
                      <span className="text-[11px] font-mono font-bold text-[#E5A93B] uppercase">
                        R5 ACAPELLA
                      </span>
                    ) : (
                      <span className="font-display text-lg font-extrabold tracking-widest text-[#F4F2EC]">
                        VS
                      </span>
                    )}
                    {battle.challengeWords && battle.challengeWords.length > 0 && (
                      <div className="flex flex-wrap justify-center gap-1 text-[10px] font-mono mt-0.5">
                        {battle.challengeWords.map((w) => {
                          const hit = matchedChallengeWords.includes(w);
                          return (
                            <span key={w} className={hit ? 'text-[#E5A93B] font-bold' : 'text-[#7E7B72]'}>
                              {hit ? `✓${w}` : w}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Rival Waveform */}
                  <div className="md:col-span-5 flex items-center gap-2.5 min-w-0">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-mono text-[#9E9A8F]">
                          {turnSide === 'rival' ? 'NO MIC' : 'OUVINDO'}
                        </span>
                        <span className="font-semibold text-[#DC3838] truncate">{battle.rival.name}</span>
                      </div>
                      <div className="flex items-end gap-0.5 h-5" aria-hidden="true">
                        {Array.from({ length: 18 }).map((_, i) => {
                          const live = turnSide === 'rival' && !isPaused;
                          const energy = live ? Math.max(0.22, audioEngine.getVocalEnergy(), audioEngine.getBeatPulse() * 0.7) : 0.14;
                          const pct = Math.min(
                            100,
                            Math.round((0.18 + Math.abs(Math.sin(waveTick * 0.65 + i * 0.7 + 1.4)) * energy * 1.15) * 100)
                          );
                          return (
                            <span
                              key={i}
                              className={`flex-1 rounded-xs transition-all duration-100 ${
                                live ? 'bg-[#DC3838]' : 'bg-white/15'
                              }`}
                              style={{ height: `${Math.max(18, pct)}%` }}
                            />
                          );
                        })}
                      </div>
                    </div>
                    <div
                      className={`w-10 h-11 rounded overflow-hidden border shrink-0 bg-[#0B0B10] ${
                        turnSide === 'rival' ? 'border-[#DC3838]' : 'border-white/15 opacity-70'
                      }`}
                    >
                      <img
                        src={HD_AVATAR_ART[battle.rival.avatarSpecies || 'humano'].imageUrl}
                        alt={battle.rival.name}
                        referrerPolicy="no-referrer"
                        style={
                          HD_AVATAR_ART[battle.rival.avatarSpecies || 'humano'].cssFilter
                            ? { filter: HD_AVATAR_ART[battle.rival.avatarSpecies || 'humano'].cssFilter }
                            : undefined
                        }
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                  </div>
                </div>

                {/* Synced Lip-Sync Lyric Teleprompter + Live Crowd Star Voting */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-3 border-b border-white/10">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-display text-base font-bold tracking-wide ${
                          turnSide === 'player' ? 'text-[#E5A93B]' : 'text-[#DC3838]'
                        }`}
                      >
                        {currentTurn.mcName} no Microfone
                      </span>
                      <span className="text-[#7E7B72]">·</span>
                      <span className="text-[#A5A196]">{currentTurn.deliveryStyle}</span>
                      {currentTurn.beatboxNotation && (
                        <>
                          <span className="text-[#7E7B72]">·</span>
                          <span className="font-mono text-[#E5A93B]">{currentTurn.beatboxNotation}</span>
                        </>
                      )}
                    </div>
                    {freestyleBanner && (
                      <div className="px-3 py-1.5 rounded bg-[#282216] border border-[#E5A93B] text-xs text-[#F4F2EC] font-semibold">
                        <span className="text-[#E5A93B] font-mono mr-2">[FREESTYLE AO VIVO]</span>
                        {freestyleBanner}
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
                      {currentTurn.bars.map((bar, idx) => (
                        <p
                          key={idx}
                          className={`text-sm leading-snug transition-colors ${
                            idx === activeBarIndex
                              ? 'text-[#F4F2EC] font-semibold'
                              : idx < activeBarIndex
                              ? 'text-[#8D897E]'
                              : 'text-[#B8B4A8]/70'
                          }`}
                        >
                          {bar}
                        </p>
                      ))}
                    </div>

                    {/* beRap / Mad Verse City Inline Freestyle Punchline Composer */}
                    {freestyleOpen && (
                      <form onSubmit={handleDropFreestyle} className="flex items-center gap-2 pt-2">
                        <input
                          type="text"
                          value={freestyleInput}
                          onChange={(e) => setFreestyleInput(e.target.value)}
                          placeholder="Mande sua rima ao vivo no palco (beRap / Mad Verse)..."
                          className="flex-1 px-3 py-1.5 bg-[#0B0B10] border border-[#E5A93B]/50 rounded text-xs text-[#F4F2EC] placeholder:text-[#6F6C64] focus:outline-none focus:border-[#E5A93B]"
                        />
                        <button
                          type="button"
                          onClick={handleToggleVoiceDictation}
                          aria-label="Falar rima no microfone"
                          className={`px-2.5 py-1.5 rounded border text-xs inline-flex items-center gap-1 cursor-pointer ${
                            isListeningMic
                              ? 'bg-[#DC3838] border-[#DC3838] text-white'
                              : 'bg-[#1B1B24] border-white/15 text-[#D8D4C9] hover:text-white'
                          }`}
                        >
                          <Mic className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded bg-[#E5A93B] text-[#111114] text-xs font-bold inline-flex items-center gap-1 hover:bg-[#EEB850] cursor-pointer whitespace-nowrap"
                        >
                          <Send className="w-3 h-3" /> Dropar Rima
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Interactive BattleVerso Crowd Star Voting */}
                  <div className="bg-[#0E0E13] border border-white/10 rounded-md px-3 py-2 shrink-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="font-semibold text-[#F4F2EC]">Voto da Plateia</span>
                      <span className="font-mono text-[#E5A93B] tabular-nums">
                        {computeCrowdVoteBonus(crowdVote).averageStars.toFixed(1)} ★
                      </span>
                    </div>
                    {(
                      [
                        ['flow', 'Flow'],
                        ['punchline', 'Punch'],
                        ['rhythm', 'Ritmo'],
                      ] as const
                    ).map(([field, label]) => (
                      <div key={field} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#9E9A8F] w-11">{label}</span>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              aria-label={`Avaliar ${label} com ${star} estrelas`}
                              onClick={() => {
                                const nextVote = { ...crowdVote, [field]: star };
                                setCrowdVote(nextVote);
                                setCrowdVoteSubmitted(true);
                                const bonus = computeCrowdVoteBonus(nextVote);
                                crowdEnergyRef.current = Math.max(
                                  55,
                                  Math.min(100, currentRound.crowdEnergy + bonus.hypeDelta)
                                );
                                setHypeBalance((prev) =>
                                  Math.max(
                                    12,
                                    Math.min(88, prev + (turnSide === 'player' ? Math.round(bonus.hypeDelta / 2) : -Math.round(bonus.hypeDelta / 2)))
                                  )
                                );
                                audioEngine.playSfx('crowd_ohhh');
                              }}
                              className="p-0.5 cursor-pointer"
                            >
                              <Star
                                className={`w-3 h-3 ${
                                  star <= crowdVote[field]
                                    ? 'fill-[#E5A93B] text-[#E5A93B]'
                                    : 'text-[#4B4954]'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {crowdVoteSubmitted && (
                      <div className="text-[10px] text-[#E5A93B] font-mono">Voto computado!</div>
                    )}
                  </div>
                </div>

                {/* Consolidated Playback, Round, Camera & Verdict Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsPaused((p) => !p)}
                      className="px-3.5 py-2 bg-[#E5A93B] text-[#111114] font-semibold text-xs rounded flex items-center gap-1.5 hover:bg-[#EEB850] cursor-pointer whitespace-nowrap"
                    >
                      {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      {isPaused ? 'Retomar' : 'Pausar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (turnSide === 'player') {
                          setTurnSide('rival');
                        } else if (roundIdx < battle.rounds.length - 1) {
                          setRoundIdx((r) => r + 1);
                          setTurnSide('player');
                        } else {
                          openVerdict();
                        }
                      }}
                      className="px-3 py-2 bg-[#1E1E27] text-[#F4F2EC] text-xs font-medium rounded border border-white/10 hover:bg-[#2A2A36] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <SkipForward className="w-3.5 h-3.5" /> Próximo Turno
                    </button>

                    {/* Round Pills Selector (Interactive Tabs) */}
                    <div className="hidden sm:flex items-center gap-1 ml-1">
                      {battle.rounds.map((r, idx) => (
                        <button
                          key={r.roundNumber}
                          type="button"
                          onClick={() => {
                            setRoundIdx(idx);
                            setTurnSide('player');
                          }}
                          className={`px-2.5 py-1.5 text-xs font-mono rounded cursor-pointer ${
                            idx === roundIdx
                              ? 'bg-[#2C2518] text-[#E5A93B] border border-[#E5A93B]/60'
                              : 'bg-[#191922] text-[#9E9A8F] hover:text-white'
                          }`}
                        >
                          R{r.roundNumber}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Camera Director Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['auto_director', 'Diretor Auto'],
                        ['wide_stage', 'Palco'],
                        ['player_closeup', 'Meu MC'],
                        ['rival_closeup', 'Rival'],
                        ['judges_panel', '4 Juízes'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setCameraPreset(id)}
                        className={`px-2.5 py-1.5 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                          cameraPreset === id
                            ? 'bg-[#F4F2EC] text-[#111114]'
                            : 'bg-[#1B1B24] text-[#B8B4A8] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}

                    {/* Incredibox 5-Layer Live Stage Mixer */}
                    {(
                      [
                        ['drums', 'Bateria'],
                        ['bass', '808'],
                        ['brass', 'Metais'],
                        ['strings', 'Cordas'],
                        ['beatboxVocals', 'Beatbox'],
                      ] as const
                    ).map(([layerKey, layerLabel]) => (
                      <button
                        key={layerKey}
                        type="button"
                        onClick={() => {
                          const next = { ...orchestraMix, [layerKey]: !orchestraMix[layerKey] };
                          setOrchestraMix(next);
                          audioEngine.setOrchestraMix(next);
                        }}
                        className={`px-2 py-1.5 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                          orchestraMix[layerKey]
                            ? 'bg-[#2C2518] text-[#E5A93B] border border-[#E5A93B]/50'
                            : 'bg-[#1B1B24] text-[#7E7B72]'
                        }`}
                      >
                        {layerLabel}
                      </button>
                    ))}

                    {/* Friday Night Funkin' Rhythm Mode Toggle (starts fresh at 100% accuracy!) */}
                    <button
                      type="button"
                      onClick={() => {
                        setFnfEnabled((prev) => {
                          const next = !prev;
                          if (next) {
                            const now = performance.now();
                            setFnfClockMs(now);
                            setFnfState(
                              createInitialRhythmState(
                                generateRhythmChart(now, beatDef.bpm, 22000, roundIdx + 1)
                              )
                            );
                          }
                          return next;
                        });
                      }}
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        fnfEnabled
                          ? 'bg-[#E5A93B] text-[#111114]'
                          : 'bg-[#1B1B24] text-[#D8D4C9] border border-white/15 hover:border-[#E5A93B]/60'
                      }`}
                    >
                      <Gamepad2 className="w-3.5 h-3.5" /> Ritmo FNF
                    </button>

                    {/* beRap / Mad Verse Live Freestyle Toggle */}
                    <button
                      type="button"
                      onClick={() => setFreestyleOpen((v) => !v)}
                      className={`px-2 py-1.5 text-[11px] font-semibold rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        freestyleOpen
                          ? 'bg-[#3FD982] text-[#0B0B10]'
                          : 'bg-[#1B1B24] text-[#D8D4C9] border border-white/15 hover:border-[#3FD982]/60'
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" /> Improvisar
                    </button>

                    <button
                      type="button"
                      onClick={() => setVoiceEnabled((v) => !v)}
                      className="px-2 py-1.5 text-[11px] font-medium rounded bg-[#1B1B24] text-[#B8B4A8] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      Voz: {voiceEnabled ? 'On' : 'Off'}
                    </button>

                    <button
                      type="button"
                      onClick={openVerdict}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded bg-[#2A1719] border border-[#DC3838]/70 text-[#F8D2D2] hover:bg-[#DC3838] hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <FastForward className="w-3.5 h-3.5" /> Ver 4 Juízes
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Interactive 3D Dance Battle Dock */}
            {stageActivity === 'dance' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-white/10">
                  <div className="flex items-center gap-3">
                    <Music className="w-4 h-4 text-[#E5A93B]" />
                    <div>
                      <div className="text-xs font-semibold text-[#F4F2EC]">
                        {danceFeedback} {danceCombo > 1 ? `· Combo ${danceCombo}x` : ''}
                      </div>
                      <div className="text-[11px] text-[#A5A196]">
                        Público vibrando com as músicas geradas no FlowStream ({beatDef.bpm} BPM)
                      </div>
                    </div>
                  </div>

                  {/* Track Picker from Generated Music Catalog */}
                  <div className="flex items-center gap-2">
                    <label htmlFor="dance-track-select" className="text-xs text-[#9E9A8F]">
                      Música:
                    </label>
                    <select
                      id="dance-track-select"
                      value={selectedTrackId}
                      onChange={(e) => setSelectedTrackId(e.target.value)}
                      className="px-2.5 py-1.5 bg-[#0E0E11] border border-white/15 rounded text-xs text-[#F4F2EC] max-w-[280px]"
                    >
                      {tracks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} — {t.artistName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={finishDanceBattle}
                      className="px-3 py-1.5 text-xs font-medium bg-[#1F1F29] text-[#D8D4C9] rounded hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      Encerrar Dança
                    </button>
                  </div>
                </div>

                {/* 4 Dance Move Buttons */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      ['toprock', 'Toprock Lateral', 'A / ←'],
                      ['spin', 'Giro 360°', 'W / ↑'],
                      ['freeze', 'Freeze Clássico', 'S / ↓'],
                      ['slide', 'Slide Moonwalk', 'D / →'],
                    ] as const
                  ).map(([moveId, label, keyHint]) => (
                    <button
                      key={moveId}
                      type="button"
                      onClick={() => triggerPlayerDanceMove(moveId, label)}
                      className="px-3 py-2.5 rounded-md bg-[#1C1C26] hover:bg-[#E5A93B] hover:text-[#111114] border border-white/12 text-left transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-semibold">{label}</div>
                      <div className="text-[11px] font-mono opacity-75">Tecla {keyHint}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4-JUDGE VERDICT & REWARD MODAL OVERLAY */}
      {stageActivity === 'verdict' && (
        <div className="absolute inset-0 z-30 bg-[#0B0B0F]/88 overflow-y-auto p-6 flex items-start justify-center">
          <div className="w-full max-w-4xl bg-[#15151B] border border-white/15 rounded-lg p-6 md:p-8 space-y-6 my-auto">
            {/* Verdict Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <div className="text-xs font-mono text-[#E5A93B] uppercase tracking-wider">
                  Veredito Oficial dos 4 Juízes · {officialVerdict.decisionLabel}
                </div>
                <h2 className="font-display text-4xl font-extrabold text-[#F4F2EC] mt-1">
                  {officialVerdict.winner === 'player'
                    ? `${battle.player.name} Venceu a Batalha!`
                    : `${battle.rival.name} Levou a Melhor!`}
                </h2>
                <p className="text-sm text-[#A5A196] mt-1">{battle.summaryHeadline}</p>
              </div>

              <div className="flex items-center gap-6 font-mono tabular-nums bg-[#0E0E11] border border-white/10 rounded-md px-5 py-3">
                <div>
                  <div className="text-[11px] text-[#E5A93B]">{battle.player.name}</div>
                  <div className="text-2xl font-bold text-[#F4F2EC]">
                    {officialVerdict.playerAvgScore.toFixed(1)}
                  </div>
                  <div className="text-[11px] text-[#8D897E]">{officialVerdict.playerVotes} votos</div>
                </div>
                <div className="h-10 w-px bg-white/12" />
                <div>
                  <div className="text-[11px] text-[#DC3838]">{battle.rival.name}</div>
                  <div className="text-2xl font-bold text-[#F4F2EC]">
                    {officialVerdict.rivalAvgScore.toFixed(1)}
                  </div>
                  <div className="text-[11px] text-[#8D897E]">{officialVerdict.rivalVotes} votos</div>
                </div>
              </div>
            </div>

            {/* 4 Famous-Rapper-Inspired Judges Detailed Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {battle.judges.map((jv) => {
                const def = JUDGES.find((j) => j.id === jv.judgeId);
                return (
                  <article
                    key={jv.judgeId}
                    className="bg-[#0E0E11] border border-white/10 rounded-md p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded flex items-center justify-center font-display text-lg font-bold shrink-0"
                          style={{
                            backgroundColor: def?.avatarBg ?? '#22222B',
                            color: def?.avatarAccent ?? '#E5A93B',
                          }}
                        >
                          {def?.initials ?? 'JZ'}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F4F2EC] truncate">{jv.judgeName}</div>
                          <div className="text-xs text-[#9E9A8F] truncate">{jv.inspiredBy}</div>
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-xs font-semibold text-[#E5A93B]">
                          Voto: {jv.winnerVote === 'player' ? battle.player.name : battle.rival.name}
                        </div>
                        <div className="text-xs text-[#B8B4A8]">
                          {jv.playerScore.toFixed(1)} × {jv.rivalScore.toFixed(1)}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-[#D8D4C9] leading-relaxed">{jv.reasoning}</p>
                    {jv.favoriteBar && (
                      <p className="text-xs text-[#A5A196] italic pt-1 border-t border-white/8">
                        “{jv.favoriteBar}”
                      </p>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Career Progression Rewards Strip */}
            {reward && (
              <div className="bg-[#1B1914] border border-[#E5A93B]/45 rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Trophy className="w-5 h-5 text-[#E5A93B] shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-[#F4F2EC]">
                      Recompensas de Carreira Recebidas
                      {reward.promotedToTier ? ` · Promovido a ${reward.promotedToTier}!` : ''}
                    </div>
                    <div className="text-xs text-[#C7C2B5]">
                      {reward.newlyUnlockedVenueIds.length > 0
                        ? `Novos palcos desbloqueados (${reward.newlyUnlockedVenueIds.length})!`
                        : 'Continue vencendo para subir no Ranking Global e gravar no Estúdio.'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-5 font-mono text-sm tabular-nums">
                  <span className="text-[#E5A93B] font-semibold">+{reward.fameEarned} Fama</span>
                  <span className="text-[#F4F2EC] font-semibold">+{reward.cashEarned} Moedas</span>
                  <span className="text-[#B8B4A8]">+{reward.followersEarned} Fãs</span>
                </div>
              </div>
            )}

            {/* Post-Battle Actions: Dance Battle with Generated Music + Studio + Rematch */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={startDanceShowdown}
                className="px-5 py-3 bg-[#E5A93B] text-[#111114] font-semibold text-sm rounded-md hover:bg-[#EEB850] flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Music className="w-4 h-4" />
                Batalha de Dança (Com Músicas Geradas)
              </button>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onGoToStudio}
                  className="px-4 py-3 bg-[#1E1E28] text-[#F4F2EC] border border-white/15 font-medium text-sm rounded-md hover:bg-[#292936] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Disc3 className="w-4 h-4" /> Carreira & Estúdio
                </button>
                <button
                  type="button"
                  onClick={onExitToArena}
                  className="px-4 py-3 bg-transparent text-[#D8D4C9] border border-white/15 font-medium text-sm rounded-md hover:text-white cursor-pointer whitespace-nowrap"
                >
                  Nova Batalha
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DANCE BATTLE SUMMARY MODAL */}
      {stageActivity === 'dance' && danceFinishedSummary && (
        <div className="absolute inset-0 z-30 bg-[#0B0B0F]/86 flex items-center justify-center p-6">
          <div className="w-full max-w-lg bg-[#15151B] border border-white/15 rounded-lg p-6 space-y-5">
            <div>
              <div className="text-xs font-mono text-[#E5A93B] uppercase">
                Fim da Batalha de Dança · {selectedDanceTrack?.title}
              </div>
              <h2 className="font-display text-3xl font-bold text-[#F4F2EC] mt-1">
                {danceFinishedSummary.won
                  ? `${battle.player.name} Dominou a Pista!`
                  : `${battle.rival.name} Levou a Dança!`}
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3 font-mono tabular-nums text-center">
              <div className="bg-[#0E0E11] border border-white/10 rounded p-3">
                <div className="text-[11px] text-[#9E9A8F]">Sua Nota</div>
                <div className="text-xl font-bold text-[#E5A93B]">{playerDanceScore}</div>
              </div>
              <div className="bg-[#0E0E11] border border-white/10 rounded p-3">
                <div className="text-[11px] text-[#9E9A8F]">Rival</div>
                <div className="text-xl font-bold text-[#F4F2EC]">{rivalDanceScore}</div>
              </div>
              <div className="bg-[#0E0E11] border border-white/10 rounded p-3">
                <div className="text-[11px] text-[#9E9A8F]">Bônus</div>
                <div className="text-sm font-bold text-[#E5A93B] mt-1">
                  +{danceFinishedSummary.fame} Fama · +{danceFinishedSummary.coins}m
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={startDanceShowdown}
                className="px-4 py-2.5 bg-[#E5A93B] text-[#111114] font-semibold text-sm rounded-md cursor-pointer"
              >
                Dançar Novamente
              </button>
              <button
                type="button"
                onClick={onExitToArena}
                className="px-4 py-2.5 bg-[#1F1F29] text-[#F4F2EC] text-sm font-medium rounded-md cursor-pointer"
              >
                Voltar à Arena
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
