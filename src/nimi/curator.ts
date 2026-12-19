import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import type {
  AudioCodec,
  CuratedFilmPlan,
  MediaItem,
  MediaKind,
  PosterMotif,
  VideoCodec,
} from '@/core/types';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const CINEMA_CURATOR_SLOT_ID = 'cinema_curator';
export const CINEMA_CURATOR_MAX_TOKENS = 2048;

export type FilmCuratorOutcome =
  | {
      readonly status: 'completed';
      readonly rawText: string;
      readonly plan: CuratedFilmPlan;
    }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

const VALID_KINDS = new Set<MediaKind>(['movie', 'series', 'music', 'collection']);
const VALID_VIDEO_CODECS = new Set<VideoCodec>([
  '4K DV',
  '4K HDR10',
  'AV1 4K',
  '1080p HEVC',
  'FLAC 24-bit',
  'DSD Stereo',
]);
const VALID_AUDIO_CODECS = new Set<AudioCodec>([
  'Dolby Atmos',
  'DTS-HD MA',
  'TrueHD 7.1',
  'FLAC 2.0',
  'AAC 5.1',
]);

export function buildFilmCuratorMessages(options: {
  readonly prompt: string;
  readonly libraryItems: readonly MediaItem[];
}): readonly NimiLocalAppTextMessage[] {
  const catalogSummary = options.libraryItems
    .slice(0, 12)
    .map(
      (item) =>
        `- "${item.title}" (${item.year}, ${item.kind}, ${item.genres.join('/')}, ${item.videoCodec}, favorite=${item.favorite}, watched=${item.watched})`,
    )
    .join('\n');

  const systemText = [
    'You are the Jellyfin AI Film Curator & Watchlist Concierge.',
    'Curate a standout featured film/show/concert addition and double-feature pairing tailored to the viewer request and existing home cinema shelves.',
    'Respond with ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "collectionTitle": "short double-feature or curated collection name",',
    '  "moodTag": "2-4 word cinema mood tag",',
    '  "curatorialNote": "2 sentence curator introduction",',
    '  "featuredFilm": {',
    '    "title": "film or concert title",',
    '    "year": 2024,',
    '    "kind": "movie|series|music|collection",',
    '    "runtimeMin": 118,',
    '    "genres": ["Sci-Fi", "Neo-Noir"],',
    '    "director": "director or artist name",',
    '    "overview": "2-3 sentence synopsis",',
    '    "videoCodec": "4K DV|4K HDR10|AV1 4K|1080p HEVC|FLAC 24-bit|DSD Stereo",',
    '    "audioCodec": "Dolby Atmos|DTS-HD MA|TrueHD 7.1|FLAC 2.0|AAC 5.1",',
    '    "contentRating": "PG-13",',
    '    "rating": 8.6',
    '  },',
    '  "doubleFeatureTitle": "companion title for the double-feature evening",',
    '  "pairingReason": "concise thematic or audiovisual reason why the two pair well",',
    '  "watchOrderNotes": [',
    '    "first film-study or watch-party observation",',
    '    "second discussion prompt or sound/lighting cue to notice"',
    '  ]',
    '}',
    'Return valid JSON only without markdown prose outside the JSON.',
  ].join('\n');

  const userText = [
    'Current Jellyfin Home Cinema Library:',
    catalogSummary || '(empty library)',
    '',
    `Viewer Curation Request: ${options.prompt.trim().slice(0, 1600)}`,
  ].join('\n');

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userText },
  ];
}

function tryExtractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidates: string[] = [];

  const fenceMatch = trimmed.match(/```(?:json)?\s*\r?\n([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidates.push(fenceMatch[1].trim());
  }

  candidates.push(trimmed);

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next JSON extraction candidate.
    }
  }
  return null;
}

/**
 * Strictly parses structured JSON produced by the AI Film Curator into a
 * validated `CuratedFilmPlan`. Returns `null` for empty or malformed output
 * (never fakes success).
 */
export function parseFilmCuratorResponse(rawText: string): CuratedFilmPlan | null {
  const obj = tryExtractJsonObject(rawText);
  if (!obj) return null;

  const collectionTitle =
    typeof obj.collectionTitle === 'string' && obj.collectionTitle.trim()
      ? obj.collectionTitle.trim().slice(0, 96)
      : '';
  const curatorialNote =
    typeof obj.curatorialNote === 'string' && obj.curatorialNote.trim()
      ? obj.curatorialNote.trim().slice(0, 320)
      : '';
  const featuredRaw = obj.featuredFilm;

  if (
    !collectionTitle ||
    !curatorialNote ||
    !featuredRaw ||
    typeof featuredRaw !== 'object' ||
    Array.isArray(featuredRaw)
  ) {
    return null;
  }

  const featured = featuredRaw as Record<string, unknown>;
  const title =
    typeof featured.title === 'string' && featured.title.trim()
      ? featured.title.trim().slice(0, 120)
      : '';
  const overview =
    typeof featured.overview === 'string' && featured.overview.trim()
      ? featured.overview.trim().slice(0, 500)
      : '';

  if (!title || !overview) {
    return null;
  }

  const kind: MediaKind =
    typeof featured.kind === 'string' &&
    VALID_KINDS.has(featured.kind as MediaKind)
      ? (featured.kind as MediaKind)
      : 'movie';

  const year =
    typeof featured.year === 'number' &&
    Number.isFinite(featured.year) &&
    featured.year >= 1895 &&
    featured.year <= 2100
      ? Math.round(featured.year)
      : new Date().getFullYear();

  const runtimeMin =
    typeof featured.runtimeMin === 'number' &&
    Number.isFinite(featured.runtimeMin) &&
    featured.runtimeMin >= 15 &&
    featured.runtimeMin <= 480
      ? Math.round(featured.runtimeMin)
      : 112;

  const genres = Array.isArray(featured.genres)
    ? featured.genres
        .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        .map((g) => g.trim().slice(0, 28))
        .slice(0, 4)
    : ['Cinema'];

  const director =
    typeof featured.director === 'string' && featured.director.trim()
      ? featured.director.trim().slice(0, 80)
      : 'Independent Director';

  const videoCodec: VideoCodec =
    typeof featured.videoCodec === 'string' &&
    VALID_VIDEO_CODECS.has(featured.videoCodec as VideoCodec)
      ? (featured.videoCodec as VideoCodec)
      : kind === 'music'
        ? 'FLAC 24-bit'
        : '4K HDR10';

  const audioCodec: AudioCodec =
    typeof featured.audioCodec === 'string' &&
    VALID_AUDIO_CODECS.has(featured.audioCodec as AudioCodec)
      ? (featured.audioCodec as AudioCodec)
      : kind === 'music'
        ? 'FLAC 2.0'
        : 'Dolby Atmos';

  const contentRating =
    typeof featured.contentRating === 'string' && featured.contentRating.trim()
      ? featured.contentRating.trim().slice(0, 14)
      : 'PG-13';

  const rating =
    typeof featured.rating === 'number' && Number.isFinite(featured.rating)
      ? Math.max(1, Math.min(10, Number(featured.rating.toFixed(1))))
      : 8.6;

  const doubleFeatureTitle =
    typeof obj.doubleFeatureTitle === 'string' && obj.doubleFeatureTitle.trim()
      ? obj.doubleFeatureTitle.trim().slice(0, 110)
      : 'Companion Double-Feature Selection';

  const pairingReason =
    typeof obj.pairingReason === 'string' && obj.pairingReason.trim()
      ? obj.pairingReason.trim().slice(0, 280)
      : 'Paired for complementary visual framing and atmospheric score.';

  const moodTag =
    typeof obj.moodTag === 'string' && obj.moodTag.trim()
      ? obj.moodTag.trim().slice(0, 40)
      : 'Curated Feature';

  const watchOrderNotes = Array.isArray(obj.watchOrderNotes)
    ? obj.watchOrderNotes
        .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
        .map((n) => n.trim().slice(0, 240))
        .slice(0, 5)
    : [curatorialNote];

  return {
    collectionTitle,
    moodTag,
    curatorialNote,
    featuredFilm: {
      title,
      year,
      kind,
      runtimeMin,
      genres: genres.length > 0 ? genres : ['Cinema'],
      director,
      overview,
      videoCodec,
      audioCodec,
      contentRating,
      rating,
    },
    doubleFeatureTitle,
    pairingReason,
    watchOrderNotes: watchOrderNotes.length > 0 ? watchOrderNotes : [curatorialNote],
  };
}

/**
 * Converts a validated `CuratedFilmPlan` into a complete `MediaItem` with
 * procedural poster theme, chapters, intro WebVTT subtitles, and curator film notes.
 */
export function buildCatalogItemFromCuratedPlan(plan: CuratedFilmPlan): MediaItem {
  const { featuredFilm } = plan;
  const runtimeSec = featuredFilm.runtimeMin * 60;
  const slug =
    featuredFilm.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'curated-film';
  const id = `jf-ai-${slug}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();

  const motifByKind: Record<MediaKind, PosterMotif> = {
    movie: 'orbit',
    series: 'prism',
    music: 'vinyl',
    collection: 'noir',
  };

  const palettes: Record<MediaKind, readonly [string, string, string]> = {
    movie: ['#181030', '#aa5cc3', '#00a4dc'],
    series: ['#0f1a2e', '#00a4dc', '#818cf8'],
    music: ['#18122b', '#2dd4bf', '#aa5cc3'],
    collection: ['#1c1124', '#c084fc', '#38bdf8'],
  };

  const notes = [
    {
      id: `${id}-note-pair`,
      timestampSec: 0,
      author: 'AI Film Curator',
      text: `Double-Feature Pairing: "${plan.doubleFeatureTitle}" — ${plan.pairingReason}`,
      createdAt: now,
    },
    ...plan.watchOrderNotes.map((noteText, idx) => ({
      id: `${id}-note-${idx + 1}`,
      timestampSec: Math.floor(runtimeSec * ((idx + 1) * 0.22)),
      author: 'AI Film Curator',
      text: noteText,
      createdAt: now,
    })),
  ];

  const subtitlesVtt = [
    'WEBVTT',
    '',
    '1',
    '00:00:00.500 --> 00:00:07.500',
    `Curated Feature: ${featuredFilm.title} (${featuredFilm.year}) · ${plan.collectionTitle}`,
    '',
    '2',
    '00:00:08.000 --> 00:00:16.000',
    `Double-Feature Companion: ${plan.doubleFeatureTitle}`,
    '',
  ].join('\n');

  return {
    id,
    title: featuredFilm.title,
    kind: featuredFilm.kind,
    year: featuredFilm.year,
    runtimeSec,
    resumeSec: 0,
    watched: false,
    favorite: false,
    rating: featuredFilm.rating,
    contentRating: featuredFilm.contentRating,
    genres: [...featuredFilm.genres],
    director: featuredFilm.director,
    overview: `${featuredFilm.overview} Double-feature companion: ${plan.doubleFeatureTitle}.`,
    videoCodec: featuredFilm.videoCodec,
    audioCodec: featuredFilm.audioCodec,
    collectionTag: plan.collectionTitle,
    posterPalette: palettes[featuredFilm.kind],
    posterMotif: motifByKind[featuredFilm.kind],
    chapters: [
      { id: `${id}-ch-1`, title: 'I. Opening Sequence', startSec: 0 },
      {
        id: `${id}-ch-2`,
        title: 'II. Turning Point',
        startSec: Math.floor(runtimeSec * 0.34),
      },
      {
        id: `${id}-ch-3`,
        title: 'III. Climax & Discussion',
        startSec: Math.floor(runtimeSec * 0.74),
      },
    ],
    subtitlesVtt,
    notes,
    source: 'ai-curator',
    addedAt: now,
  };
}

