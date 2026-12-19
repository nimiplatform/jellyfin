import type {
  AudioCodec,
  ChapterMarker,
  JellyfinState,
  MediaItem,
  MediaKind,
  PosterMotif,
  VideoCodec,
  WatchNote,
} from './types';

export const JELLYFIN_CATALOG_SCHEMA = 'jellyfin-nimi-catalog/v1';

export interface JellyfinCatalogExport {
  readonly schema: typeof JELLYFIN_CATALOG_SCHEMA;
  readonly exportedAt: string;
  readonly serverName: string;
  readonly itemCount: number;
  readonly items: readonly MediaItem[];
}

export interface CatalogImportResult {
  readonly serverName?: string;
  readonly items: readonly MediaItem[];
}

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
const VALID_MOTIFS = new Set<PosterMotif>([
  'prism',
  'horizon',
  'orbit',
  'neon',
  'vinyl',
  'noir',
]);

const DEFAULT_PALETTES: readonly (readonly [string, string, string])[] = [
  ['#1d1135', '#aa5cc3', '#00a4dc'],
  ['#10192b', '#00a4dc', '#38bdf8'],
  ['#23122d', '#c084fc', '#f472b6'],
  ['#111c26', '#2dd4bf', '#6366f1'],
  ['#22151f', '#fb7185', '#aa5cc3'],
];

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'media-item'
  );
}

function pickPalette(seed: string): readonly [string, string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return DEFAULT_PALETTES[hash % DEFAULT_PALETTES.length];
}

function sanitizeChapters(raw: unknown): ChapterMarker[] {
  if (!Array.isArray(raw)) return [];
  const chapters: ChapterMarker[] = [];
  for (let i = 0; i < raw.length && chapters.length < 32; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    const startSec =
      typeof rec.startSec === 'number' && Number.isFinite(rec.startSec)
        ? Math.max(0, Math.floor(rec.startSec))
        : 0;
    if (!title) continue;
    chapters.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `ch-${i + 1}`,
      title: title.slice(0, 80),
      startSec,
    });
  }
  return chapters.sort((a, b) => a.startSec - b.startSec);
}

function sanitizeNotes(raw: unknown): WatchNote[] {
  if (!Array.isArray(raw)) return [];
  const notes: WatchNote[] = [];
  for (let i = 0; i < raw.length && notes.length < 64; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (!text) continue;
    const timestampSec =
      typeof rec.timestampSec === 'number' && Number.isFinite(rec.timestampSec)
        ? Math.max(0, Math.floor(rec.timestampSec))
        : 0;
    notes.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id.trim()
          : `note-${i + 1}`,
      timestampSec,
      author:
        typeof rec.author === 'string' && rec.author.trim()
          ? rec.author.trim().slice(0, 48)
          : 'Viewer',
      text: text.slice(0, 400),
      createdAt:
        typeof rec.createdAt === 'string' && rec.createdAt.trim()
          ? rec.createdAt
          : new Date().toISOString(),
    });
  }
  return notes.sort((a, b) => a.timestampSec - b.timestampSec);
}

