import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, LiveServerMessage, Modality, ThinkingLevel, Type } from '@google/genai';
import {
  BEAT_STYLES,
  createDefaultCareerProfile,
  JUDGES,
  VENUES,
  VOICE_PROFILES,
} from './src/data/catalog';
import {
  calculateBattleRewards,
  calculateCareerTier,
  canRecordRelease,
  computeOfficialVerdict,
  validateBattlePrompt,
} from './src/game/rules';
import { resolveDistinctBattleVoice } from './src/audio/vocalSync';
import type {
  BattleMode,
  BattleRound,
  BattleScript,
  BeatStyleId,
  CareerProfile,
  CharacterConfig,
  JudgeVerdict,
  RankingEntry,
  StudioTrack,
  VoiceProfileId,
} from './src/types/game';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface StoreData {
  profile: CareerProfile;
  rankings: RankingEntry[];
  tracks: StudioTrack[];
}

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

function createInitialSeedData(): StoreData {
  const profile = createDefaultCareerProfile();
  const seedRankings: RankingEntry[] = [
    {
      id: 'npc-kronos',
      mcName: 'MC Kronos',
      country: 'Brasil',
      tierTitle: 'Lenda do Hip-Hop',
      specialty: 'rap',
      fame: 1840,
      wins: 24,
      losses: 2,
      peakScore: 9.8,
      totalStreams: 482000,
    },
    {
      id: 'npc-akira',
      mcName: 'Akira Pulse',
      country: 'Japão',
      tierTitle: 'Lenda do Hip-Hop',
      specialty: 'beatbox',
      fame: 1520,
      wins: 19,
      losses: 3,
      peakScore: 9.6,
      totalStreams: 341500,
    },
    {
      id: 'npc-nyx',
      mcName: 'Nyx Brooklyn',
      country: 'Estados Unidos',
      tierTitle: 'Fenômeno Global',
      specialty: 'hibrido',
      fame: 1180,
      wins: 15,
      losses: 4,
      peakScore: 9.5,
      totalStreams: 268900,
    },
    {
      id: 'npc-dama',
      mcName: 'Dama de Ferro',
      country: 'Brasil',
      tierTitle: 'Fenômeno Global',
      specialty: 'rap',
      fame: 940,
      wins: 12,
      losses: 3,
      peakScore: 9.3,
      totalStreams: 194200,
    },
    {
      id: 'npc-tariq',
      mcName: 'Tariq Subgrave',
      country: 'Emirados Árabes',
      tierTitle: 'Rei do Underground',
      specialty: 'beatbox',
      fame: 680,
      wins: 9,
      losses: 4,
      peakScore: 9.1,
      totalStreams: 118400,
    },
    {
      id: 'npc-kofi',
      mcName: 'Kofi Grime',
      country: 'Reino Unido',
      tierTitle: 'Rei do Underground',
      specialty: 'rap',
      fame: 490,
      wins: 7,
      losses: 5,
      peakScore: 8.9,
      totalStreams: 76300,
    },
    {
      id: 'npc-luanda',
      mcName: 'Mestre Nzinga',
      country: 'Angola',
      tierTitle: 'Destaque da Batalha',
      specialty: 'hibrido',
      fame: 240,
      wins: 4,
      losses: 2,
      peakScore: 8.7,
      totalStreams: 39800,
    },
    {
      id: 'npc-valk',
      mcName: 'Valkíria Fluxo',
      country: 'França',
      tierTitle: 'Destaque da Batalha',
      specialty: 'beatbox',
      fame: 165,
      wins: 2,
      losses: 2,
      peakScore: 8.4,
      totalStreams: 18400,
    },
  ];

  const seedTracks: StudioTrack[] = [
    {
      id: 'track-seed-1',
      title: 'Coroa de Concreto',
      albumName: 'Asfalto & Ouro',
      releaseType: 'album',
      artistName: 'MC Kronos',
      artistId: 'npc-kronos',
      artistCountry: 'Brasil',
      beatStyle: 'boom_bap',
      voiceProfile: 'grave_imponente',
      theme: 'Ascensão da rua até o topo mundial',
      lyrics: [
        'Saí do beco escuro com um caderno na mochila,',
        'Hoje o grave treme o vidro da cidade que me brilha.',
        'Não precisei vender minha voz por curtida vazia,',
        'Cada rima que eu solto vira hino todo dia.',
      ],
      tracklist: [
        '01. Luz de Sódio (Intro)',
        '02. Coroa de Concreto',
        '03. Laje 40 Graus',
        '04. Microfone Blindado',
        '05. Último Round',
      ],
      coverPalette: ['#1A1614', '#E5A93B', '#8B2635'],
      coverPattern: 'vinyl',
      streams: 184200,
      likes: 14800,
      durationSec: 196,
      createdAt: '2026-11-18T19:00:00.000Z',
    },
    {
      id: 'track-seed-2',
      title: 'Shibuya 808 (Beatbox Live)',
      albumName: 'Frequência Zero',
      releaseType: 'single',
      artistName: 'Akira Pulse',
      artistId: 'npc-akira',
      artistCountry: 'Japão',
      beatStyle: 'beatbox_acapella',
      voiceProfile: 'beatbox_percussiva',
      theme: 'Percussão vocal no heliponto de Tóquio',
      lyrics: [
        '[B-T-K-T-B-P-F-KSSSH] Subgrave na garganta sem precisar de caixa,',
        '[BRRR-T-PF-K-T-B] O heliponto vibra quando o lip-roll encaixa.',
        'Da respiração ao scratch, pura engenharia humana,',
        'Tóquio inteira escuta quando o pulso me chama.',
      ],
      tracklist: ['01. Shibuya 808 (Beatbox Live)'],
      coverPalette: ['#10151F', '#C98A2E', '#2A3F5F'],
      coverPattern: 'waves',
      streams: 129450,
      likes: 11200,
      durationSec: 164,
      createdAt: '2026-11-24T22:15:00.000Z',
    },
    {
      id: 'track-seed-3',
      title: 'Rainha da Linha Vermelha',
      albumName: 'Poesia Blindada',
      releaseType: 'album',
      artistName: 'Dama de Ferro',
      artistId: 'npc-dama',
      artistCountry: 'Brasil',
      beatStyle: 'drill_uk_br',
      voiceProfile: 'lirica_suave',
      theme: 'Respeito, métrica afiada e liderança feminina no rap',
      lyrics: [
        'Métrica cirúrgica, cada sílaba corta o vento,',
        'Quatro jurados aplaudindo em pé no mesmo momento.',
        'Não peço licença pra ocupar o centro do palco,',
        'Transformei cada batalha num legado muito alto.',
      ],
      tracklist: [
        '01. Rainha da Linha Vermelha',
        '02. Sem Pedir Licença',
        '03. Favela & Mármore',
        '04. Veredito Unânime',
      ],
      coverPalette: ['#1F1419', '#DC3838', '#E5A93B'],
      coverPattern: 'blocks',
      streams: 97800,
      likes: 8940,
      durationSec: 182,
      createdAt: '2026-11-29T16:30:00.000Z',
    },
    {
      id: 'track-seed-4',
      title: 'Pôr do Sol no Lowrider',
      albumName: 'Costa Dourada',
      releaseType: 'single',
      artistName: 'Nyx Brooklyn',
      artistId: 'npc-nyx',
      artistCountry: 'Estados Unidos',
      beatStyle: 'gfunk_west',
      voiceProfile: 'melodica_trap',
      theme: 'Clima praiano, carros clássicos e celebração da vitória',
      lyrics: [
        'Suspensão subindo devagar no fim de tarde,',
        'Synth clássico tocando alto pela avenida que arde.',
        'Das batalhas de esquina até a mansão na colina,',
        'O flow atravessa fronteiras sem perder a disciplina.',
      ],
      tracklist: ['01. Pôr do Sol no Lowrider'],
      coverPalette: ['#241915', '#E89042', '#3B4C6B'],
      coverPattern: 'horizon',
      streams: 74120,
      likes: 6150,
      durationSec: 175,
      createdAt: '2026-12-01T14:20:00.000Z',
    },
  ];

  const data: StoreData = {
    profile,
    rankings: seedRankings,
    tracks: seedTracks,
  };
  syncPlayerRanking(data);
  return data;
}

