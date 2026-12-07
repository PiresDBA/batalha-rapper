import { useState } from 'react';
import { Flame, Lock, Mic2, Play, Shuffle, Square, Swords, Unlock, Volume2 } from 'lucide-react';
import {
  ACCESSORY_OPTIONS,
  AVATAR_SPECIES_OPTIONS,
  BEAT_STYLES,
  ETHNICITY_OPTIONS,
  GENDER_OPTIONS,
  HAIR_OPTIONS,
  HD_AVATAR_ART,
  HOST_PRESENTERS,
  OPEN_CHALLENGES,
  OUTFIT_OPTIONS,
  PROMPT_STARTERS,
  RIVAL_PRESETS,
  THREE_WORD_PACKS,
  VENUES,
  VOICE_PROFILES,
} from '../data/catalog';
import { audioEngine, type OrchestraMix } from '../audio/beatEngine';
import { canUnlockVenue, computeChampionStats, validateBattlePrompt } from '../game/rules';
import type {
  BattleMode,
  BeatStyleId,
  CareerProfile,
  CharacterConfig,
  HostPresenterId,
  OpenChallengeItem,
  VenueDefinition,
} from '../types/game';

interface ArenaSetupViewProps {
  profile: CareerProfile;
  onUpdateCharacter: (char: CharacterConfig, mcName: string, country: string) => void;
  onUnlockVenue: (venueId: string) => Promise<void>;
  onStartBattle: (config: {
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
  }) => Promise<void>;
  isGenerating: boolean;
  apiError: string | null;
}