function normalizeImportedMediaItem(raw: unknown, idx: number): MediaItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;

  const title = typeof rec.title === 'string' ? rec.title.trim() : '';
  if (!title) return null;

  const kind: MediaKind =
    typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind as MediaKind)
      ? (rec.kind as MediaKind)
      : 'movie';

  const year =
    typeof rec.year === 'number' &&
    Number.isFinite(rec.year) &&
    rec.year >= 1895 &&
    rec.year <= 2100
      ? Math.round(rec.year)
      : new Date().getFullYear();

  const runtimeSec =
    typeof rec.runtimeSec === 'number' &&
    Number.isFinite(rec.runtimeSec) &&
    rec.runtimeSec >= 30
      ? Math.round(rec.runtimeSec)
      : 5400;

  const resumeSec =
    typeof rec.resumeSec === 'number' && Number.isFinite(rec.resumeSec)
      ? Math.max(0, Math.min(runtimeSec, Math.floor(rec.resumeSec)))
      : 0;

  const videoCodec: VideoCodec =
    typeof rec.videoCodec === 'string' &&
    VALID_VIDEO_CODECS.has(rec.videoCodec as VideoCodec)
      ? (rec.videoCodec as VideoCodec)
      : kind === 'music'
        ? 'FLAC 24-bit'
        : '4K HDR10';

  const audioCodec: AudioCodec =
    typeof rec.audioCodec === 'string' &&
    VALID_AUDIO_CODECS.has(rec.audioCodec as AudioCodec)
      ? (rec.audioCodec as AudioCodec)
      : kind === 'music'
        ? 'FLAC 2.0'
        : 'Dolby Atmos';

  const posterMotif: PosterMotif =
    typeof rec.posterMotif === 'string' &&
    VALID_MOTIFS.has(rec.posterMotif as PosterMotif)
      ? (rec.posterMotif as PosterMotif)
      : kind === 'music'
        ? 'vinyl'
        : 'prism';

  const genres = Array.isArray(rec.genres)
    ? rec.genres
        .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        .map((g) => g.trim().slice(0, 32))
        .slice(0, 6)
    : ['Cinema'];

  const rawPalette = rec.posterPalette;
  const posterPalette: readonly [string, string, string] =
    Array.isArray(rawPalette) &&
    rawPalette.length === 3 &&
    rawPalette.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c))
      ? [rawPalette[0], rawPalette[1], rawPalette[2]]
      : pickPalette(title);

  const rating =
    typeof rec.rating === 'number' && Number.isFinite(rec.rating)
      ? Math.max(1, Math.min(10, Number(rec.rating.toFixed(1))))
      : 8.2;

  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim().slice(0, 80)
      : `jf-import-${slugifyTitle(title)}-${idx + 1}`;

  const chapters = sanitizeChapters(rec.chapters);

  return {
    id,
    title: title.slice(0, 120),
    kind,
    year,
    runtimeSec,
    resumeSec,
    watched: Boolean(rec.watched),
    favorite: Boolean(rec.favorite),
    rating,
    contentRating:
      typeof rec.contentRating === 'string' && rec.contentRating.trim()
        ? rec.contentRating.trim().slice(0, 16)
        : 'NR',
    genres: genres.length > 0 ? genres : ['Cinema'],
    director:
      typeof rec.director === 'string' && rec.director.trim()
        ? rec.director.trim().slice(0, 80)
        : 'Independent Studio',
    overview:
      typeof rec.overview === 'string' && rec.overview.trim()
        ? rec.overview.trim().slice(0, 600)
        : 'Imported into your personal Jellyfin Home Cinema library.',
    videoCodec,
    audioCodec,
    ...(typeof rec.collectionTag === 'string' && rec.collectionTag.trim()
      ? { collectionTag: rec.collectionTag.trim().slice(0, 64) }
      : {}),
    ...(typeof rec.episodeLabel === 'string' && rec.episodeLabel.trim()
      ? { episodeLabel: rec.episodeLabel.trim().slice(0, 64) }
      : {}),
    posterPalette,
    posterMotif,
    chapters:
      chapters.length > 0
        ? chapters
        : [
            { id: `${id}-ch-1`, title: 'Opening', startSec: 0 },
            {
              id: `${id}-ch-2`,
              title: 'Act II',
              startSec: Math.floor(runtimeSec * 0.35),
            },
            {
              id: `${id}-ch-3`,
              title: 'Finale',
              startSec: Math.floor(runtimeSec * 0.78),
            },
          ],
    subtitlesVtt:
      typeof rec.subtitlesVtt === 'string' && rec.subtitlesVtt.trim()
        ? rec.subtitlesVtt
        : `WEBVTT\n\n1\n00:00:02.000 --> 00:00:08.000\n${title} (${year})\n`,
    notes: sanitizeNotes(rec.notes),
    source:
      rec.source === 'library' ||
      rec.source === 'local-file' ||
      rec.source === 'ai-curator' ||
      rec.source === 'imported'
        ? rec.source
        : 'imported',
    ...(typeof rec.localFileName === 'string' && rec.localFileName.trim()
      ? { localFileName: rec.localFileName.trim().slice(0, 160) }
      : {}),
    addedAt:
      typeof rec.addedAt === 'string' && rec.addedAt.trim()
        ? rec.addedAt
        : new Date().toISOString(),
    ...(typeof rec.lastPlayedAt === 'string' && rec.lastPlayedAt.trim()
      ? { lastPlayedAt: rec.lastPlayedAt }
      : {}),
  };
}

