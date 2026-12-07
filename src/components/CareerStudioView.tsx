import { useState } from 'react';
import { Disc3, Lock, Play, Sparkles, Square, Unlock } from 'lucide-react';
import { BEAT_STYLES, CAREER_TIERS, VENUES, VOICE_PROFILES } from '../data/catalog';
import { audioEngine } from '../audio/beatEngine';
import { calculateCareerTier, canRecordRelease, canUnlockVenue } from '../game/rules';
import { generateStudioTrack, publishStudioTrack } from '../api/client';
import type {
  BeatStyleId,
  CareerProfile,
  RankingEntry,
  StudioTrack,
  VoiceProfileId,
} from '../types/game';

interface CareerStudioViewProps {
  profile: CareerProfile;
  onUnlockVenue: (venueId: string) => Promise<void>;
  onTrackPublished: (payload: {
    track: StudioTrack;
    profile: CareerProfile;
    tracks: StudioTrack[];
    rankings: RankingEntry[];
  }) => void;
  onGoToStreaming: () => void;
}

const COVER_PALETTES: Array<{ name: string; colors: [string, string, string] }> = [
  { name: 'Ouro & Obsidiana', colors: ['#18161A', '#E5A93B', '#8B2635'] },
  { name: 'Concreto & Brasa', colors: ['#1A1C22', '#DC3838', '#E09F5A'] },
  { name: 'Pôr do Sol Costa', colors: ['#261816', '#E89042', '#354866'] },
  { name: 'Mármore Noturno', colors: ['#111722', '#D4A553', '#27384C'] },
];