function syncPlayerRanking(store: StoreData): void {
  const { profile, tracks } = store;
  const tier = calculateCareerTier(profile.fame).current;
  const playerStreams = tracks
    .filter((t) => t.artistId === profile.playerId)
    .reduce((sum, t) => sum + t.streams, 0);

  let specialty: 'rap' | 'beatbox' | 'hibrido' = 'hibrido';
  if (profile.rapWins > profile.beatboxWins + 1) specialty = 'rap';
  else if (profile.beatboxWins > profile.rapWins + 1) specialty = 'beatbox';

  const entry: RankingEntry = {
    id: profile.playerId,
    mcName: profile.mcName,
    country: profile.country,
    tierTitle: tier.title,
    specialty,
    fame: profile.fame,
    wins: profile.wins,
    losses: profile.losses,
    peakScore: profile.peakScore,
    totalStreams: playerStreams,
    isCurrentPlayer: true,
  };

  const idx = store.rankings.findIndex((r) => r.id === profile.playerId);
  if (idx >= 0) {
    store.rankings[idx] = entry;
  } else {
    store.rankings.push(entry);
  }
}

function loadStore(): StoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as StoreData;
      if (parsed && parsed.profile && Array.isArray(parsed.rankings) && Array.isArray(parsed.tracks)) {
        if (!parsed.profile.character.avatarSpecies) {
          parsed.profile.character.avatarSpecies = 'humano';
        }
        syncPlayerRanking(parsed);
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed reading store.json, re-initializing:', err);
  }
  const initial = createInitialSeedData();
  saveStore(initial);
  return initial;
}

function saveStore(data: StoreData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed persisting store.json:', err);
  }
}

const store = loadStore();

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'Chave da API Gemini inválida ou sem permissão. Verifique sua chave no painel Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Limite de cota da API Gemini atingido momentaneamente. Tente novamente em instantes ou verifique sua chave em Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: `Não foi possível gerar com a IA neste momento: ${msg}`,
  };
}

const BATTLE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summaryHeadline: {
      type: Type.STRING,
      description: 'Manchete empolgante em português resumindo a batalha (máx 90 caracteres).',
    },
    rounds: {
      type: Type.ARRAY,
      description: 'Exatamente 5 rounds completos de batalha.',
      items: {
        type: Type.OBJECT,
        properties: {
          roundNumber: { type: Type.INTEGER },
          roundTitle: { type: Type.STRING },
          roundWinner: { type: Type.STRING, description: "'player' ou 'rival'" },
          crowdEnergy: { type: Type.INTEGER, description: 'Energia da plateia de 55 a 100' },
          playerTurn: {
            type: Type.OBJECT,
            properties: {
              bars: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Exatamente 4 versos fortes e rimados em português sobre o assunto (ou 4 linhas de ritmo/beatbox com onomatopeias percussivas se modo beatbox).',
              },
              beatboxNotation: {
                type: Type.STRING,
                description: 'Padrão curto de percussão vocal se for beatbox (ex: B-T-K-T-B-PF-KSSSH), ou string vazia se for rap.',
              },
              deliveryStyle: { type: Type.STRING },
              punchlineHighlight: { type: Type.STRING, description: 'O verso mais impactante do turno.' },
              intensity: { type: Type.INTEGER, description: 'Nota de impacto de 6 a 10.' },
              mcAnimation: {
                type: Type.STRING,
                description: "Um de: 'hype', 'punchline', 'beatbox_drop', 'aggressive'",
              },
              opponentReaction: {
                type: Type.STRING,
                description: "Um de: 'shocked', 'scoff', 'respect'",
              },
              crowdChant: { type: Type.STRING, description: 'Grito curto da plateia (ex: PESADO!, OHHH!, RESPEITA!).' },
            },
            required: ['bars', 'deliveryStyle', 'punchlineHighlight', 'intensity', 'mcAnimation', 'opponentReaction', 'crowdChant'],
          },
          rivalTurn: {
            type: Type.OBJECT,
            properties: {
              bars: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Exatamente 4 versos de resposta direta ao player sobre o assunto.',
              },
              beatboxNotation: { type: Type.STRING },
              deliveryStyle: { type: Type.STRING },
              punchlineHighlight: { type: Type.STRING },
              intensity: { type: Type.INTEGER },
              mcAnimation: { type: Type.STRING },
              opponentReaction: { type: Type.STRING },
              crowdChant: { type: Type.STRING },
            },
            required: ['bars', 'deliveryStyle', 'punchlineHighlight', 'intensity', 'mcAnimation', 'opponentReaction', 'crowdChant'],
          },
        },
        required: ['roundNumber', 'roundTitle', 'roundWinner', 'crowdEnergy', 'playerTurn', 'rivalTurn'],
      },
    },
    judges: {
      type: Type.ARRAY,
      description: 'Exatamente 4 avaliações correspondendo aos 4 juízes na ordem fornecida.',
      items: {
        type: Type.OBJECT,
        properties: {
          judgeId: { type: Type.STRING },
          winnerVote: { type: Type.STRING, description: "'player' ou 'rival'" },
          playerScore: { type: Type.NUMBER, description: 'Nota de 6.5 a 10.0 com uma casa decimal' },
          rivalScore: { type: Type.NUMBER, description: 'Nota de 6.5 a 10.0 com uma casa decimal' },
          reasoning: {
            type: Type.STRING,
            description: 'Explicação autêntica de 2 frases em português no estilo do juiz dizendo quem ganhou e o porquê.',
          },
          favoriteBar: { type: Type.STRING, description: 'Citação curta do verso ou drop favorito do juiz.' },
        },
        required: ['judgeId', 'winnerVote', 'playerScore', 'rivalScore', 'reasoning', 'favoriteBar'],
      },
    },
  },
  required: ['summaryHeadline', 'rounds', 'judges'],
};