/**
 * Serializes the Jellyfin workspace into a portable `.jellyfin-catalog.json` document.
 */
export function exportJellyfinCatalogJson(state: JellyfinState): string {
  const payload: JellyfinCatalogExport = {
    schema: JELLYFIN_CATALOG_SCHEMA,
    exportedAt: new Date().toISOString(),
    serverName: state.serverName,
    itemCount: state.items.length,
    items: state.items,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates a `.jellyfin-catalog.json` string. Throws an Error if malformed.
 */
export function parseJellyfinCatalogJson(rawJson: string): CatalogImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Expected a valid .jellyfin-catalog.json export.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Catalog JSON must be an object containing an items array.');
  }

  const record = parsed as Record<string, unknown>;
  if (
    record.schema !== undefined &&
    record.schema !== JELLYFIN_CATALOG_SCHEMA
  ) {
    throw new Error(
      `Unsupported catalog schema "${String(record.schema)}". Expected "${JELLYFIN_CATALOG_SCHEMA}".`,
    );
  }

  if (!Array.isArray(record.items)) {
    throw new Error('Catalog JSON is missing an "items" array.');
  }

  const items: MediaItem[] = [];
  for (let i = 0; i < record.items.length; i += 1) {
    const normalized = normalizeImportedMediaItem(record.items[i], i);
    if (normalized) items.push(normalized);
  }

  if (items.length === 0) {
    throw new Error('Catalog JSON did not contain any valid media items.');
  }

  return {
    ...(typeof record.serverName === 'string' && record.serverName.trim()
      ? { serverName: record.serverName.trim().slice(0, 80) }
      : {}),
    items,
  };
}

/**
 * Exports catalog items to a standards-compliant `#EXTM3U` / `.m3u8` playlist
 * preserving duration, title, year, director, category group, and resume start-time.
 */
export function exportCatalogToM3U8(
  items: readonly MediaItem[],
  playlistName = 'Jellyfin Home Cinema',
): string {
  const lines: string[] = ['#EXTM3U', `#PLAYLIST:${playlistName}`];

  for (const item of items) {
    const display = `${item.title} (${item.year}) - ${item.director}`;
    lines.push(
      `#EXTINF:${Math.round(item.runtimeSec)} jf-id="${item.id}" jf-kind="${item.kind}" jf-codec="${item.videoCodec}",${display}`,
    );
    lines.push(`#EXTGRP:${item.kind}`);
    if (item.resumeSec > 0 && !item.watched) {
      lines.push(`#EXTVLCOPT:start-time=${Math.floor(item.resumeSec)}`);
    }
    const filename =
      item.localFileName ||
      `${slugifyTitle(item.title)}.${item.kind === 'music' ? 'flac' : 'mkv'}`;
    lines.push(`file:///media/${item.kind}/${filename}`);
  }

  return `${lines.join('\n')}\n`;
}

function mapGroupToKind(group: string | undefined): MediaKind {
  const normalized = (group ?? '').trim().toLowerCase();
  if (normalized === 'series' || normalized.includes('tv') || normalized.includes('show')) {
    return 'series';
  }
  if (normalized === 'music' || normalized.includes('concert') || normalized.includes('audio')) {
    return 'music';
  }
  if (normalized === 'collection' || normalized.includes('anthology')) {
    return 'collection';
  }
  return 'movie';
}

/**
 * Parses an `#EXTM3U` / `.m3u8` playlist into importable Jellyfin `MediaItem` entries.
 */
