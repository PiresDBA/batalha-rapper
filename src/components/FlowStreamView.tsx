import { useState } from 'react';
import { Heart, Music, Pause, Play, Sparkles } from 'lucide-react';
import { BEAT_STYLES } from '../data/catalog';
import { audioEngine } from '../audio/beatEngine';
import { likeTrack, recordTrackPlay } from '../api/client';
import type { CareerProfile, RankingEntry, StudioTrack } from '../types/game';

interface FlowStreamViewProps {
  tracks: StudioTrack[];
  profile: CareerProfile;
  onSyncUpdates: (payload: {
    track: StudioTrack;
    profile: CareerProfile;
    rankings: RankingEntry[];
  }) => void;
  onLaunchDanceWithTrack: (track: StudioTrack) => void;
}

export function FlowStreamView({
  tracks,
  profile,
  onSyncUpdates,
  onLaunchDanceWithTrack,
}: FlowStreamViewProps) {
  const [filter, setFilter] = useState<'all' | 'mine' | 'album' | 'single'>('all');
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [royaltyNote, setRoyaltyNote] = useState<string | null>(null);

  const filteredTracks = tracks.filter((t) => {
    if (filter === 'mine') return t.artistId === profile.playerId || t.isPlayerRelease;
    if (filter === 'album') return t.releaseType === 'album';
    if (filter === 'single') return t.releaseType === 'single';
    return true;
  });

  const activeTrack = tracks.find((t) => t.id === playingTrackId) ?? null;

  const handlePlayToggle = async (track: StudioTrack) => {
    if (playingTrackId === track.id) {
      audioEngine.stopAll();
      setPlayingTrackId(null);
      return;
    }

    audioEngine.setMuted(false);
    audioEngine.startBeat(track.beatStyle);
    audioEngine.playBrowserSpeechFallback(track.lyrics.slice(0, 4).join('. '), track.voiceProfile);
    setPlayingTrackId(track.id);

    try {
      const res = await recordTrackPlay(track.id);
      onSyncUpdates(res);
      if (track.artistId === profile.playerId) {
        setRoyaltyNote(`Royalties recebidos por "${track.title}": +35 Moedas · +4 Fama · +125 Streams`);
      } else {
        setRoyaltyNote(null);
      }
    } catch {
      // Keep playback active even if telemetry fails
    }
  };

  const handleLike = async (trackId: string) => {
    try {
      const res = await likeTrack(trackId);
      onSyncUpdates(res);
    } catch {
      // ignore transient error
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 pb-32 space-y-8">
      {/* Header & Interactive Filter Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="text-xs font-mono text-[#E5A93B] uppercase tracking-wider">
            Plataforma Interna de Streaming
          </div>
          <h1 className="font-display text-4xl font-extrabold text-[#F4F2EC] mt-1">
            FlowStream — Catálogo & Top Charts
          </h1>
          <p className="text-sm text-[#A5A196] mt-1">
            Ouça os lançamentos dos MCs do jogo, acompanhe os streams dos seus discos e leve qualquer faixa para a Batalha de Dança 3D.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#15151B] border border-white/10 rounded-md">
          {(
            [
              ['all', 'Todos'],
              ['mine', 'Meus Discos'],
              ['album', 'Álbuns'],
              ['single', 'Singles'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
                filter === id ? 'bg-[#E5A93B] text-[#111114]' : 'text-[#B8B4A8] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {royaltyNote && (
        <div className="px-4 py-3 rounded-md bg-[#1D1B14] border border-[#E5A93B]/45 text-xs text-[#F3D8A0] flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#E5A93B] shrink-0" />
          <span>{royaltyNote}</span>
        </div>
      )}

      {/* Tracks Grid */}
      {filteredTracks.length === 0 ? (
        <div className="bg-[#15151B] border border-white/10 rounded-lg p-10 text-center space-y-2">
          <div className="font-display text-2xl font-bold text-[#F4F2EC]">
            Nenhum lançamento nesta categoria ainda
          </div>
          <p className="text-sm text-[#A5A196]">
            Vença batalhas para ganhar Fama e Moedas, depois grave seu primeiro Single ou Disco na aba Carreira & Estúdio.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredTracks.map((track) => {
            const isPlaying = playingTrackId === track.id;
            const beat = BEAT_STYLES.find((b) => b.id === track.beatStyle);
            const [c0, c1, c2] = track.coverPalette;
            const isMine = track.artistId === profile.playerId;

            return (
              <article
                key={track.id}
                className={`bg-[#15151B] border rounded-lg p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isPlaying ? 'border-[#E5A93B]' : 'border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start gap-4">
                  {/* Procedural Album Artwork */}
                  <svg
                    viewBox="0 0 120 120"
                    className="w-24 h-24 rounded shrink-0 border border-white/12"
                    aria-label={`Capa de ${track.title}`}
                  >
                    <rect width="120" height="120" fill={c0} />
                    {track.coverPattern === 'vinyl' && (
                      <g>
                        <circle cx="60" cy="60" r="44" fill="#0B0B0F" stroke={c1} strokeWidth="2" />
                        <circle cx="60" cy="60" r="16" fill={c1} />
                        <circle cx="60" cy="60" r="4" fill={c0} />
                      </g>
                    )}
                    {track.coverPattern === 'blocks' && (
                      <g>
                        <rect x="12" y="12" width="44" height="44" fill={c1} />
                        <rect x="64" y="12" width="44" height="96" fill={c2} />
                        <rect x="12" y="64" width="44" height="44" fill="rgba(255,255,255,0.08)" />
                      </g>
                    )}
                    {track.coverPattern === 'waves' && (
                      <g fill="none" stroke={c1} strokeWidth="2.5">
                        {[30, 50, 70, 90].map((y) => (
                          <path key={y} d={`M 10 ${y} Q 35 ${y - 12} 60 ${y} T 110 ${y}`} />
                        ))}
                      </g>
                    )}
                    {track.coverPattern === 'horizon' && (
                      <g>
                        <circle cx="60" cy="62" r="28" fill={c1} />
                        <rect x="0" y="68" width="120" height="52" fill={c2} opacity="0.88" />
                      </g>
                    )}
                  </svg>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs text-[#A5A196]">
                      {track.releaseType === 'album' ? 'Álbum' : 'Single'} · {track.albumName}
                      {isMine ? ' · Seu Lançamento' : ''}
                    </div>
                    <h2 className="font-display text-2xl font-bold text-[#F4F2EC] leading-tight truncate">
                      {track.title}
                    </h2>
                    <div className="text-xs text-[#D0CCC0]">
                      {track.artistName} ({track.artistCountry}) · {beat?.name ?? track.beatStyle}
                    </div>
                    <div className="text-xs font-mono text-[#9E9A8F] tabular-nums pt-1">
                      {track.streams.toLocaleString('pt-BR')} streams · {track.likes.toLocaleString('pt-BR')} curtidas
                    </div>
                  </div>
                </div>

                {/* First 2 Lyrics Preview */}
                <div className="bg-[#0E0E11] border border-white/8 rounded px-3.5 py-2.5 text-xs text-[#B8B4A8] space-y-0.5">
                  {track.lyrics.slice(0, 2).map((line, i) => (
                    <p key={i} className="truncate">
                      {line}
                    </p>
                  ))}
                </div>

                {/* Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePlayToggle(track)}
                      className={`px-4 py-2 text-xs font-semibold rounded flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                        isPlaying
                          ? 'bg-[#DC3838] text-white'
                          : 'bg-[#E5A93B] text-[#111114] hover:bg-[#EEB850]'
                      }`}
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {isPlaying ? 'Pausar' : 'Ouvir Agora'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleLike(track.id)}
                      aria-label={`Curtir ${track.title}`}
                      className="px-3 py-2 text-xs font-medium rounded bg-[#1E1E28] text-[#D8D4C9] hover:text-white border border-white/10 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Heart className="w-3.5 h-3.5 text-[#DC3838]" /> Curtir
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.stopAll();
                      setPlayingTrackId(null);
                      onLaunchDanceWithTrack(track);
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded bg-[#211E17] border border-[#E5A93B]/50 text-[#E5A93B] hover:bg-[#E5A93B] hover:text-[#111114] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Music className="w-3.5 h-3.5" /> Batalha de Dança
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Persistent Active Player Bar */}
      {activeTrack && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-[#121218] border-t border-white/15 px-6 py-3">
          <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-mono text-[#E5A93B]">Tocando no FlowStream</div>
              <div className="text-sm font-semibold text-[#F4F2EC] truncate">
                {activeTrack.title} — {activeTrack.artistName}
              </div>
            </div>
            <div className="text-xs text-[#A5A196] hidden md:block truncate max-w-md">
              “{activeTrack.lyrics[0]}”
            </div>
            <button
              type="button"
              onClick={() => handlePlayToggle(activeTrack)}
              className="px-4 py-2 bg-[#DC3838] text-white text-xs font-semibold rounded flex items-center gap-1.5 cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" /> Parar Reprodução
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
