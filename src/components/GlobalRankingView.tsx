import { useState } from 'react';
import { sortGlobalRankings } from '../game/rules';
import type { RankingEntry } from '../types/game';

interface GlobalRankingViewProps {
  rankings: RankingEntry[];
}

export function GlobalRankingView({ rankings }: GlobalRankingViewProps) {
  const [filter, setFilter] = useState<'all' | 'rap' | 'beatbox'>('all');
  const sorted = sortGlobalRankings(rankings, filter);
  const playerRankIdx = sorted.findIndex((r) => r.isCurrentPlayer);

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="text-xs font-mono text-[#E5A93B] uppercase tracking-wider">
            Liga Mundial · Classificação Oficial
          </div>
          <h1 className="font-display text-4xl font-extrabold text-[#F4F2EC] mt-1">
            Ranking Global de MCs
          </h1>
          <p className="text-sm text-[#A5A196] mt-1">
            Cada vitória nos 5 rounds, batalha de dança e streams dos seus discos elevam sua posição mundial.
          </p>
        </div>

        <div className="flex items-center gap-4">
          {playerRankIdx >= 0 && (
            <div className="text-xs font-mono text-[#E5A93B] tabular-nums">
              Sua Posição Atual: #{playerRankIdx + 1} de {sorted.length}
            </div>
          )}
          <div className="flex items-center gap-1 p-1 bg-[#15151B] border border-white/10 rounded-md">
            {(
              [
                ['all', 'Geral'],
                ['rap', 'Rap'],
                ['beatbox', 'Beatbox'],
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
      </div>

      {/* Clean Data Table with Tabular Numerals */}
      <div className="bg-[#15151B] border border-white/10 rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-white/10 text-xs text-[#9E9A8F] font-mono uppercase">
              <th className="py-3.5 px-4">Pos.</th>
              <th className="py-3.5 px-4">MC</th>
              <th className="py-3.5 px-4">País</th>
              <th className="py-3.5 px-4">Patente</th>
              <th className="py-3.5 px-4">Estilo</th>
              <th className="py-3.5 px-4 text-right">Cartel</th>
              <th className="py-3.5 px-4 text-right">Nota Máx.</th>
              <th className="py-3.5 px-4 text-right">Streams</th>
              <th className="py-3.5 px-4 text-right">Fama</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/6 text-sm">
            {sorted.map((entry, idx) => (
              <tr
                key={entry.id}
                className={
                  entry.isCurrentPlayer
                    ? 'bg-[#221E16] text-[#F4F2EC]'
                    : 'hover:bg-[#1B1B24] text-[#D8D4C9]'
                }
              >
                <td className="py-3.5 px-4 font-mono font-bold tabular-nums text-[#E5A93B]">
                  #{idx + 1}
                </td>
                <td className="py-3.5 px-4 font-semibold text-[#F4F2EC] whitespace-nowrap">
                  {entry.mcName}
                  {entry.isCurrentPlayer ? ' (Você)' : ''}
                </td>
                <td className="py-3.5 px-4 text-[#B8B4A8] whitespace-nowrap">{entry.country}</td>
                <td className="py-3.5 px-4 text-[#D0CCC0] whitespace-nowrap">{entry.tierTitle}</td>
                <td className="py-3.5 px-4 text-xs text-[#9E9A8F] capitalize">{entry.specialty}</td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                  {entry.wins}V - {entry.losses}D
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                  {entry.peakScore > 0 ? entry.peakScore.toFixed(1) : '—'}
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                  {entry.totalStreams.toLocaleString('pt-BR')}
                </td>
                <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-[#E5A93B]">
                  {entry.fame.toLocaleString('pt-BR')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