export function ArenaSetupView({
  profile,
  onUpdateCharacter,
  onUnlockVenue,
  onStartBattle,
  isGenerating,
  apiError,
}: ArenaSetupViewProps) {
  const [topic, setTopic] = useState('');
  const [details, setDetails] = useState('');
  const [mode, setMode] = useState<BattleMode>('rap');
  const [beatStyle, setBeatStyle] = useState<BeatStyleId>('boom_bap');
  const [venueId, setVenueId] = useState<string>(profile.unlockedVenueIds[0] || 'rua_beco_sp');
  const [rivalIndex, setRivalIndex] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [previewingBeat, setPreviewingBeat] = useState<BeatStyleId | null>(null);
  const [unlockingVenueId, setUnlockingVenueId] = useState<string | null>(null);
  const [orchestraMix, setOrchestraMix] = useState<OrchestraMix>(() => audioEngine.getOrchestraMix());
  const [useThreeWords, setUseThreeWords] = useState(false);
  const [wordPackIndex, setWordPackIndex] = useState(0);
  const [finalRoundAcapella, setFinalRoundAcapella] = useState(true);
  const [hostPresenterId, setHostPresenterId] = useState<HostPresenterId>('mc_comando');

  const [playerChar, setPlayerChar] = useState<CharacterConfig>({
    ...profile.character,
    avatarSpecies: profile.character.avatarSpecies || 'humano',
  });
  const [mcName, setMcName] = useState(profile.mcName);
  const [country, setCountry] = useState(profile.country);

  const activeWordPack = THREE_WORD_PACKS[wordPackIndex % THREE_WORD_PACKS.length];
  const champStats = computeChampionStats(profile);

  const toggleInstrument = (key: keyof OrchestraMix) => {
    const next = { ...orchestraMix, [key]: !orchestraMix[key] };
    setOrchestraMix(next);
    audioEngine.setOrchestraMix(next);
  };

  const selectedRival = RIVAL_PRESETS[rivalIndex] ?? RIVAL_PRESETS[0];
  const selectedVenue: VenueDefinition = VENUES.find((v) => v.id === venueId) ?? VENUES[0];

  const handleCharPatch = (patch: Partial<CharacterConfig>) => {
    const updated = { ...playerChar, ...patch, name: mcName };
    setPlayerChar(updated);
    onUpdateCharacter(updated, mcName, country);
  };

  const handleToggleBeatPreview = (id: BeatStyleId) => {
    if (previewingBeat === id) {
      audioEngine.stopBeat();
      setPreviewingBeat(null);
    } else {
      audioEngine.setMuted(false);
      audioEngine.startBeat(id);
      setPreviewingBeat(id);
    }
  };

  const handleUnlockClick = async (venue: VenueDefinition) => {
    setUnlockingVenueId(venue.id);
    setFormError(null);
    try {
      await onUnlockVenue(venue.id);
      setVenueId(venue.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível desbloquear este palco.');
    } finally {
      setUnlockingVenueId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateBattlePrompt(topic, details);
    if (!check.valid) {
      setFormError(check.error ?? 'Preencha o assunto da batalha.');
      return;
    }

    if (!profile.unlockedVenueIds.includes(venueId)) {
      setFormError('Desbloqueie este palco com Fama ou Moedas antes de batalhar nele.');
      return;
    }

    setFormError(null);
    audioEngine.stopBeat();
    setPreviewingBeat(null);

    const finalPlayer: CharacterConfig = {
      ...playerChar,
      name: mcName.trim() || 'MC Kairo',
      stageTag: (mcName.trim() || 'KAIRO').replace(/^MC\s+/i, '').slice(0, 8).toUpperCase(),
    };

    await onStartBattle({
      topic: topic.trim(),
      details: details.trim(),
      mode,
      venueId,
      beatStyle: mode === 'beatbox' && beatStyle !== 'beatbox_acapella' ? beatStyle : beatStyle,
      hostPresenterId,
      challengeWords: useThreeWords ? [...activeWordPack] : undefined,
      finalRoundAcapella,
      player: finalPlayer,
      rival: selectedRival,
    });
  };

  const handleAcceptOpenChallenge = async (ch: OpenChallengeItem) => {
    setFormError(null);
    audioEngine.stopBeat();
    setPreviewingBeat(null);
    const rival = RIVAL_PRESETS[ch.rivalIndex] ?? RIVAL_PRESETS[0];
    const safeVenueId = profile.unlockedVenueIds.includes(ch.venueId)
      ? ch.venueId
      : profile.unlockedVenueIds[0] || 'rua_beco_sp';
    const finalPlayer: CharacterConfig = {
      ...playerChar,
      name: mcName.trim() || 'MC Kairo',
      stageTag: (mcName.trim() || 'KAIRO').replace(/^MC\s+/i, '').slice(0, 8).toUpperCase(),
    };
    await onStartBattle({
      topic: ch.topic,
      details: ch.details,
      mode: ch.mode,
      venueId: safeVenueId,
      beatStyle: ch.beatStyle,
      hostPresenterId,
      challengeWords: ch.challengeWords,
      finalRoundAcapella: ch.finalRoundAcapella,
      player: finalPlayer,
      rival,
    });
  };

  const playerArt = HD_AVATAR_ART[playerChar.avatarSpecies || 'humano'];
  const rivalArt = HD_AVATAR_ART[selectedRival.avatarSpecies || 'humano'];
  const playerVoiceName =
    VOICE_PROFILES.find((v) => v.id === playerChar.voiceProfile)?.name ?? 'Grave Imponente';
  const rivalVoiceName =
    VOICE_PROFILES.find((v) => v.id === selectedRival.voiceProfile)?.name ?? 'Agressiva Speedflow';

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-7 space-y-9">
      {/* Arena Champion VS Matchup Header (100 Battles + BattleVerso Inspired) */}
      <section className="bg-[#14141B] border border-white/10 rounded-lg overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 px-5 py-4">
          {/* Player MC Card */}
          <div className="md:col-span-5 flex items-center gap-4 min-w-0">
            <div className="w-20 h-24 rounded-md overflow-hidden border border-[#E5A93B]/60 bg-[#0B0B10] shrink-0">
              <img
                src={playerArt.imageUrl}
                alt={mcName || 'Seu MC'}
                referrerPolicy="no-referrer"
                style={playerArt.cssFilter ? { filter: playerArt.cssFilter } : undefined}
                className="w-full h-full object-cover object-top"
              />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-[#E5A93B] uppercase tracking-wider">
                Seu MC · {AVATAR_SPECIES_OPTIONS.find((s) => s.id === (playerChar.avatarSpecies || 'humano'))?.label}
              </div>
              <div className="font-display text-2xl font-bold text-[#F4F2EC] truncate">
                {mcName || 'MC Kairo'}
              </div>
              <div className="text-xs text-[#9E9A8F] truncate mt-0.5">{playerVoiceName}</div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#D0CCC0] mt-2 tabular-nums">
                <span>{profile.wins} Vitórias</span>
                <span aria-hidden="true">·</span>
                <span>{champStats.mics} Mics</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#E5A93B] inline-flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5" /> {champStats.fireRating.toFixed(1)} Fire
                </span>
              </div>
            </div>
          </div>

          {/* Center VS Crest */}
          <div className="md:col-span-2 flex flex-col items-center justify-center text-center py-2 border-y md:border-y-0 md:border-x border-white/10">
            <span className="font-display text-4xl font-extrabold tracking-widest text-[#E5A93B] leading-none">
              VS
            </span>
            <span className="text-[11px] font-mono text-[#A5A196] mt-1.5">
              {mode === 'beatbox' ? '5 Rounds Beatbox' : '5 Rounds Rap'}
            </span>
            <span className="text-[11px] text-[#7E7B72] truncate max-w-full px-2 mt-0.5">
              {selectedVenue.name}
            </span>
          </div>

          {/* Rival MC Card */}
          <div className="md:col-span-5 flex items-center justify-end gap-4 min-w-0 text-right">
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-[#DC3838] uppercase tracking-wider">
                Adversário · {AVATAR_SPECIES_OPTIONS.find((s) => s.id === (selectedRival.avatarSpecies || 'humano'))?.label}
              </div>
              <div className="font-display text-2xl font-bold text-[#F4F2EC] truncate">
                {selectedRival.name}
              </div>
              <div className="text-xs text-[#9E9A8F] truncate mt-0.5">{rivalVoiceName}</div>
              <div className="text-xs text-[#A5A196] mt-2">
                {finalRoundAcapella ? 'Round 5 Acapella Ativo' : 'Batida em Todos os Rounds'}
                {useThreeWords ? ` · 3 Palavras: ${activeWordPack.join(' / ')}` : ''}
              </div>
            </div>
            <div className="w-20 h-24 rounded-md overflow-hidden border border-[#DC3838]/60 bg-[#0B0B10] shrink-0">
              <img
                src={rivalArt.imageUrl}
                alt={selectedRival.name}
                referrerPolicy="no-referrer"
                style={rivalArt.cssFilter ? { filter: rivalArt.cssFilter } : undefined}
                className="w-full h-full object-cover object-top"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Open Challenges Feed (BattleVerso + 100 Battles Inspired) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide text-[#F4F2EC]">
              Desafios Abertos na Arena
            </h2>
            <p className="text-xs text-[#9E9A8F]">
              Entre direto em uma batalha já desafiada por rivais com tema, batida e regras prontas.
            </p>
          </div>
          <span className="text-xs font-mono text-[#9E9A8F] tabular-nums">
            {OPEN_CHALLENGES.length} MCs aguardando no palco
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {OPEN_CHALLENGES.map((ch) => {
            const rival = RIVAL_PRESETS[ch.rivalIndex] ?? RIVAL_PRESETS[0];
            const art = HD_AVATAR_ART[rival.avatarSpecies || 'humano'];
            const beatInfo = BEAT_STYLES.find((b) => b.id === ch.beatStyle) ?? BEAT_STYLES[0];
            return (
              <div
                key={ch.id}
                className="bg-[#15151B] border border-white/10 hover:border-[#DC3838]/60 rounded-lg p-3.5 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-14 rounded overflow-hidden border border-white/15 bg-[#0B0B10] shrink-0">
                      <img
                        src={art.imageUrl}
                        alt={rival.name}
                        referrerPolicy="no-referrer"
                        style={art.cssFilter ? { filter: art.cssFilter } : undefined}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F4F2EC] truncate">{rival.name}</div>
                      <div className="text-[11px] font-mono text-[#9E9A8F] tabular-nums">
                        {beatInfo.bpm} BPM · {ch.fireRating.toFixed(1)} Fire
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-[#D5D1C7] leading-relaxed line-clamp-2">
                    {ch.callOutQuote}
                  </p>
                  <div className="text-[11px] text-[#9E9A8F] font-mono">
                    {ch.mode === 'beatbox' ? 'Beatbox' : 'Rap'}
                    {ch.challengeWords ? ` · 3 Palavras` : ''}
                    {ch.finalRoundAcapella ? ` · R5 Acapella` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => handleAcceptOpenChallenge(ch)}
                  className="w-full py-2 px-3 bg-[#DC3838] hover:bg-[#EE4646] disabled:opacity-50 text-white text-xs font-semibold rounded transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Swords className="w-3.5 h-3.5" />
                  Aceitar Desafio
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 1: Battle Prompt & Mode Studio */}
      <form onSubmit={handleSubmit} className="space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 7 cols: Prompt, Mode & Beat Selection */}
          <section className="lg:col-span-7 space-y-6 bg-[#15151B] border border-white/10 rounded-lg p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <h1 className="font-display text-3xl font-bold tracking-wide text-[#F4F2EC]">
                  Configurar Batalha de 5 Rounds
                </h1>
                <p className="text-sm text-[#A5A196] mt-1">
                  Defina o assunto, detalhes, modalidade e estilo musical para o palco 3D.
                </p>
              </div>

              {/* Interactive Battle Mode Switcher */}
              <div className="flex items-center gap-1 p-1 bg-[#0E0E11] border border-white/10 rounded-md" role="tablist" aria-label="Modalidade da batalha">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'rap'}
                  onClick={() => setMode('rap')}
                  className={`px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'rap'
                      ? 'bg-[#E5A93B] text-[#111114]'
                      : 'text-[#B8B4A8] hover:text-white'
                  }`}
                >
                  Batalha de Rap
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'beatbox'}
                  onClick={() => {
                    setMode('beatbox');
                    setBeatStyle('beatbox_acapella');
                  }}
                  className={`px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'beatbox'
                      ? 'bg-[#E5A93B] text-[#111114]'
                      : 'text-[#B8B4A8] hover:text-white'
                  }`}
                >
                  Batalha de Beatbox
                </button>
              </div>
            </div>

            {/* Topic Prompt Field */}
            <div className="space-y-2">
              <label htmlFor="battle-topic" className="block text-sm font-semibold text-[#F4F2EC]">
                Assunto Principal da Batalha
              </label>
              <input
                id="battle-topic"
                type="text"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Ex.: Inteligência artificial contra a criatividade humana no rap de rua"
                className="w-full px-4 py-3 bg-[#0E0E11] border border-white/15 rounded-md text-sm text-[#F4F2EC] placeholder:text-[#6F6C64] focus:outline-none focus:border-[#E5A93B]"
              />
              {/* Quick Prompt Starter Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-[#8D897E]">Sugestões rápidas:</span>
                {PROMPT_STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => {
                      setTopic(starter.topic);
                      setDetails(starter.details);
                      setFormError(null);
                    }}
                    className="px-2.5 py-1 text-xs text-[#D0CCC0] bg-[#1F1F28] hover:bg-[#2A2A36] border border-white/10 rounded transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Extra Prompt Details */}
            <div className="space-y-2">
              <label htmlFor="battle-details" className="block text-sm font-semibold text-[#F4F2EC]">
                Detalhes, Regras ou Referências Extras (Opcional)
              </label>
              <textarea
                id="battle-details"
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Ex.: Citar batalhas de metrô, usar referências de futebol, virar o flow no round 4..."
                className="w-full px-4 py-3 bg-[#0E0E11] border border-white/15 rounded-md text-sm text-[#F4F2EC] placeholder:text-[#6F6C64] focus:outline-none focus:border-[#E5A93B] resize-none"
              />
            </div>

            {/* Special Arena Rules: 3-Word Freestyle (BattleVerso) & Round 5 Acapella (100 Battles) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="bg-[#0E0E11] border border-white/10 rounded-md p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setUseThreeWords((v) => !v)}
                    className={`text-xs font-semibold transition-colors cursor-pointer ${
                      useThreeWords ? 'text-[#E5A93B]' : 'text-[#B8B4A8] hover:text-white'
                    }`}
                  >
                    {useThreeWords ? 'Desafio 3 Palavras: Ativo' : 'Ativar Desafio 3 Palavras'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUseThreeWords(true);
                      setWordPackIndex((i) => (i + 1) % THREE_WORD_PACKS.length);
                    }}
                    className="text-[11px] text-[#9E9A8F] hover:text-[#E5A93B] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Shuffle className="w-3 h-3" /> Sortear
                  </button>
                </div>
                <div className="text-xs font-mono text-[#D5D1C7]">
                  {activeWordPack.join(' · ')}
                </div>
              </div>

              <div className="bg-[#0E0E11] border border-white/10 rounded-md p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F4F2EC]">Round 5 Acapella</span>
                  <button
                    type="button"
                    onClick={() => setFinalRoundAcapella((v) => !v)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer ${
                      finalRoundAcapella
                        ? 'bg-[#E5A93B] text-[#111114]'
                        : 'bg-[#1D1D25] text-[#9E9A8F]'
                    }`}
                  >
                    {finalRoundAcapella ? 'Ativado' : 'Desativado'}
                  </button>
                </div>
                <p className="text-[11px] text-[#8D897E]">
                  Nos 4 primeiros rounds rola a batida; no Round 5 a batida para e só valem a voz e a rima.
                </p>
              </div>
            </div>

            {/* Apresentador / Host da Batalha (Batalha de Sangue Inspired) */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#F4F2EC]">
                  Apresentador / Host da Roda
                </span>
                <span className="text-[11px] font-mono text-[#9E9A8F]">
                  Comanda os rounds & agita a plateia
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {HOST_PRESENTERS.map((host) => {
                  const active = hostPresenterId === host.id;
                  return (
                    <button
                      key={host.id}
                      type="button"
                      onClick={() => setHostPresenterId(host.id)}
                      className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#221F18] border-[#E5A93B]'
                          : 'bg-[#0E0E11] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold text-[#F4F2EC] truncate">{host.name}</div>
                      <div className="text-[10px] text-[#9E9A8F] truncate mt-0.5">{host.title}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Beat & Incredibox 5-Layer Musical Backing Selector */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#F4F2EC]">
                  Estilo de Batida & Mixer Incredibox
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['drums', 'Bateria'],
                      ['bass', '808'],
                      ['brass', 'Metais'],
                      ['strings', 'Cordas'],
                      ['beatboxVocals', 'Beatbox'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleInstrument(key)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                        orchestraMix[key]
                          ? 'bg-[#282216] border-[#E5A93B] text-[#E5A93B]'
                          : 'bg-[#0E0E11] border-white/10 text-[#7E7B72]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {BEAT_STYLES.map((beat) => {
                  const active = beatStyle === beat.id;
                  const playing = previewingBeat === beat.id;
                  return (
                    <div
                      key={beat.id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border transition-colors ${
                        active
                          ? 'bg-[#221F18] border-[#E5A93B]'
                          : 'bg-[#0E0E11] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setBeatStyle(beat.id)}
                        className="text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="text-sm font-semibold text-[#F4F2EC] truncate">
                          {beat.name}
                        </div>
                        <div className="text-xs text-[#9E9A8F] font-mono tabular-nums truncate">
                          {beat.bpm} BPM · {beat.vibe}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={playing ? `Parar prévia de ${beat.name}` : `Ouvir prévia de ${beat.name}`}
                        onClick={() => handleToggleBeatPreview(beat.id)}
                        className={`w-9 h-9 rounded flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          playing
                            ? 'bg-[#DC3838] text-white'
                            : 'bg-[#1D1D25] text-[#D8D4C9] hover:bg-[#2A2A35]'
                        }`}
                      >
                        {playing ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Validation / API Error Alert */}
            {(formError || apiError) && (
              <div
                role="alert"
                className="px-4 py-3 rounded-md bg-[#2D1517] border border-[#DC3838]/60 text-sm text-[#F8C6C6]"
              >
                {formError || apiError}
              </div>
            )}

            {/* Primary Action Button */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/10">
              <div className="text-xs text-[#A5A196]">
                Palco selecionado: <strong className="text-[#F4F2EC]">{selectedVenue.name}</strong> ({selectedVenue.cityCountry}) · Rival:{' '}
                <strong className="text-[#F4F2EC]">{selectedRival.name}</strong>
              </div>
              <button
                type="submit"
                disabled={isGenerating}
                className="px-6 py-3 bg-[#E5A93B] text-[#111114] font-semibold text-sm rounded-md hover:bg-[#EEB850] disabled:opacity-60 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Mic2 className="w-4 h-4" />
                {isGenerating ? 'Gerando 5 Rounds e Palco 3D...' : 'Iniciar Batalha (5 Rounds)'}
              </button>
            </div>
          </section>

          {/* Right 5 cols: Unrestricted Character & Voice Customizer + Rival Picker */}
          <section className="lg:col-span-5 space-y-6 bg-[#15151B] border border-white/10 rounded-lg p-6">
            <div className="border-b border-white/10 pb-4">
              <h2 className="font-display text-2xl font-bold tracking-wide text-[#F4F2EC]">
                Seu MC & Vozes (Sem Restrições)
              </h2>
              <p className="text-xs text-[#A5A196] mt-1">
                Personalize nome, voz, gênero, etnia, visual e escolha quem você vai enfrentar.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mc-name" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  Nome Artístico
                </label>
                <input
                  id="mc-name"
                  type="text"
                  value={mcName}
                  onChange={(e) => {
                    setMcName(e.target.value);
                    onUpdateCharacter({ ...playerChar, name: e.target.value }, e.target.value, country);
                  }}
                  className="w-full px-3 py-2 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
                />
              </div>
              <div>
                <label htmlFor="mc-country" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  País / Origem
                </label>
                <input
                  id="mc-country"
                  type="text"
                  value={country}
                  onChange={(e) => {
                    setCountry(e.target.value);
                    onUpdateCharacter(playerChar, mcName, e.target.value);
                  }}
                  className="w-full px-3 py-2 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
                />
              </div>
            </div>

            {/* Gender & Voice */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="mc-gender" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  Sexo / Gênero
                </label>
                <select
                  id="mc-gender"
                  value={playerChar.gender}
                  onChange={(e) => handleCharPatch({ gender: e.target.value as CharacterConfig['gender'] })}
                  className="w-full px-3 py-2 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
                >
                  {GENDER_OPTIONS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mc-voice" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  Tipo de Voz (IA TTS)
                </label>
                <select
                  id="mc-voice"
                  value={playerChar.voiceProfile}
                  onChange={(e) => handleCharPatch({ voiceProfile: e.target.value as CharacterConfig['voiceProfile'] })}
                  className="w-full px-3 py-2 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
                >
                  {VOICE_PROFILES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Avatar Species / Archetype Selector with HD Portraits */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#B8B4A8]">
                Tipo de Avatar HD (Espécie & Estilo)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {AVATAR_SPECIES_OPTIONS.map((sp) => {
                  const selected = (playerChar.avatarSpecies || 'humano') === sp.id;
                  const art = HD_AVATAR_ART[sp.id];
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() =>
                        handleCharPatch({
                          avatarSpecies: sp.id,
                          skinTone: sp.id === 'humano' ? playerChar.skinTone : sp.defaultSkin,
                          ...(sp.id === 'androgeno' ? { gender: 'androgeno' } : {}),
                        })
                      }
                      className={`flex items-center gap-2 p-1.5 rounded border text-xs text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#221F18] border-[#E5A93B] text-[#F4F2EC]'
                          : 'bg-[#0E0E11] border-white/10 text-[#B8B4A8] hover:border-white/25'
                      }`}
                    >
                      <div className="w-8 h-9 rounded overflow-hidden bg-[#0B0B10] shrink-0 border border-white/10">
                        <img
                          src={art.imageUrl}
                          alt={sp.label}
                          referrerPolicy="no-referrer"
                          style={art.cssFilter ? { filter: art.cssFilter } : undefined}
                          className="w-full h-full object-cover object-top"
                        />
                      </div>
                      <span className="truncate font-medium">{sp.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Ethnicity & Skin Tone */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#B8B4A8]">Raça / Etnia & Tom de Pele</span>
              <div className="grid grid-cols-2 gap-1.5">
                {ETHNICITY_OPTIONS.map((eth) => {
                  const selected = playerChar.ethnicity === eth.id;
                  return (
                    <button
                      key={eth.id}
                      type="button"
                      onClick={() => handleCharPatch({ ethnicity: eth.id, skinTone: eth.skinTone })}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded border text-xs text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#221F18] border-[#E5A93B] text-[#F4F2EC]'
                          : 'bg-[#0E0E11] border-white/10 text-[#B8B4A8] hover:border-white/25'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                        style={{ backgroundColor: eth.skinTone }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{eth.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Hair, Outfit & Accessory */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="mc-hair" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  Cabelo
                </label>
                <select
                  id="mc-hair"
                  value={playerChar.hairStyle}
                  onChange={(e) => handleCharPatch({ hairStyle: e.target.value as CharacterConfig['hairStyle'] })}
                  className="w-full px-2.5 py-2 bg-[#0E0E11] border border-white/15 rounded text-xs text-[#F4F2EC]"
                >
                  {HAIR_OPTIONS.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mc-outfit" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  Visual
                </label>
                <select
                  id="mc-outfit"
                  value={playerChar.outfitStyle}
                  onChange={(e) => {
                    const chosen = OUTFIT_OPTIONS.find((o) => o.id === e.target.value);
                    handleCharPatch({
                      outfitStyle: e.target.value as CharacterConfig['outfitStyle'],
                      outfitColor: chosen?.defaultColor ?? playerChar.outfitColor,
                    });
                  }}
                  className="w-full px-2.5 py-2 bg-[#0E0E11] border border-white/15 rounded text-xs text-[#F4F2EC]"
                >
                  {OUTFIT_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mc-accessory" className="block text-xs font-medium text-[#B8B4A8] mb-1">
                  Acessório
                </label>
                <select
                  id="mc-accessory"
                  value={playerChar.accessory}
                  onChange={(e) => handleCharPatch({ accessory: e.target.value as CharacterConfig['accessory'] })}
                  className="w-full px-2.5 py-2 bg-[#0E0E11] border border-white/15 rounded text-xs text-[#F4F2EC]"
                >
                  {ACCESSORY_OPTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Rival MC Selector with HD Portraits */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <span className="block text-xs font-medium text-[#B8B4A8]">Escolher Adversário no Palco</span>
              <div className="grid grid-cols-1 gap-1.5">
                {RIVAL_PRESETS.map((rival, idx) => {
                  const active = idx === rivalIndex;
                  const voice = VOICE_PROFILES.find((v) => v.id === rival.voiceProfile);
                  const art = HD_AVATAR_ART[rival.avatarSpecies || 'humano'];
                  return (
                    <button
                      key={rival.name}
                      type="button"
                      onClick={() => setRivalIndex(idx)}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#261719] border-[#DC3838] text-[#F4F2EC]'
                          : 'bg-[#0E0E11] border-white/10 text-[#B8B4A8] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-9 rounded overflow-hidden bg-[#0B0B10] shrink-0 border border-white/10">
                          <img
                            src={art.imageUrl}
                            alt={rival.name}
                            referrerPolicy="no-referrer"
                            style={art.cssFilter ? { filter: art.cssFilter } : undefined}
                            className="w-full h-full object-cover object-top"
                          />
                        </div>
                        <span className="text-sm font-semibold truncate">{rival.name}</span>
                      </div>
                      <span className="text-xs text-[#9E9A8F] whitespace-nowrap shrink-0 flex items-center gap-1">
                        <Volume2 className="w-3 h-3" /> {voice?.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Section 2: 12 Global & Urban Performance Venues (with Coin / Fame Unlocking) */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-bold tracking-wide text-[#F4F2EC]">
                Locais de Batalha pelo Mundo
              </h2>
              <p className="text-sm text-[#A5A196]">
                Da rua, favela, periferia e praia até rooftops em Tóquio, carros de luxo em Miami, casas e mansões em Dubai. Vença batalhas para desbloquear locais prestigiados.
              </p>
            </div>
            <div className="text-xs font-mono text-[#D0CCC0] tabular-nums">
              Desbloqueados: {profile.unlockedVenueIds.length}/{VENUES.length} · Saldo: {profile.cash.toLocaleString('pt-BR')} moedas
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {VENUES.map((venue) => {
              const status = canUnlockVenue(profile, venue);
              const isSelected = venue.id === venueId;

              return (
                <div
                  key={venue.id}
                  className={`rounded-lg overflow-hidden border transition-colors flex flex-col justify-between bg-[#15151B] ${
                    isSelected
                      ? 'border-[#E5A93B]'
                      : status.unlocked
                      ? 'border-white/10 hover:border-white/30'
                      : 'border-white/8 opacity-85'
                  }`}
                >
                  {/* Visual backdrop preview */}
                  <div
                    className="h-32 relative overflow-hidden"
                    style={{
                      background: `linear-gradient(135deg, ${venue.ambientTop} 0%, ${venue.ambientBottom} 100%)`,
                    }}
                  >
                    {venue.imageUrl ? (
                      <img
                        src={venue.imageUrl}
                        alt={`${venue.name} em ${venue.cityCountry}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-end p-3">
                        <div
                          className="w-full h-12 rounded-sm opacity-40"
                          style={{
                            background: `radial-gradient(circle at 50% 100%, ${venue.accentColor}, transparent 75%)`,
                          }}
                        />
                      </div>
                    )}
                    <div
                      className="absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(14,14,17,0.12) 0%, rgba(14,14,17,0.88) 100%)',
                      }}
                    />
                    <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs text-[#D0CCC0] truncate">
                          {venue.category} · {venue.cityCountry}
                        </div>
                        <div className="font-display text-xl font-bold text-[#F4F2EC] leading-tight truncate">
                          {venue.name}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card body & selection / unlock action */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <p className="text-xs text-[#A5A196] leading-relaxed">{venue.description}</p>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/8">
                      <span className="text-xs font-mono text-[#E5A93B] tabular-nums">
                        Prêmio {venue.rewardMultiplier.toFixed(2)}x
                      </span>

                      {status.unlocked ? (
                        <button
                          type="button"
                          onClick={() => setVenueId(venue.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                            isSelected
                              ? 'bg-[#E5A93B] text-[#111114]'
                              : 'bg-[#22222C] text-[#F4F2EC] hover:bg-[#2E2E3B]'
                          }`}
                        >
                          {isSelected ? 'Selecionado' : 'Escolher'}
                        </button>
                      ) : status.canBuyNow ? (
                        <button
                          type="button"
                          disabled={unlockingVenueId === venue.id}
                          onClick={() => handleUnlockClick(venue)}
                          className="px-3 py-1.5 text-xs font-semibold rounded bg-[#282218] border border-[#E5A93B] text-[#E5A93B] hover:bg-[#E5A93B] hover:text-[#111114] transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Unlock className="w-3 h-3" />
                          {profile.fame >= venue.fameRequired
                            ? 'Liberar Grátis'
                            : `${venue.unlockCost.toLocaleString('pt-BR')} moedas`}
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono text-[#8D897E] flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          {venue.fameRequired} Fama / {venue.unlockCost}m
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </form>
    </div>
  );
}
