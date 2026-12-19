import { createSeedJellyfinState } from './seed';
import type {
  JellyfinState,
  LibraryFilterOptions,
  MediaItem,
  PlaybackSpeed,
  WatchNote,
} from './types';

export const JELLYFIN_STORAGE_KEY = 'jellyfin.nimi.cinema.v1';

const VALID_SPEEDS = new Set<PlaybackSpeed>([0.75, 1, 1.25, 1.5, 2]);

export function loadJellyfinState(): JellyfinState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedJellyfinState();
  }
  try {
    const raw = window.localStorage.getItem(JELLYFIN_STORAGE_KEY);
    if (!raw) return createSeedJellyfinState();
    const parsed = JSON.parse(raw) as Partial<JellyfinState>;
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      return createSeedJellyfinState();
    }
    const items = parsed.items as MediaItem[];
    const activeExists = items.some((i) => i.id === parsed.activeItemId);
    const speed: PlaybackSpeed =
      typeof parsed.playbackSpeed === 'number' &&
      VALID_SPEEDS.has(parsed.playbackSpeed as PlaybackSpeed)
        ? (parsed.playbackSpeed as PlaybackSpeed)
        : 1;

    return {
      serverName:
        typeof parsed.serverName === 'string' && parsed.serverName.trim()
          ? parsed.serverName.trim()
          : 'Home Cinema · Local Studio',
      items,
      activeItemId: activeExists ? (parsed.activeItemId as string) : items[0].id,
      playbackSpeed: speed,
      subtitlesEnabled:
        typeof parsed.subtitlesEnabled === 'boolean'
          ? parsed.subtitlesEnabled
          : true,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
    };
  } catch {
    return createSeedJellyfinState();
  }
}

export function saveJellyfinState(state: JellyfinState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(JELLYFIN_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors in constrained environments.
  }
}

export function getProgressPercent(item: MediaItem): number {
  if (item.watched) return 100;
  if (item.runtimeSec <= 0) return 0;
  return Math.max(
    0,
    Math.min(100, Math.round((item.resumeSec / item.runtimeSec) * 100)),
  );
}

/**
 * Returns partially watched items for the Continue Watching rail, sorted by most recent playback.
 */
export function getContinueWatchingItems(
  items: readonly MediaItem[],
): MediaItem[] {
  return items
    .filter(
      (item) =>
        !item.watched && item.resumeSec > 0 && item.resumeSec < item.runtimeSec,
    )
    .sort((a, b) => {
      const timeA = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
      const timeB = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
      return timeB - timeA || b.resumeSec - a.resumeSec;
    });
}

export function collectAvailableGenres(items: readonly MediaItem[]): string[] {
  const genreSet = new Set<string>();
  for (const item of items) {
    for (const genre of item.genres) {
      if (genre.trim()) genreSet.add(genre.trim());
    }
  }
  return [...genreSet].sort((a, b) => a.localeCompare(b));
}

