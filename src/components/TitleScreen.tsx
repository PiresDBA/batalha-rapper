import { useEffect } from 'react';
import { TITLE_KEY_ART_URL } from '../data/catalog';

interface TitleScreenProps {
  onStart: () => void;
  onJumpToView: (view: 'streaming' | 'ranking') => void;
  playerName: string;
  fame: number;
}

export function TitleScreen({ onStart, onJumpToView, playerName, fame }: TitleScreenProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStart]);

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#0E0E11] text-[#F4F2EC] flex flex-col justify-between">
      {/* Full-bleed illustrated key art backdrop */}
      <div className="absolute inset-0">
        <img
          src={TITLE_KEY_ART_URL}
          alt="Palco urbano noturno iluminado para batalha de hip-hop"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center"
        />
        {/* Measured scrim preserving calm negative space on left third */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(11,11,14,0.95) 0%, rgba(11,11,14,0.82) 42%, rgba(11,11,14,0.32) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(11,11,14,0.35) 0%, rgba(11,11,14,0) 45%, rgba(11,11,14,0.92) 100%)',
          }}
        />
      </div>

      {/* Top safe margin: quiet brand status only */}
      <div className="relative z-10 px-8 pt-7 flex items-center justify-between text-xs text-[#B8B4A8]">
        <span className="font-mono tracking-wider tabular-nums">
          {playerName} · {fame.toLocaleString('pt-BR')} Fama
        </span>
        <span className="font-mono tracking-wider">5 Rounds · 4 Juízes · Palco 3D</span>
      </div>

      {/* Main focal lockup anchored over left negative space */}
      <main className="relative z-10 px-8 md:px-16 max-w-2xl my-auto py-12">
        {/* Custom Inline SVG Emblem & Display Lockup */}
        <svg
          viewBox="0 0 500 132"
          className="w-full max-w-[490px] h-auto mb-5"
          role="img"
          aria-label="Cypha Arena"
        >
          {/* Diegetic stage microphone & brass crest motif */}
          <g transform="translate(2, 14)">
            <rect x="0" y="0" width="54" height="96" rx="4" fill="#18181F" stroke="#E5A93B" strokeWidth="2.5" />
            <circle cx="27" cy="34" r="14" fill="none" stroke="#E5A93B" strokeWidth="2.5" />
            <line x1="17" y1="30" x2="37" y2="30" stroke="#E5A93B" strokeWidth="1.6" />
            <line x1="17" y1="38" x2="37" y2="38" stroke="#E5A93B" strokeWidth="1.6" />
            <rect x="23" y="50" width="8" height="30" rx="2" fill="#E5A93B" />
            <line x1="14" y1="84" x2="40" y2="84" stroke="#DC3838" strokeWidth="3" />
          </g>
          <text
            x="72"
            y="64"
            fill="#F4F2EC"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="64"
            letterSpacing="2"
          >
            CYPHA ARENA
          </text>
          <line x1="72" y1="78" x2="482" y2="78" stroke="#E5A93B" strokeWidth="2" />
          <text
            x="72"
            y="104"
            fill="#D0CCC0"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontWeight="600"
            fontSize="14.5"
            letterSpacing="1.1"
          >
            BATALHAS DE RAP, BEATBOX E CARREIRA 3D
          </text>
        </svg>

        <p className="text-base md:text-lg text-[#D8D4C9] leading-relaxed max-w-lg mb-8">
          Escreva o tema da batalha, escolha sua voz, estilo, batida e palco pelo mundo. Assista aos 5 rounds em 3D com lip-sync, público reagindo, 4 juízes lendários, batalha de dança e grave seu disco no FlowStream.
        </p>

        {/* Primary CTA + max 2 secondary menu actions (<= 3 actions total) */}
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="px-7 py-3.5 bg-[#E5A93B] text-[#111114] font-semibold text-base rounded-md hover:bg-[#EEB850] active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B]"
          >
            Entrar na Arena
          </button>

          <button
            type="button"
            onClick={() => onJumpToView('streaming')}
            className="px-5 py-3.5 bg-[#1B1B22] text-[#F4F2EC] border border-white/15 font-medium text-sm rounded-md hover:bg-[#252530] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B]"
          >
            Ouvir FlowStream
          </button>

          <button
            type="button"
            onClick={() => onJumpToView('ranking')}
            className="px-5 py-3.5 bg-transparent text-[#D8D4C9] border border-white/15 font-medium text-sm rounded-md hover:text-white hover:border-white/30 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B]"
          >
            Ranking Global
          </button>
        </div>
      </main>

      {/* Single flat borderless control hint in bottom safe margin */}
      <footer className="relative z-10 px-8 pb-6 flex items-center justify-between text-xs text-[#9E9A8F]">
        <span>Enter ou Espaço para iniciar · WASD / Setas na Batalha de Dança · H oculta controles no palco 3D</span>
        <span className="hidden sm:inline font-mono">12 Palcos Globais</span>
      </footer>
    </div>
  );
}