const STUDIO_TRACK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    lyrics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '8 versos autorais marcantes em português no estilo do beat escolhido.',
    },
    tracklist: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de faixas numeradas (1 faixa se single, 5 a 6 faixas se album).',
    },
  },
  required: ['lyrics', 'tracklist'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Get global persisted state
  app.get('/api/state', (_req, res) => {
    syncPlayerRanking(store);
    res.json({
      profile: store.profile,
      rankings: store.rankings,
      tracks: store.tracks,
    });
  });

  // 2. Update player profile / character
  app.put('/api/profile', (req, res) => {
    const incoming = req.body as Partial<CareerProfile>;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Perfil inválido.' });
      return;
    }

    if (typeof incoming.mcName === 'string' && incoming.mcName.trim().length >= 2) {
      store.profile.mcName = incoming.mcName.trim().slice(0, 32);
      store.profile.character.name = store.profile.mcName;
      store.profile.character.stageTag = store.profile.mcName
        .replace(/^MC\s+/i, '')
        .slice(0, 8)
        .toUpperCase();
    }
    if (typeof incoming.country === 'string' && incoming.country.trim().length >= 2) {
      store.profile.country = incoming.country.trim().slice(0, 32);
    }
    if (incoming.character && typeof incoming.character === 'object') {
      store.profile.character = {
        ...store.profile.character,
        ...incoming.character,
        name: store.profile.mcName,
      };
    }

    syncPlayerRanking(store);
    saveStore(store);
    res.json({ profile: store.profile, rankings: store.rankings });
  });

  // 3. Generate a 5-round Rap or Beatbox battle + 4 legendary judges verdict
  app.post('/api/battle/generate', async (req, res) => {
    const {
      topic = '',
      details = '',
      mode = 'rap',
      venueId = 'rua_beco_sp',
      beatStyle = 'boom_bap',
      challengeWords,
      finalRoundAcapella = false,
      player,
      rival,
    } = req.body as {
      topic: string;
      details: string;
      mode: BattleMode;
      venueId: string;
      beatStyle: BeatStyleId;
      challengeWords?: string[];
      finalRoundAcapella?: boolean;
      player: CharacterConfig;
      rival: CharacterConfig;
    };

    const validation = validateBattlePrompt(topic, details);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const venue = VENUES.find((v) => v.id === venueId) ?? VENUES[0];
    const beat = BEAT_STYLES.find((b) => b.id === beatStyle) ?? BEAT_STYLES[0];
    const playerVoice = VOICE_PROFILES.find((v) => v.id === player?.voiceProfile) ?? VOICE_PROFILES[0];
    const rivalVoice = VOICE_PROFILES.find((v) => v.id === rival?.voiceProfile) ?? VOICE_PROFILES[1];

    const judgePromptList = JUDGES.map(
      (j) => `- judgeId "${j.id}": ${j.name} (${j.inspiredBy}, ${j.origin}) — critério: ${j.focus}`
    ).join('\n');

    const modeInstructions =
      mode === 'beatbox'
        ? `MODO: BATALHA DE BEATBOX EM 5 ROUNDS.
Cada turno deve ter exatamente 4 linhas curtas e explosivas combinando notação percussiva criativa de beatbox vocal (como [B-T-K-PF-KSSSH], [BRRR-LIPROLL-808], [TSK-TSK-SCRATCH]) junto com chamadas de palco ritmadas e emocionantes sobre o assunto "${topic}". Preencha "beatboxNotation" com o padrão rítmico vocal daquele turno.`
        : `MODO: BATALHA DE RAP EM 5 ROUNDS COM RITMO E EMOÇÃO DE PALCO.
Cada turno deve ter exatamente 4 versos curtos, densos e super ritmados (entre 8 e 13 sílabas por verso, perfeitos para rimar no compasso de ${beat.bpm} BPM sem perder o fôlego!), com rimas fortes no final e rimas internas, emoção visceral, cadência musical brasileira, punchlines diretas no 4º verso e referências concretas ao assunto "${topic}" e ao local "${venue.name} (${venue.cityCountry})".`;

    const cleanWords = Array.isArray(challengeWords)
      ? challengeWords.map((w) => String(w).trim()).filter(Boolean).slice(0, 3)
      : [];

    const extraRules = [
      cleanWords.length > 0
        ? `DESAFIO 3 PALAVRAS OBRIGATÓRIAS: Os dois MCs DEVEM encaixar organicamente as palavras [${cleanWords.join(', ')}] ao longo dos 5 rounds (pelo menos uma já no Round 1!).`
        : '',
      finalRoundAcapella
        ? `REGRA ROUND 5 ACAPELLA (estilo 100 Battles): No Round 5 a batida para completamente — escreva o Round 5 como um acapella lírico intenso, dramático e arrepiante onde só a voz e as rimas comandam a arena!`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const promptText = `Crie uma batalha épica em português do Brasil com exatamente 5 ROUNDS e avaliação de 4 JUÍZES.

ASSUNTO DA BATALHA: ${topic.trim()}
DETALHES DO USUÁRIO: ${details.trim() || 'Batalha livre com foco máximo em ritmo, emoção, flow e punchlines.'}
LOCAL DO PALCO: ${venue.name} — ${venue.cityCountry} (${venue.description})
ESTILO DE BATIDA: ${beat.name} (${beat.bpm} BPM — ${beat.vibe})

COMPETIDOR 1 (player): ${player.name} | Avatar: ${player.avatarSpecies || 'humano'} | Gênero: ${player.gender} | Voz: ${playerVoice.name}
COMPETIDOR 2 (rival): ${rival.name} | Avatar: ${rival.avatarSpecies || 'humano'} | Gênero: ${rival.gender} | Voz: ${rivalVoice.name}

${modeInstructions}
${extraRules ? `\n${extraRules}` : ''}

REGRAS DOS 5 ROUNDS:
- Round 1: Abertura explosiva e apresentação com atitude sobre o assunto
- Round 2: Ataque técnico, métrica afiada e virada de flow
- Round 3: Aprofundamento nos detalhes do prompt, ambiente do local e estilo do avatar
- Round 4: Punchlines pesadas com emoção e resposta direta ao rival
- Round 5: Clímax final arrepiante para levantar toda a plateia
- Alternem momentos de vantagem para criar tensão real até o Round 5!

OS 4 JUÍZES (retorne exatamente estes 4 judgeIds na ordem):
${judgePromptList}

Cada juiz deve dar uma nota justa (6.5 a 10.0) para playerScore e rivalScore, escolher winnerVote ('player' ou 'rival'), citar o verso/drop favorito e explicar em 2 frases diretas quem venceu a batalha e o porquê com a personalidade daquele juiz.`;

    try {
      let rawText = '';
      const callBattleModel = async (modelName: string, withThinking: boolean) => {
        const genPromise = ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config: {
            systemInstruction:
              'Você é um diretor criativo de batalhas de hip-hop e beatbox de nível mundial. Escreva rimas autênticas, criativas, respeitosas (sem discursos de ódio ou preconceito), com punchlines inteligentes e ritmo impecável em português do Brasil. Retorne apenas JSON válido no schema solicitado.',
            responseMimeType: 'application/json',
            responseSchema: BATTLE_RESPONSE_SCHEMA,
            thinkingConfig: withThinking
              ? { thinkingLevel: ThinkingLevel.LOW }
              : { thinkingBudget: 0 },
          },
        });
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('429 timeout')), 18000)
        );
        const resp = await Promise.race([genPromise, timeoutPromise]);
        return (resp.text ?? '').trim();
      };

      try {
        rawText = await callBattleModel('gemini-4-hydrogen', true);
      } catch (primaryErr) {
        const primaryFmt = formatGeminiError(primaryErr);
        console.warn(`[battle/generate] Primary model failed (${primaryFmt.status}), retrying with gemini-2.5-flash`);
        try {
          rawText = await callBattleModel('gemini-2.5-flash', false);
        } catch (secondaryErr) {
          const secFmt = formatGeminiError(secondaryErr);
          const isTimeout =
            String(primaryErr).includes('timeout') || String(secondaryErr).includes('timeout');
          if (!isTimeout && secFmt.status !== 429 && primaryFmt.status !== 429) {
            throw secondaryErr;
          }
          // Transient quota burst fallback: craft a dynamic topic/3-word/acapella-aware 5-round battle so gameplay never blocks!
          const w1 = cleanWords[0] ?? 'FLOW';
          const w2 = cleanWords[1] ?? 'PALCO';
          const w3 = cleanWords[2] ?? 'VITÓRIA';
          const shortTopic = topic.trim().slice(0, 48);
          const fallbackRounds: BattleRound[] = [1, 2, 3, 4, 5].map((num) => {
            const isR5Acapella = num === 5 && Boolean(finalRoundAcapella);
            const roundTitles = [
              `Abertura de Sangue: ${shortTopic}`,
              'Virada de Métrica no Grave',
              `Domínio Total em ${venue.name}`,
              'Contra-Ataque de Punchlines',
              isR5Acapella ? 'Acapella Final: Alma no Microfone' : 'Clímax Final da Arena',
            ];
            return {
              roundNumber: num,
              roundTitle: roundTitles[num - 1],
              roundWinner: num % 2 === 0 ? 'rival' : 'player',
              crowdEnergy: Math.min(100, 74 + num * 5),
              playerTurn: {
                mcSide: 'player',
                mcName: player.name,
                bars:
                  mode === 'beatbox'
                    ? [
                        `[B-TS-K-PF-KSSSH] ${player.name} abre o grave sobre ${shortTopic}!`,
                        `[BRRR-808-LIPROLL] Cada batida traz ${w1} vibrando no ${venue.name}!`,
                        `[TSK-TSK-SCRATCH] Misturo ${w2} e ${w3} no compasso de ${beat.bpm} BPM!`,
                        `[BOOM-PF-DROP!] A roda inteira treme quando eu solto o subgrave!`,
                      ]
                    : num === 5 && finalRoundAcapella
                    ? [
                        `Corta o beat no Round 5, só minha voz domina ${venue.name},`,
                        `Sobre ${shortTopic} eu mostro quem honra ${w1} e ${w2} sem drama,`,
                        `Cada sílaba carrega verdade, emoção e ${w3} no microfone,`,
                        `${rival.name}, sem batida pra te salvar, hoje eu levo o trono!`,
                      ]
                    : [
                        `Cheguei em ${venue.name} trazendo ${w1} no coração da batida,`,
                        `Falando de ${shortTopic} com cadência pesada e rima afiada,`,
                        `No compasso de ${beat.bpm} BPM eu transformo ${w2} em ouro puro,`,
                        `Olha a plateia gritando ${w3} enquanto eu domino o futuro!`,
                      ],
                beatboxNotation: mode === 'beatbox' ? '[B-TS-K-PF-808-DROP]' : '',
                deliveryStyle: isR5Acapella ? 'Acapella emocional e cortante' : playerVoice.name,
                punchlineHighlight: `Olha a plateia gritando ${w3} enquanto eu domino o futuro!`,
                intensity: Math.min(10, 7 + Math.floor(num / 2)),
                mcAnimation: mode === 'beatbox' ? 'beatbox_drop' : num >= 4 ? 'punchline' : 'hype',
                opponentReaction: num >= 4 ? 'shocked' : 'scoff',
                crowdChant: num === 5 ? 'HISTÓRICO!' : 'PESADO DEMAIS!',
              },
              rivalTurn: {
                mcSide: 'rival',
                mcName: rival.name,
                bars:
                  mode === 'beatbox'
                    ? [
                        `[PF-K-TSK-BRRR] ${rival.name} responde no dobro da velocidade!`,
                        `[SUB-808-ZIPPER] Meu beatbox engole ${w1} e faz tremer a cidade!`,
                        `[KSSSH-K-T-K] Sobre ${shortTopic} meu lip-roll é puro trovão!`,
                        `[DROP-SIREN-BOOM] Os quatro juízes já sabem quem manda no som!`,
                      ]
                    : [
                        `${player.name}, teu verso é bonito mas aqui o nível é guerra,`,
                        `Sobre ${shortTopic} meu flow de ${w2} faz tremer essa terra,`,
                        `Eu corto tua métrica no meio e viro o jogo com precisão,`,
                        `Na arena de ${venue.cityCountry} eu roubo o microfone da tua mão!`,
                      ],
                beatboxNotation: mode === 'beatbox' ? '[PF-K-TSK-808-ZIP]' : '',
                deliveryStyle: isR5Acapella ? 'Acapella frio e técnico' : rivalVoice.name,
                punchlineHighlight: `Na arena de ${venue.cityCountry} eu roubo o microfone da tua mão!`,
                intensity: Math.min(10, 7 + Math.floor((num + 1) / 2)),
                mcAnimation: mode === 'beatbox' ? 'beatbox_drop' : 'aggressive',
                opponentReaction: 'respect',
                crowdChant: num % 2 === 0 ? 'EITA!' : 'QUE ISSO!',
              },
            };
          });

          const fallbackJudges: JudgeVerdict[] = JUDGES.map((jDef, idx) => ({
            judgeId: jDef.id,
            judgeName: jDef.name,
            inspiredBy: jDef.inspiredBy,
            winnerVote: idx === 2 ? 'rival' : 'player',
            playerScore: idx === 2 ? 8.6 : 9.2,
            rivalScore: idx === 2 ? 8.9 : 8.5,
            reasoning:
              idx === 2
                ? `${rival.name} trouxe ataque rápido e métrica agressiva nos rounds centrais, mas a disputa foi decidida no detalhe.`
                : `${player.name} sustentou o assunto "${shortTopic}" com presença de palco, emoção crescente e fechamento dominante no Round 5.`,
            favoriteBar: fallbackRounds[4].playerTurn.bars[3],
          }));

          const fallbackOfficial = computeOfficialVerdict(fallbackJudges);
          res.json({
            id: `battle-${Date.now()}`,
            topic: topic.trim(),
            details: details.trim(),
            mode,
            venueId: venue.id,
            beatStyle: beat.id,
            challengeWords: cleanWords.length > 0 ? cleanWords : undefined,
            finalRoundAcapella: Boolean(finalRoundAcapella),
            player,
            rival,
            rounds: fallbackRounds,
            judges: fallbackJudges,
            officialWinner: fallbackOfficial.winner,
            summaryHeadline: `${player.name} vs ${rival.name} — Duelo de 5 Rounds em ${venue.name}`,
            createdAt: new Date().toISOString(),
          } satisfies BattleScript);
          return;
        }
      }

      const parsed = JSON.parse(rawText) as {
        summaryHeadline: string;
        rounds: Array<{
          roundNumber: number;
          roundTitle: string;
          roundWinner: string;
          crowdEnergy: number;
          playerTurn: Omit<BattleRound['playerTurn'], 'mcSide' | 'mcName'>;
          rivalTurn: Omit<BattleRound['rivalTurn'], 'mcSide' | 'mcName'>;
        }>;
        judges: Array<{
          judgeId: string;
          winnerVote: string;
          playerScore: number;
          rivalScore: number;
          reasoning: string;
          favoriteBar: string;
        }>;
      };

      const safeAnim = (val: string, fallback: BattleRound['playerTurn']['mcAnimation']) => {
        const valid = ['hype', 'punchline', 'shocked', 'scoff', 'respect', 'beatbox_drop', 'aggressive'];
        return (valid.includes(val) ? val : fallback) as BattleRound['playerTurn']['mcAnimation'];
      };

      const rounds: BattleRound[] = (parsed.rounds ?? []).slice(0, 5).map((r, idx) => ({
        roundNumber: idx + 1,
        roundTitle: r.roundTitle || `Round ${idx + 1}`,
        roundWinner: r.roundWinner === 'rival' ? 'rival' : 'player',
        crowdEnergy: Math.max(55, Math.min(100, Math.round(r.crowdEnergy || 78))),
        playerTurn: {
          mcSide: 'player',
          mcName: player.name,
          bars: Array.isArray(r.playerTurn?.bars) && r.playerTurn.bars.length > 0 ? r.playerTurn.bars : ['Sem verso gerado'],
          beatboxNotation: r.playerTurn?.beatboxNotation || '',
          deliveryStyle: r.playerTurn?.deliveryStyle || playerVoice.name,
          punchlineHighlight: r.playerTurn?.punchlineHighlight || r.playerTurn?.bars?.[3] || '',
          intensity: Math.max(5, Math.min(10, Math.round(r.playerTurn?.intensity || 8))),
          mcAnimation: safeAnim(r.playerTurn?.mcAnimation, mode === 'beatbox' ? 'beatbox_drop' : 'punchline'),
          opponentReaction: safeAnim(r.playerTurn?.opponentReaction, 'shocked'),
          crowdChant: r.playerTurn?.crowdChant || 'PESADO!',
        },
        rivalTurn: {
          mcSide: 'rival',
          mcName: rival.name,
          bars: Array.isArray(r.rivalTurn?.bars) && r.rivalTurn.bars.length > 0 ? r.rivalTurn.bars : ['Sem verso gerado'],
          beatboxNotation: r.rivalTurn?.beatboxNotation || '',
          deliveryStyle: r.rivalTurn?.deliveryStyle || rivalVoice.name,
          punchlineHighlight: r.rivalTurn?.punchlineHighlight || r.rivalTurn?.bars?.[3] || '',
          intensity: Math.max(5, Math.min(10, Math.round(r.rivalTurn?.intensity || 8))),
          mcAnimation: safeAnim(r.rivalTurn?.mcAnimation, mode === 'beatbox' ? 'beatbox_drop' : 'aggressive'),
          opponentReaction: safeAnim(r.rivalTurn?.opponentReaction, 'scoff'),
          crowdChant: r.rivalTurn?.crowdChant || 'QUE ISSO!',
        },
      }));

      const judges: JudgeVerdict[] = JUDGES.map((jDef, idx) => {
        const found = parsed.judges?.find((x) => x.judgeId === jDef.id) ?? parsed.judges?.[idx];
        const pScore = Number(Math.max(6.0, Math.min(10.0, found?.playerScore ?? 8.5)).toFixed(1));
        const rScore = Number(Math.max(6.0, Math.min(10.0, found?.rivalScore ?? 8.2)).toFixed(1));
        const vote: 'player' | 'rival' =
          found?.winnerVote === 'rival' || (found?.winnerVote !== 'player' && rScore > pScore)
            ? 'rival'
            : 'player';

        return {
          judgeId: jDef.id,
          judgeName: jDef.name,
          inspiredBy: jDef.inspiredBy,
          winnerVote: vote,
          playerScore: pScore,
          rivalScore: rScore,
          reasoning: found?.reasoning || 'Avaliação técnica equilibrada nos 5 rounds.',
          favoriteBar: found?.favoriteBar || rounds[rounds.length - 1]?.playerTurn.punchlineHighlight || '',
        };
      });

      const official = computeOfficialVerdict(judges);

      const script: BattleScript = {
        id: `battle-${Date.now()}`,
        topic: topic.trim(),
        details: details.trim(),
        mode,
        venueId: venue.id,
        beatStyle: beat.id,
        challengeWords: cleanWords.length > 0 ? cleanWords : undefined,
        finalRoundAcapella: Boolean(finalRoundAcapella),
        player,
        rival,
        rounds,
        judges,
        officialWinner: official.winner,
        summaryHeadline: parsed.summaryHeadline || `${player.name} vs ${rival.name} em ${venue.name}`,
        createdAt: new Date().toISOString(),
      };

      res.json(script);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Complete a battle and persist career rewards + global ranking
  app.post('/api/battle/complete', (req, res) => {
    const { judges, venueId, mode } = req.body as {
      judges: JudgeVerdict[];
      venueId: string;
      mode: BattleMode;
    };

    if (!Array.isArray(judges) || judges.length === 0) {
      res.status(400).json({ error: 'Veredito dos juízes inválido.' });
      return;
    }

    const venue = VENUES.find((v) => v.id === venueId) ?? VENUES[0];
    const verdict = computeOfficialVerdict(judges);
    const { updatedProfile, reward } = calculateBattleRewards(store.profile, verdict, venue, mode);

    store.profile = updatedProfile;
    syncPlayerRanking(store);
    saveStore(store);

    res.json({
      profile: store.profile,
      reward,
      rankings: store.rankings,
    });
  });

  // Wraps raw 24kHz mono 16-bit LE PCM from Gemini 4 Live into a standard RIFF WAV base64 buffer
  function pcm24kToWavBase64(pcm: Buffer): string {
    const sampleRate = 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]).toString('base64');
  }

  /**
   * Uses Gemini 4 Live (Native Audio) to perform authentic, emotional, rhythmic Brazilian Portuguese
   * hip-hop rap / beatbox vocals with real human cadence, breath, attitude, and punchline fire.
   */
  async function synthesizeViaGeminiLive(params: {
    bars: string[];
    voiceName: string;
    styleInstruction: string;
    bpm: number;
    mode: BattleMode;
  }): Promise<string> {
    const { bars, voiceName, styleInstruction, bpm, mode } = params;
    const pcmChunks: Buffer[] = [];

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      let sessionRef: Awaited<ReturnType<typeof ttsAi.live.connect>> | null = null;
      let silenceDrainTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (silenceDrainTimer) clearTimeout(silenceDrainTimer);
        clearTimeout(hardTimeout);
        try {
          sessionRef?.close();
        } catch {
          // ignore close errors
        }
        if (err) {
          reject(err);
          return;
        }
        const total = Buffer.concat(pcmChunks);
        if (total.length < 3200) {
          reject(new Error('Gemini Live retornou áudio vazio.'));
          return;
        }
        resolve(pcm24kToWavBase64(total));
      };

      let lastChunkAt = Date.now();
      const hardTimeout = setTimeout(() => {
        if (pcmChunks.length > 0) {
          finish();
        } else {
          finish(new Error('Tempo esgotado na síntese de voz ao vivo.'));
        }
      }, 38000);

      // Gentle idle-tail safety only after substantial audio has arrived and stream went completely silent
      const idleWatch = setInterval(() => {
        if (settled) {
          clearInterval(idleWatch);
          return;
        }
        const totalBytes = pcmChunks.reduce((acc, b) => acc + b.length, 0);
        // 24kHz * 2 bytes = 48000 bytes/sec -> if we have >= 4s of audio and > 3.6s without packets, close cleanly
        if (totalBytes >= 192000 && Date.now() - lastChunkAt > 3600) {
          clearInterval(idleWatch);
          finish();
        }
      }, 600);

      const originalFinish = finish;
      const safeFinish = (err?: unknown) => {
        clearInterval(idleWatch);
        originalFinish(err);
      };

      const sysInstruction =
        mode === 'beatbox'
          ? `Você é um campeão mundial de BEATBOX e MC brasileiro se apresentando ao vivo no palco no compasso firme de ${bpm} BPM. Regra absoluta: faça SOMENTE a performance vocal completa dos versos recebidos do início até a última palavra, sem cumprimentos nem explicações. Solte percussões vocais nítidas e cante cada verso com máxima emoção, ritmo firme de ${bpm} BPM e energia explosiva. Persona vocal: ${styleInstruction}.`
          : `Você é um MC profissional de batalha de rima brasileiro se apresentando ao vivo no palco no compasso exato de ${bpm} BPM. Regras absolutas: 1) Cante/Rime TODOS os 4 versos completos até a última sílaba da última palavra, sem pular nenhum verso e sem adicionar saudações ou comentários antes ou depois. 2) NÃO leia como robô ou locutor! Cante com flow musical de rap brasileiro, sílabas encaixadas na batida de ${bpm} BPM, entonação cheia de emoção, fôlego real entre cada verso (pausa breve de 0.25s entre verso 1, 2, 3 e 4) e explosão apaixonada na punchline final! Persona vocal única: ${styleInstruction}.`;

      const barPrompt =
        bars.length >= 4
          ? `Cante agora os 4 versos completos no palco em ${bpm} BPM com flow musical e emoção real, sem cortar o final:\n1) ${bars[0]}\n2) ${bars[1]}\n3) ${bars[2]}\n4) ${bars[3]}`
          : `Cante agora todos os versos completos no palco em ${bpm} BPM com flow musical e emoção real:\n${bars.join('\n')}`;

      ttsAi.live
        .connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            systemInstruction: sysInstruction,
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const parts = message.serverContent?.modelTurn?.parts ?? [];
              for (const part of parts) {
                if (part.inlineData?.data) {
                  pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
                  lastChunkAt = Date.now();
                }
              }
              if (message.serverContent?.turnComplete || message.serverContent?.generationComplete) {
                // Allow a generous 320ms tail so final audio packets NEVER get truncated
                if (silenceDrainTimer) clearTimeout(silenceDrainTimer);
                silenceDrainTimer = setTimeout(() => safeFinish(), 320);
              }
            },
            onerror: (errEvent) => {
              safeFinish(errEvent instanceof Error ? errEvent : new Error(String((errEvent as { message?: string })?.message || 'Live WS error')));
            },
            onclose: () => {
              if (!settled) {
                if (pcmChunks.length > 0) safeFinish();
                else safeFinish(new Error('Conexão Gemini Live encerrada antes do áudio.'));
              }
            },
          },
        })
        .then((session) => {
          sessionRef = session;
          if (settled) {
            session.close();
            return;
          }
          session.sendRealtimeInput({ text: barPrompt });
        })
        .catch((err) => safeFinish(err));
    });
  }

  // Serialized voice queue + in-memory cache so concurrent prefetches never collide
  // and each MC keeps the EXACT same expressive voice timbre across all 5 rounds.
  const ttsCache = new Map<string, string>();
  let ttsQueue: Promise<void> = Promise.resolve();

  function enqueueTts<T>(task: () => Promise<T>): Promise<T> {
    const run = ttsQueue.then(task, task);
    ttsQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  // 5. Generate expressive, rhythmic, emotional AI rapper voice
  //    Primary: Gemini 4 Live Native Audio (real human rap groove & emotion, avoids 10-req/day TTS wall!)
  //    Secondary: Gemini 3.8 Flash TTS -> Gemini 3.8 Flash Lite TTS
  app.post('/api/tts', async (req, res) => {
    const {
      text,
      bars,
      voiceProfile,
      lockedVoiceName,
      gender,
      avatarSpecies,
      mode = 'rap',
      intensity = 8,
      bpm = 96,
    } = req.body as {
      text: string;
      bars?: string[];
      voiceProfile: VoiceProfileId;
      lockedVoiceName?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
      gender?: string;
      avatarSpecies?: string;
      mode?: BattleMode;
      intensity?: number;
      bpm?: number;
    };

    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      res.status(400).json({ error: 'Texto vazio para síntese de voz.' });
      return;
    }

    const voiceDef = VOICE_PROFILES.find((v) => v.id === voiceProfile) ?? VOICE_PROFILES[0];
    const validPrebuilt = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
    const prebuiltVoice =
      lockedVoiceName && validPrebuilt.has(lockedVoiceName)
        ? lockedVoiceName
        : resolveDistinctBattleVoice(voiceDef.ttsVoiceName, gender);

    const cleanBars =
      Array.isArray(bars) && bars.length > 0
        ? bars.map((b) => b.trim().replace(/[.?!]+$/, '')).filter(Boolean)
        : text
            .split(/\n+|(?<=[.!?])\s+/)
            .map((b) => b.trim().replace(/[.?!]+$/, ''))
            .filter(Boolean);

    const safeBpm = Math.max(76, Math.min(160, Math.round(Number(bpm) || 96)));
    const performanceScript =
      cleanBars.length >= 4
        ? `${cleanBars[0]}, ${cleanBars[1]}! ${cleanBars[2]}... ${cleanBars[3].toUpperCase()}!`
        : cleanBars.join(', ');

    const cacheKey = `${prebuiltVoice}|${voiceProfile}|${mode}|${safeBpm}|${performanceScript.slice(0, 260)}`;
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      res.json({ audioBase64: cached, mimeType: 'audio/wav', voiceName: prebuiltVoice, engine: 'cache' });
      return;
    }

    const speciesFlavor =
      avatarSpecies === 'robo'
        ? 'Crisp rhythmic precision with fierce hyped live energy.'
        : avatarSpecies === 'raposa'
        ? 'Sly, agile, razor-sharp playful swagger and electric stage charisma.'
        : avatarSpecies === 'marciano'
        ? 'Hypnotic, intense vocal flair with strong rhythmic punch.'
        : avatarSpecies === 'lobo'
        ? 'Fierce, roaring alpha energy and raw gravelly stage intensity.'
        : avatarSpecies === 'oni'
        ? 'Dramatic, booming warrior presence and explosive vocal crescendos.'
        : 'Raw human soul, live cypher authenticity, and fiery hip-hop passion.';

    const energyLevel =
      intensity >= 9
        ? 'Explosive climax emotion — build heat from bar 1 to bar 3 and slam bar 4 with huge stage fire!'
        : 'High live-stage hip-hop battle emotion — lock every syllable tightly into the drum pocket.';

    const tempoDirection =
      safeBpm >= 125
        ? `Fast energetic double-time rap flow at ${safeBpm} BPM.`
        : safeBpm <= 88
        ? `Heavy laid-back boom-bap rap groove at ${safeBpm} BPM.`
        : `Tight rhythmic hip-hop rap pocket at ${safeBpm} BPM.`;

    const styleDesc = `${voiceDef.ttsStyleInstruction}. ${tempoDirection} ${energyLevel} ${speciesFlavor}`;

    const makeTtsPayload = (modelName: string) => ({
      model: modelName,
      contents: [
        {
          role: 'user' as const,
          parts: [
            {
              text: performanceScript.slice(0, 680),
              speechMetadata: {
                style: styleDesc,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: prebuiltVoice },
          },
        },
      },
    });

    try {
      const result = await enqueueTts(async () => {
        const hit = ttsCache.get(cacheKey);
        if (hit) return { audio: hit, engine: 'cache' };

        // 1. Primary: Gemini 4 Live Native Audio (true emotional rhythmic rap performance!)
        try {
          const liveWav = await synthesizeViaGeminiLive({
            bars: cleanBars,
            voiceName: prebuiltVoice,
            styleInstruction: styleDesc,
            bpm: safeBpm,
            mode,
          });
          if (ttsCache.size >= 80) {
            const oldestKey = ttsCache.keys().next().value;
            if (oldestKey) ttsCache.delete(oldestKey);
          }
          ttsCache.set(cacheKey, liveWav);
          return { audio: liveWav, engine: 'gemini-4-live' };
        } catch (liveErr) {
          console.warn('[tts] gemini-4-live failed, trying gemini-3.8-flash-tts:', liveErr instanceof Error ? liveErr.message : String(liveErr));
        }

        // 2. Secondary: Gemini 3.8 Flash TTS (flagship expressive TTS)
        for (const ttsModel of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']) {
          try {
            const response = await ttsAi.models.generateContent(makeTtsPayload(ttsModel));
            const audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
            if (audio) {
              if (ttsCache.size >= 80) {
                const oldestKey = ttsCache.keys().next().value;
                if (oldestKey) ttsCache.delete(oldestKey);
              }
              ttsCache.set(cacheKey, audio);
              return { audio, engine: ttsModel };
            }
          } catch (ttsErr) {
            console.warn(`[tts] ${ttsModel} failed:`, ttsErr instanceof Error ? ttsErr.message.slice(0, 180) : String(ttsErr));
          }
        }

        throw new Error('429 RESOURCE_EXHAUSTED: Todos os serviços de voz Gemini atingiram o limite momentâneo.');
      });

      res.json({
        audioBase64: result.audio,
        mimeType: 'audio/wav',
        voiceName: prebuiltVoice,
        engine: result.engine,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (formatted.status === 429) {
        res.json({
          audioBase64: '',
          mimeType: 'audio/wav',
          voiceName: prebuiltVoice,
          fallback: true,
        });
        return;
      }
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Generate studio track / album lyrics
  app.post('/api/studio/generate', async (req, res) => {
    const { title, albumName, releaseType, theme, beatStyle } = req.body as {
      title: string;
      albumName: string;
      releaseType: 'single' | 'album';
      theme: string;
      beatStyle: BeatStyleId;
    };

    if (!title?.trim() || !theme?.trim()) {
      res.status(400).json({ error: 'Informe o título da faixa e o tema do seu disco.' });
      return;
    }

    const beat = BEAT_STYLES.find((b) => b.id === beatStyle) ?? BEAT_STYLES[0];

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Escreva a letra principal de 8 versos em português do Brasil para o lançamento "${title.trim()}" (Álbum: "${albumName?.trim() || title.trim()}", Tipo: ${releaseType === 'album' ? 'Disco Completo com 5 faixas' : 'Single de 1 faixa'}) do artista ${store.profile.mcName}.
Tema: ${theme.trim()}
Batida: ${beat.name} (${beat.bpm} BPM).
Crie rimas profissionais dignas de entrar no Top Charts de streaming.`,
        config: {
          systemInstruction:
            'Você é um produtor musical e letrista de rap brasileiro. Escreva letras envolventes, autênticas e sem discurso de ódio. Retorne JSON válido.',
          responseMimeType: 'application/json',
          responseSchema: STUDIO_TRACK_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        lyrics?: string[];
        tracklist?: string[];
      };

      res.json({
        lyrics: parsed.lyrics && parsed.lyrics.length > 0 ? parsed.lyrics : ['Verso pronto no estúdio.'],
        tracklist:
          parsed.tracklist && parsed.tracklist.length > 0
            ? parsed.tracklist
            : [`01. ${title.trim()}`],
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. Publish Single or Album to internal FlowStream platform
  app.post('/api/studio/publish', (req, res) => {
    const {
      title,
      albumName,
      releaseType,
      beatStyle,
      voiceProfile,
      theme,
      lyrics,
      tracklist,
      coverPalette,
      coverPattern,
    } = req.body as {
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
    };

    if (!title?.trim() || !Array.isArray(lyrics) || lyrics.length === 0) {
      res.status(400).json({ error: 'Grave ou gere a letra da sua faixa antes de publicar no FlowStream.' });
      return;
    }

    const eligibility = canRecordRelease(store.profile, releaseType);
    if (!eligibility.allowed) {
      res.status(400).json({ error: eligibility.reason });
      return;
    }

    const initialStreams = Math.round(
      (releaseType === 'album' ? 4200 : 1400) + store.profile.followers * 1.4
    );
    const initialLikes = Math.round(initialStreams * 0.14);

    const newTrack: StudioTrack = {
      id: `track-${Date.now()}`,
      title: title.trim().slice(0, 64),
      albumName: (albumName?.trim() || title.trim()).slice(0, 64),
      releaseType,
      artistName: store.profile.mcName,
      artistId: store.profile.playerId,
      artistCountry: store.profile.country,
      beatStyle,
      voiceProfile,
      theme: theme?.trim() || 'Lançamento autoral',
      lyrics: lyrics.slice(0, 16),
      tracklist: tracklist?.length ? tracklist.slice(0, 8) : [`01. ${title.trim()}`],
      coverPalette:
        Array.isArray(coverPalette) && coverPalette.length === 3
          ? coverPalette
          : ['#1C1917', '#E5A93B', '#8B2635'],
      coverPattern: coverPattern || 'vinyl',
      streams: initialStreams,
      likes: initialLikes,
      durationSec: releaseType === 'album' ? 214 : 168,
      createdAt: new Date().toISOString(),
      isPlayerRelease: true,
    };

    store.profile.cash = Math.max(0, store.profile.cash - eligibility.cost);
    store.profile.fame += releaseType === 'album' ? 160 : 65;
    store.profile.followers += releaseType === 'album' ? 2400 : 750;

    // Unlock any new venues unlocked by studio fame
    for (const v of VENUES) {
      if (v.fameRequired <= store.profile.fame && !store.profile.unlockedVenueIds.includes(v.id)) {
        store.profile.unlockedVenueIds.push(v.id);
      }
    }

    store.tracks.unshift(newTrack);
    syncPlayerRanking(store);
    saveStore(store);

    res.json({
      track: newTrack,
      profile: store.profile,
      tracks: store.tracks,
      rankings: store.rankings,
    });
  });

  // 8. FlowStream play / like interactions (grants royalties to player's tracks)
  app.post('/api/streaming/:id/play', (req, res) => {
    const track = store.tracks.find((t) => t.id === req.params.id);
    if (!track) {
      res.status(404).json({ error: 'Faixa não encontrada.' });
      return;
    }
    const streamBoost = track.artistId === store.profile.playerId ? 125 : 40;
    track.streams += streamBoost;

    if (track.artistId === store.profile.playerId) {
      store.profile.cash += 35;
      store.profile.fame += 4;
      store.profile.followers += 18;
      syncPlayerRanking(store);
    }

    saveStore(store);
    res.json({ track, profile: store.profile, rankings: store.rankings });
  });

  app.post('/api/streaming/:id/like', (req, res) => {
    const track = store.tracks.find((t) => t.id === req.params.id);
    if (!track) {
      res.status(404).json({ error: 'Faixa não encontrada.' });
      return;
    }
    track.likes += 1;
    if (track.artistId === store.profile.playerId) {
      store.profile.fame += 3;
      syncPlayerRanking(store);
    }
    saveStore(store);
    res.json({ track, profile: store.profile, rankings: store.rankings });
  });

  // 9. Unlock a prestigious performance venue via Fame or Virtual Coins
  app.post('/api/venues/unlock', async (req, res) => {
    const { venueId } = req.body as { venueId?: string };
    const venue = VENUES.find((v) => v.id === venueId);
    if (!venue) {
      res.status(404).json({ error: 'Local de performance não encontrado.' });
      return;
    }
    const { applyVenueUnlock } = await import('./src/game/rules');
    const result = applyVenueUnlock(store.profile, venue);
    if (!result.success) {
      res.status(400).json({ error: result.error });
      return;
    }
    store.profile = result.updatedProfile;
    saveStore(store);
    res.json({ profile: store.profile });
  });

  // 10. Persist dance battle bonus Fame & Virtual Coins
  app.post('/api/dance/complete', (req, res) => {
    const { bonusFame = 0, bonusCoins = 0 } = req.body as {
      bonusFame?: number;
      bonusCoins?: number;
    };
    const safeFame = Math.max(0, Math.min(200, Math.round(Number(bonusFame) || 0)));
    const safeCoins = Math.max(0, Math.min(1000, Math.round(Number(bonusCoins) || 0)));
    store.profile.fame += safeFame;
    store.profile.cash += safeCoins;
    store.profile.followers += Math.round(safeFame * 4);
    for (const v of VENUES) {
      if (v.fameRequired <= store.profile.fame && !store.profile.unlockedVenueIds.includes(v.id)) {
        store.profile.unlockedVenueIds.push(v.id);
      }
    }
    syncPlayerRanking(store);
    saveStore(store);
    res.json({ profile: store.profile, rankings: store.rankings });
  });

  // Serve Vite middleware in dev or built static files in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cypha Arena server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