export function CareerStudioView({
  profile,
  onUnlockVenue,
  onTrackPublished,
  onGoToStreaming,
}: CareerStudioViewProps) {
  const [releaseType, setReleaseType] = useState<'single' | 'album'>('single');
  const [title, setTitle] = useState('');
  const [albumName, setAlbumName] = useState('');
  const [theme, setTheme] = useState('');
  const [beatStyle, setBeatStyle] = useState<BeatStyleId>('boom_bap');
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfileId>(profile.character.voiceProfile);
  const [paletteIdx, setPaletteIdx] = useState(0);
  const [coverPattern, setCoverPattern] = useState<StudioTrack['coverPattern']>('vinyl');

  const [generatedLyrics, setGeneratedLyrics] = useState<string[]>([]);
  const [generatedTracklist, setGeneratedTracklist] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const tierInfo = calculateCareerTier(profile.fame);
  const eligibility = canRecordRelease(profile, releaseType);
  const palette = COVER_PALETTES[paletteIdx]?.colors ?? COVER_PALETTES[0].colors;

  const handleGenerateLyrics = async () => {
    if (!title.trim() || !theme.trim()) {
      setErrorMsg('Preencha o título da faixa e o tema do lançamento antes de gravar no estúdio.');
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setIsGenerating(true);
    try {
      const res = await generateStudioTrack({
        title: title.trim(),
        albumName: albumName.trim() || title.trim(),
        releaseType,
        theme: theme.trim(),
        beatStyle,
      });
      setGeneratedLyrics(res.lyrics);
      setGeneratedTracklist(res.tracklist);
      setStatusMsg('Letra e guia vocal gravadas na cabine! Ouça a prévia e publique no FlowStream.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar letra no estúdio.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleTogglePreview = () => {
    if (isPreviewing) {
      audioEngine.stopAll();
      setIsPreviewing(false);
    } else {
      audioEngine.setMuted(false);
      audioEngine.startBeat(beatStyle);
      if (generatedLyrics.length > 0) {
        audioEngine.playBrowserSpeechFallback(generatedLyrics.slice(0, 4).join('. '), voiceProfile);
      }
      setIsPreviewing(true);
    }
  };

  const handlePublish = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!eligibility.allowed) {
      setErrorMsg(eligibility.reason ?? 'Requisitos de carreira não atingidos.');
      return;
    }
    if (!title.trim() || generatedLyrics.length === 0) {
      setErrorMsg('Gere a letra no estúdio antes de publicar seu lançamento no FlowStream.');
      return;
    }

    setIsPublishing(true);
    audioEngine.stopAll();
    setIsPreviewing(false);
    try {
      const res = await publishStudioTrack({
        title: title.trim(),
        albumName: albumName.trim() || title.trim(),
        releaseType,
        beatStyle,
        voiceProfile,
        theme: theme.trim(),
        lyrics: generatedLyrics,
        tracklist: generatedTracklist,
        coverPalette: palette,
        coverPattern,
      });
      onTrackPublished(res);
      setStatusMsg(`"${res.track.title}" publicado no FlowStream com sucesso!`);
      setTitle('');
      setAlbumName('');
      setTheme('');
      setGeneratedLyrics([]);
      setGeneratedTracklist([]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível publicar a faixa.');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-10">
      {/* Career Progression Overview */}
      <section className="bg-[#15151B] border border-white/10 rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="text-xs font-mono text-[#E5A93B] uppercase tracking-wider">
              Carreira Musical · {profile.country}
            </div>
            <h1 className="font-display text-4xl font-extrabold text-[#F4F2EC] mt-1">
              {profile.mcName} — {tierInfo.current.title}
            </h1>
            <p className="text-sm text-[#A5A196] mt-1">{tierInfo.current.perk}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums">
            <div className="bg-[#0E0E11] border border-white/10 rounded px-4 py-2.5">
              <div className="text-[11px] text-[#9E9A8F]">Fama</div>
              <div className="text-xl font-bold text-[#E5A93B]">{profile.fame.toLocaleString('pt-BR')}</div>
            </div>
            <div className="bg-[#0E0E11] border border-white/10 rounded px-4 py-2.5">
              <div className="text-[11px] text-[#9E9A8F]">Moedas</div>
              <div className="text-xl font-bold text-[#F4F2EC]">{profile.cash.toLocaleString('pt-BR')}</div>
            </div>
            <div className="bg-[#0E0E11] border border-white/10 rounded px-4 py-2.5">
              <div className="text-[11px] text-[#9E9A8F]">Cartel</div>
              <div className="text-xl font-bold text-[#F4F2EC]">
                {profile.wins}V - {profile.losses}D
              </div>
            </div>
            <div className="bg-[#0E0E11] border border-white/10 rounded px-4 py-2.5">
              <div className="text-[11px] text-[#9E9A8F]">Seguidores</div>
              <div className="text-xl font-bold text-[#F4F2EC]">
                {profile.followers.toLocaleString('pt-BR')}
              </div>
            </div>
          </div>
        </div>

        {/* Career Tier Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#B8B4A8] font-mono tabular-nums">
            <span>Patente atual: {tierInfo.current.title}</span>
            <span>
              {tierInfo.next
                ? `Próxima: ${tierInfo.next.title} (${profile.fame}/${tierInfo.next.minFame} Fama)`
                : 'Patente Máxima Alcançada'}
            </span>
          </div>
          <div className="h-2.5 bg-[#0E0E11] rounded-full overflow-hidden border border-white/10">
            <div
              className="h-full bg-[#E5A93B] transition-all duration-300"
              style={{ width: `${tierInfo.progressPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2">
            {CAREER_TIERS.map((tier) => {
              const reached = profile.fame >= tier.minFame;
              return (
                <div
                  key={tier.id}
                  className={`px-3 py-2 rounded border text-xs ${
                    reached
                      ? 'bg-[#211E17] border-[#E5A93B]/50 text-[#F4F2EC]'
                      : 'bg-[#0E0E11] border-white/8 text-[#7E7B72]'
                  }`}
                >
                  <div className="font-semibold truncate">{tier.title}</div>
                  <div className="font-mono text-[11px] tabular-nums">{tier.minFame} Fama</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Virtual Recording Studio (Record Single / Album & Publish to FlowStream) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 bg-[#15151B] border border-white/10 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-3xl font-bold text-[#F4F2EC]">
                Estúdio Virtual de Gravação
              </h2>
              <p className="text-xs text-[#A5A196] mt-0.5">
                Use sua Fama e Moedas conquistadas nas batalhas para gravar Singles e Discos Completos e publicar no FlowStream.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#0E0E11] border border-white/10 rounded-md">
              <button
                type="button"
                onClick={() => setReleaseType('single')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
                  releaseType === 'single' ? 'bg-[#E5A93B] text-[#111114]' : 'text-[#B8B4A8]'
                }`}
              >
                Single (400m)
              </button>
              <button
                type="button"
                onClick={() => setReleaseType('album')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
                  releaseType === 'album' ? 'bg-[#E5A93B] text-[#111114]' : 'text-[#B8B4A8]'
                }`}
              >
                Disco / Álbum (1.200m)
              </button>
            </div>
          </div>

          {!eligibility.allowed && (
            <div className="px-4 py-3 rounded-md bg-[#241E15] border border-[#E5A93B]/45 text-xs text-[#F3D8A0]">
              {eligibility.reason}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="studio-title" className="block text-xs font-semibold text-[#D0CCC0] mb-1">
                Título da Faixa Principal
              </label>
              <input
                id="studio-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Coroa da Quebrada"
                className="w-full px-3.5 py-2.5 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
              />
            </div>
            <div>
              <label htmlFor="studio-album" className="block text-xs font-semibold text-[#D0CCC0] mb-1">
                Nome do Disco / Projeto
              </label>
              <input
                id="studio-album"
                type="text"
                value={albumName}
                onChange={(e) => setAlbumName(e.target.value)}
                placeholder="Ex.: Do Beco pra Mansão Vol. 1"
                className="w-full px-3.5 py-2.5 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="studio-theme" className="block text-xs font-semibold text-[#D0CCC0] mb-1">
              Tema e Mensagem da Música
            </label>
            <textarea
              id="studio-theme"
              rows={2}
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              placeholder="Ex.: História de superação das batalhas de rua até o disco de platina..."
              className="w-full px-3.5 py-2.5 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC] resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="studio-beat" className="block text-xs font-semibold text-[#D0CCC0] mb-1">
                Estilo de Batida
              </label>
              <select
                id="studio-beat"
                value={beatStyle}
                onChange={(e) => setBeatStyle(e.target.value as BeatStyleId)}
                className="w-full px-3 py-2.5 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
              >
                {BEAT_STYLES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.bpm} BPM)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="studio-voice" className="block text-xs font-semibold text-[#D0CCC0] mb-1">
                Voz da Gravação
              </label>
              <select
                id="studio-voice"
                value={voiceProfile}
                onChange={(e) => setVoiceProfile(e.target.value as VoiceProfileId)}
                className="w-full px-3 py-2.5 bg-[#0E0E11] border border-white/15 rounded text-sm text-[#F4F2EC]"
              >
                {VOICE_PROFILES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cover Design Controls */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/10">
            <div className="space-y-1.5">
              <span className="block text-xs text-[#A5A196]">Paleta da Capa do Disco</span>
              <div className="flex items-center gap-2">
                {COVER_PALETTES.map((p, idx) => (
                  <button
                    key={p.name}
                    type="button"
                    aria-label={p.name}
                    onClick={() => setPaletteIdx(idx)}
                    className={`w-8 h-8 rounded border-2 flex overflow-hidden cursor-pointer ${
                      idx === paletteIdx ? 'border-[#E5A93B]' : 'border-white/15'
                    }`}
                  >
                    <span className="flex-1" style={{ backgroundColor: p.colors[0] }} />
                    <span className="flex-1" style={{ backgroundColor: p.colors[1] }} />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs text-[#A5A196]">Estilo Gráfico</span>
              <div className="flex items-center gap-1.5">
                {(['vinyl', 'blocks', 'waves', 'horizon'] as const).map((pat) => (
                  <button
                    key={pat}
                    type="button"
                    onClick={() => setCoverPattern(pat)}
                    className={`px-2.5 py-1 text-xs rounded capitalize cursor-pointer ${
                      coverPattern === pat
                        ? 'bg-[#E5A93B] text-[#111114] font-semibold'
                        : 'bg-[#0E0E11] text-[#B8B4A8] border border-white/10'
                    }`}
                  >
                    {pat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="px-4 py-3 rounded bg-[#2D1517] border border-[#DC3838]/60 text-xs text-[#F8C6C6]">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="px-4 py-3 rounded bg-[#18241C] border border-[#3B8B59]/60 text-xs text-[#C8F0D4] flex items-center justify-between gap-3">
              <span>{statusMsg}</span>
              <button
                type="button"
                onClick={onGoToStreaming}
                className="underline font-semibold whitespace-nowrap cursor-pointer"
              >
                Abrir FlowStream
              </button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerateLyrics}
              className="px-4 py-2.5 bg-[#23232E] hover:bg-[#2F2F3D] text-[#F4F2EC] border border-white/15 text-sm font-semibold rounded-md flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4 text-[#E5A93B]" />
              {isGenerating ? 'Compondo no Estúdio...' : 'Gerar Letra & Tracklist'}
            </button>

            <button
              type="button"
              onClick={handleTogglePreview}
              className="px-4 py-2.5 bg-[#1B1B24] hover:bg-[#262633] text-[#D8D4C9] border border-white/12 text-sm font-medium rounded-md flex items-center gap-2 cursor-pointer"
            >
              {isPreviewing ? <Square className="w-3.5 h-3.5 text-[#DC3838]" /> : <Play className="w-3.5 h-3.5" />}
              {isPreviewing ? 'Parar Prévia' : 'Ouvir Beat'}
            </button>

            <button
              type="button"
              disabled={isPublishing || !eligibility.allowed || generatedLyrics.length === 0}
              onClick={handlePublish}
              className="px-5 py-2.5 bg-[#E5A93B] hover:bg-[#EEB850] disabled:opacity-50 text-[#111114] text-sm font-semibold rounded-md flex items-center gap-2 cursor-pointer ml-auto"
            >
              <Disc3 className="w-4 h-4" />
              {isPublishing ? 'Publicando...' : `Publicar no FlowStream (${eligibility.cost}m)`}
            </button>
          </div>
        </div>

        {/* Right 5 cols: Live Album Cover & Recorded Lyrics Sheet */}
        <div className="lg:col-span-5 bg-[#15151B] border border-white/10 rounded-lg p-6 space-y-5">
          <div className="flex items-start gap-5">
            {/* Custom SVG Procedural Album Cover */}
            <svg
              viewBox="0 0 180 180"
              className="w-36 h-36 rounded-md shrink-0 border border-white/15"
              aria-label="Prévia da capa do disco"
            >
              <rect width="180" height="180" fill={palette[0]} />
              {coverPattern === 'vinyl' && (
                <g>
                  <circle cx="90" cy="90" r="64" fill="#0B0B0F" stroke={palette[1]} strokeWidth="2" />
                  <circle cx="90" cy="90" r="44" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
                  <circle cx="90" cy="90" r="22" fill={palette[1]} />
                  <circle cx="90" cy="90" r="6" fill={palette[0]} />
                </g>
              )}
              {coverPattern === 'blocks' && (
                <g>
                  <rect x="20" y="20" width="66" height="66" fill={palette[1]} />
                  <rect x="94" y="20" width="66" height="140" fill={palette[2]} />
                  <rect x="20" y="94" width="66" height="66" fill="rgba(255,255,255,0.08)" />
                </g>
              )}
              {coverPattern === 'waves' && (
                <g fill="none" stroke={palette[1]} strokeWidth="3">
                  {[40, 65, 90, 115, 140].map((y, i) => (
                    <path key={y} d={`M 16 ${y} Q 54 ${y - 16 - i * 2} 90 ${y} T 164 ${y}`} />
                  ))}
                </g>
              )}
              {coverPattern === 'horizon' && (
                <g>
                  <circle cx="90" cy="96" r="42" fill={palette[1]} />
                  <rect x="0" y="102" width="180" height="78" fill={palette[2]} opacity="0.88" />
                </g>
              )}
            </svg>

            <div className="min-w-0 space-y-1">
              <div className="text-xs font-mono text-[#E5A93B] uppercase">
                {releaseType === 'album' ? 'Disco Completo' : 'Single Oficial'}
              </div>
              <div className="font-display text-2xl font-bold text-[#F4F2EC] leading-tight truncate">
                {title.trim() || 'Seu Novo Lançamento'}
              </div>
              <div className="text-xs text-[#A5A196]">
                {profile.mcName} · {albumName.trim() || 'Projeto Autoral'}
              </div>
              <div className="text-xs text-[#8D897E] pt-2">
                Cada play no FlowStream gera royalties em Moedas e Fama para o Ranking Global.
              </div>
            </div>
          </div>

          {/* Lyrics Preview */}
          <div className="bg-[#0E0E11] border border-white/10 rounded-md p-4 space-y-2 min-h-[160px]">
            <div className="text-xs font-semibold text-[#D0CCC0]">Letra Gravada na Cabine</div>
            {generatedLyrics.length > 0 ? (
              <div className="space-y-1.5 text-sm text-[#D8D4C9] leading-relaxed">
                {generatedLyrics.map((line, idx) => (
                  <p key={idx}>{line}</p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#7E7B72]">
                Preencha o título e tema ao lado e clique em “Gerar Letra & Tracklist” para gravar sua faixa.
              </p>
            )}

            {generatedTracklist.length > 1 && (
              <div className="pt-3 mt-3 border-t border-white/10">
                <div className="text-xs font-semibold text-[#E5A93B] mb-1">Faixas do Disco</div>
                <ul className="space-y-1 text-xs text-[#B8B4A8] font-mono">
                  {generatedTracklist.map((tr) => (
                    <li key={tr}>{tr}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Prestigious Venue Unlocking Progression Grid */}
      <section className="space-y-4">
        <h2 className="font-display text-3xl font-bold text-[#F4F2EC]">
          Desbloqueio de Palcos Prestigiados
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {VENUES.filter((v) => v.fameRequired > 0).map((venue) => {
            const st = canUnlockVenue(profile, venue);
            return (
              <div
                key={venue.id}
                className="bg-[#15151B] border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-xs text-[#9E9A8F]">
                    {venue.category} · {venue.cityCountry}
                  </div>
                  <div className="font-display text-xl font-bold text-[#F4F2EC] mt-0.5">
                    {venue.name}
                  </div>
                  <div className="text-xs text-[#E5A93B] font-mono tabular-nums mt-1">
                    Multiplicador {venue.rewardMultiplier.toFixed(2)}x
                  </div>
                </div>
                <div className="pt-2 border-t border-white/8 flex items-center justify-between">
                  {st.unlocked ? (
                    <span className="text-xs text-[#8AD3A2] font-medium">Desbloqueado</span>
                  ) : st.canBuyNow ? (
                    <button
                      type="button"
                      onClick={() => onUnlockVenue(venue.id)}
                      className="px-3 py-1.5 bg-[#E5A93B] text-[#111114] text-xs font-semibold rounded flex items-center gap-1 cursor-pointer"
                    >
                      <Unlock className="w-3 h-3" />
                      {profile.fame >= venue.fameRequired
                        ? 'Liberar por Fama'
                        : `Desbloquear (${venue.unlockCost}m)`}
                    </button>
                  ) : (
                    <span className="text-xs text-[#8D897E] font-mono flex items-center gap-1">
                      <Lock className="w-3 h-3" /> {venue.fameRequired} Fama ou {venue.unlockCost}m
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