/**
 * Invokes the optional `cinema_curator` (`text.generate`) model slot on demand.
 * Gates with `requireNimiRuntime({ feature: 'AI Film Curator', slotId: 'cinema_curator' })`
 * (omitting `action`) and streams text generation with `maxTokens: 2048`.
 */
export async function runFilmCurator(options: {
  readonly prompt: string;
  readonly libraryItems: readonly MediaItem[];
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<FilmCuratorOutcome> {
  const cleanPrompt = options.prompt.trim();
  if (!cleanPrompt) {
    return {
      status: 'failed',
      message: 'Describe a mood, genre, or double-feature idea—or use the sample prompt.',
      partialText: '',
    };
  }

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'AI Film Curator',
    slotId: CINEMA_CURATOR_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  const messages = buildFilmCuratorMessages({
    prompt: cleanPrompt,
    libraryItems: options.libraryItems,
  });

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: CINEMA_CURATOR_SLOT_ID },
      messages: [...messages],
      maxTokens: CINEMA_CURATOR_MAX_TOKENS,
      temperature: 0.4,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI Film Curator request failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        const plan = parseFilmCuratorResponse(accumulated);
        if (!plan) {
          return {
            status: 'failed',
            message:
              'Model response did not contain a valid curated film recommendation JSON.',
            partialText: accumulated,
          };
        }
        return {
          status: 'completed',
          rawText: accumulated.trim(),
          plan,
        };
      }
    }

    if (cancelled) {
      return { status: 'cancelled', partialText: accumulated };
    }

    const plan = parseFilmCuratorResponse(accumulated);
    if (!plan) {
      return {
        status: 'failed',
        message:
          'Model finished without returning a valid curated film recommendation JSON.',
        partialText: accumulated,
      };
    }

    return {
      status: 'completed',
      rawText: accumulated.trim(),
      plan,
    };
  } catch (error) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal?.removeEventListener('abort', triggerCancel);
  }
}