export function filterLibraryItems(
  items: readonly MediaItem[],
  options: LibraryFilterOptions = {},
): MediaItem[] {
  const query = (options.query ?? '').trim().toLowerCase();
  const genre = (options.genre ?? '').trim().toLowerCase();
  const kind = options.kind && options.kind !== 'all' ? options.kind : undefined;

  return items.filter((item) => {
    if (kind && item.kind !== kind) return false;
    if (options.favoritesOnly && !item.favorite) return false;
    if (
      genre &&
      genre !== 'all' &&
      !item.genres.some((g) => g.toLowerCase() === genre)
    ) {
      return false;
    }
    if (query) {
      const haystack = [
        item.title,
        item.director,
        item.overview,
        item.collectionTag ?? '',
        item.episodeLabel ?? '',
        item.videoCodec,
        item.audioCodec,
        String(item.year),
        ...item.genres,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function updateResumePosition(
  state: JellyfinState,
  itemId: string,
  seconds: number,
  playedAt = new Date().toISOString(),
): JellyfinState {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return {
    ...state,
    items: state.items.map((item) => {
      if (item.id !== itemId) return item;
      const clamped = Math.min(item.runtimeSec, safeSeconds);
      const completed = item.runtimeSec > 0 && clamped / item.runtimeSec >= 0.96;
      return {
        ...item,
        resumeSec: completed ? item.runtimeSec : clamped,
        watched: completed,
        lastPlayedAt: playedAt,
      };
    }),
  };
}

export function toggleFavorite(
  state: JellyfinState,
  itemId: string,
): JellyfinState {
  return {
    ...state,
    items: state.items.map((item) =>
      item.id === itemId ? { ...item, favorite: !item.favorite } : item,
    ),
  };
}

export function toggleWatched(
  state: JellyfinState,
  itemId: string,
): JellyfinState {
  return {
    ...state,
    items: state.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextWatched = !item.watched;
      return {
        ...item,
        watched: nextWatched,
        resumeSec: nextWatched ? item.runtimeSec : 0,
      };
    }),
  };
}

export function addWatchNote(
  state: JellyfinState,
  itemId: string,
  timestampSec: number,
  text: string,
  author = 'Viewer',
): JellyfinState {
  const cleanText = text.trim();
  if (!cleanText) return state;
  const note: WatchNote = {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestampSec: Math.max(0, Math.floor(timestampSec)),
    author: author.trim() || 'Viewer',
    text: cleanText.slice(0, 400),
    createdAt: new Date().toISOString(),
  };

  return {
    ...state,
    items: state.items.map((item) =>
      item.id === itemId
        ? {
            ...item,
            notes: [...item.notes, note].sort(
              (a, b) => a.timestampSec - b.timestampSec,
            ),
          }
        : item,
    ),
  };
}

export function deleteWatchNote(
  state: JellyfinState,
  itemId: string,
  noteId: string,
): JellyfinState {
  return {
    ...state,
    items: state.items.map((item) =>
      item.id === itemId
        ? { ...item, notes: item.notes.filter((n) => n.id !== noteId) }
        : item,
    ),
  };
}

export function updateItemSubtitles(
  state: JellyfinState,
  itemId: string,
  subtitlesVtt: string,
): JellyfinState {
  return {
    ...state,
    items: state.items.map((item) =>
      item.id === itemId ? { ...item, subtitlesVtt } : item,
    ),
  };
}

export function updateItemLocalFile(
  state: JellyfinState,
  itemId: string,
  localFileName: string,
  durationSec?: number,
): JellyfinState {
  return {
    ...state,
    items: state.items.map((item) => {
      if (item.id !== itemId) return item;
      const nextRuntime =
        durationSec && Number.isFinite(durationSec) && durationSec >= 10
          ? Math.round(durationSec)
          : item.runtimeSec;
      return {
        ...item,
        localFileName,
        runtimeSec: nextRuntime,
        resumeSec: Math.min(item.resumeSec, nextRuntime),
      };
    }),
  };
}

export function addMediaItem(
  state: JellyfinState,
  item: MediaItem,
): JellyfinState {
  const existingIds = new Set(state.items.map((i) => i.id));
  const uniqueId = existingIds.has(item.id)
    ? `${item.id}-${Date.now().toString(36)}`
    : item.id;
  const nextItem: MediaItem = { ...item, id: uniqueId };
  return {
    ...state,
    items: [nextItem, ...state.items],
    activeItemId: uniqueId,
  };
}

export function removeMediaItem(
  state: JellyfinState,
  itemId: string,
): JellyfinState {
  const nextItems = state.items.filter((i) => i.id !== itemId);
  if (nextItems.length === 0) return state;
  const nextActive =
    state.activeItemId === itemId ? nextItems[0].id : state.activeItemId;
  return {
    ...state,
    items: nextItems,
    activeItemId: nextActive,
  };
}

export function mergeImportedItems(
  state: JellyfinState,
  imported: readonly MediaItem[],
  serverName?: string,
): { readonly state: JellyfinState; readonly addedCount: number } {
  const existingById = new Set(state.items.map((i) => i.id));
  const existingByTitleYear = new Set(
    state.items.map((i) => `${i.title.toLowerCase()}::${i.year}`),
  );

  const additions: MediaItem[] = [];
  for (const item of imported) {
    const sig = `${item.title.toLowerCase()}::${item.year}`;
    if (existingById.has(item.id) || existingByTitleYear.has(sig)) {
      continue;
    }
    existingById.add(item.id);
    existingByTitleYear.add(sig);
    additions.push(item);
  }

  return {
    addedCount: additions.length,
    state: {
      ...state,
      ...(serverName ? { serverName } : {}),
      items: [...additions, ...state.items],
    },
  };
}