export function parseM3U8Playlist(content: string): MediaItem[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || !lines[0].startsWith('#EXTM3U')) {
    throw new Error('Invalid M3U8 playlist: file must begin with #EXTM3U.');
  }

  const items: MediaItem[] = [];
  let pendingDuration = 5400;
  let pendingTitle = '';
  let pendingYear = new Date().getFullYear();
  let pendingDirector = 'Playlist Import';
  let pendingKind: MediaKind = 'movie';
  let pendingResumeSec = 0;
  let pendingCodec: VideoCodec | undefined;

  const resetPending = () => {
    pendingDuration = 5400;
    pendingTitle = '';
    pendingYear = new Date().getFullYear();
    pendingDirector = 'Playlist Import';
    pendingKind = 'movie';
    pendingResumeSec = 0;
    pendingCodec = undefined;
  };

  for (const line of lines.slice(1)) {
    if (line.startsWith('#EXTINF:')) {
      const rest = line.slice('#EXTINF:'.length);
      const commaIdx = rest.indexOf(',');
      const metaPart = commaIdx >= 0 ? rest.slice(0, commaIdx) : rest;
      const labelPart = commaIdx >= 0 ? rest.slice(commaIdx + 1).trim() : '';

      const durMatch = metaPart.match(/^(-?\d+(?:\.\d+)?)/);
      if (durMatch) {
        const parsedDur = Number.parseFloat(durMatch[1]);
        if (Number.isFinite(parsedDur) && parsedDur >= 30) {
          pendingDuration = Math.round(parsedDur);
        }
      }

      const kindAttr = metaPart.match(/jf-kind="([^"]+)"/i);
      if (kindAttr) {
        pendingKind = mapGroupToKind(kindAttr[1]);
      }

      const codecAttr = metaPart.match(/jf-codec="([^"]+)"/i);
      if (codecAttr && VALID_VIDEO_CODECS.has(codecAttr[1] as VideoCodec)) {
        pendingCodec = codecAttr[1] as VideoCodec;
      }

      if (labelPart) {
        const titleYearDirector = labelPart.match(
          /^(.+?)\s*\((\d{4})\)\s*(?:[-—]\s*(.+))?$/,
        );
        if (titleYearDirector) {
          pendingTitle = titleYearDirector[1].trim();
          pendingYear = Number.parseInt(titleYearDirector[2], 10);
          if (titleYearDirector[3]) {
            pendingDirector = titleYearDirector[3].trim();
          }
        } else {
          pendingTitle = labelPart;
        }
      }
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      pendingKind = mapGroupToKind(line.slice('#EXTGRP:'.length));
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:start-time=')) {
      const startVal = Number.parseFloat(
        line.slice('#EXTVLCOPT:start-time='.length),
      );
      if (Number.isFinite(startVal) && startVal >= 0) {
        pendingResumeSec = Math.floor(startVal);
      }
      continue;
    }

    if (line.startsWith('#')) {
      continue;
    }

    // Media URI line commits the entry
    const fileSegment = decodeURIComponent(
      line.split('/').pop() ?? line.split('\\').pop() ?? line,
    );
    const derivedTitle =
      pendingTitle ||
      fileSegment.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim();

    if (derivedTitle) {
      const id = `jf-m3u8-${slugifyTitle(derivedTitle)}-${items.length + 1}`;
      const clampedResume = Math.min(pendingResumeSec, pendingDuration);
      items.push({
        id,
        title: derivedTitle.slice(0, 120),
        kind: pendingKind,
        year: pendingYear,
        runtimeSec: pendingDuration,
        resumeSec: clampedResume,
        watched: false,
        favorite: false,
        rating: 8.1,
        contentRating: 'NR',
        genres: [
          pendingKind === 'music'
            ? 'Live Session'
            : pendingKind === 'series'
              ? 'Series'
              : 'Playlist Import',
        ],
        director: pendingDirector,
        overview: `Imported from M3U8 playlist (${fileSegment}).`,
        videoCodec:
          pendingCodec ?? (pendingKind === 'music' ? 'FLAC 24-bit' : '1080p HEVC'),
        audioCodec: pendingKind === 'music' ? 'FLAC 2.0' : 'AAC 5.1',
        posterPalette: pickPalette(derivedTitle),
        posterMotif: pendingKind === 'music' ? 'vinyl' : 'horizon',
        chapters: [
          { id: `${id}-ch-1`, title: 'Opening', startSec: 0 },
          {
            id: `${id}-ch-2`,
            title: 'Midpoint',
            startSec: Math.floor(pendingDuration * 0.5),
          },
        ],
        subtitlesVtt: `WEBVTT\n\n1\n00:00:01.000 --> 00:00:07.000\n${derivedTitle} (${pendingYear})\n`,
        notes: [],
        source: 'imported',
        localFileName: fileSegment,
        addedAt: new Date().toISOString(),
        ...(clampedResume > 0 ? { lastPlayedAt: new Date().toISOString() } : {}),
      });
    }

    resetPending();
  }

  if (items.length === 0) {
    throw new Error('M3U8 playlist contained no playable media entries.');
  }

  return items;
}
