import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportCatalogToM3U8,
  exportJellyfinCatalogJson,
  JELLYFIN_CATALOG_SCHEMA,
  parseJellyfinCatalogJson,
  parseM3U8Playlist,
} from './catalog-io';
import { createSeedJellyfinState } from './seed';
import {
  addWatchNote,
  deleteWatchNote,
  filterLibraryItems,
  getContinueWatchingItems,
  getProgressPercent,
  JELLYFIN_STORAGE_KEY,
  loadJellyfinState,
  mergeImportedItems,
  saveJellyfinState,
  toggleFavorite,
  toggleWatched,
  updateResumePosition,
} from './storage';

describe('Continue Watching resume state, storage, and catalog/M3U8 I/O', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('tracks Continue Watching resume timestamps, sorts by recency, and marks watched near end', () => {
    let state = createSeedJellyfinState();
    const initialQueue = getContinueWatchingItems(state.items);
    expect(initialQueue.length).toBeGreaterThanOrEqual(3);
    expect(initialQueue[0].id).toBe('jf-solaris-meridian');

    // Resume an unwatched item at 15:20 and confirm it jumps to top of Continue Watching
    state = updateResumePosition(
      state,
      'jf-kyoto-acoustic',
      920,
      '2026-12-19T12:00:00.000Z',
    );
    const updatedQueue = getContinueWatchingItems(state.items);
    expect(updatedQueue[0].id).toBe('jf-kyoto-acoustic');
    expect(updatedQueue[0].resumeSec).toBe(920);
    expect(getProgressPercent(updatedQueue[0])).toBe(20);

    // Reaching >= 96% marks the title watched and removes it from Continue Watching
    state = updateResumePosition(
      state,
      'jf-kyoto-acoustic',
      4550,
      '2026-12-19T12:30:00.000Z',
    );
    const completed = state.items.find((i) => i.id === 'jf-kyoto-acoustic')!;
    expect(completed.watched).toBe(true);
    expect(completed.resumeSec).toBe(completed.runtimeSec);
    expect(
      getContinueWatchingItems(state.items).some(
        (i) => i.id === 'jf-kyoto-acoustic',
      ),
    ).toBe(false);
  });

  it('persists state, favorites, watched toggles, and timestamped notes to localStorage', () => {
    let state = createSeedJellyfinState();
    state = toggleFavorite(state, 'jf-signal-and-static');
    state = toggleWatched(state, 'jf-signal-and-static');
    state = addWatchNote(
      state,
      'jf-signal-and-static',
      642,
      'Great archival synth footage here.',
      'Alex',
    );
    saveJellyfinState(state);

    const raw = window.localStorage.getItem(JELLYFIN_STORAGE_KEY);
    expect(raw).toBeTruthy();

    const restored = loadJellyfinState();
    const target = restored.items.find((i) => i.id === 'jf-signal-and-static')!;
    expect(target.favorite).toBe(true);
    expect(target.watched).toBe(true);
    expect(target.notes).toHaveLength(1);
    expect(target.notes[0].timestampSec).toBe(642);
    expect(target.notes[0].author).toBe('Alex');

    const afterDelete = deleteWatchNote(
      restored,
      'jf-signal-and-static',
      target.notes[0].id,
    );
    expect(
      afterDelete.items.find((i) => i.id === 'jf-signal-and-static')!.notes,
    ).toHaveLength(0);
  });

  it('filters library items by kind, genre, favorites, and search query', () => {
    const state = createSeedJellyfinState();
    expect(
      filterLibraryItems(state.items, { kind: 'music' }).every(
        (i) => i.kind === 'music',
      ),
    ).toBe(true);
    expect(
      filterLibraryItems(state.items, { genre: 'Neo-Noir' }).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      filterLibraryItems(state.items, { query: 'Atmos', favoritesOnly: true })
        .some((i) => i.id === 'jf-solaris-meridian'),
    ).toBe(true);
  });

  it('round-trips .jellyfin-catalog.json export/import and deduplicates on merge', () => {
    const state = createSeedJellyfinState();
    const json = exportJellyfinCatalogJson(state);
    const parsedObj = JSON.parse(json) as { schema: string; itemCount: number };
    expect(parsedObj.schema).toBe(JELLYFIN_CATALOG_SCHEMA);
    expect(parsedObj.itemCount).toBe(state.items.length);

    const imported = parseJellyfinCatalogJson(json);
    expect(imported.items).toHaveLength(state.items.length);
    expect(imported.serverName).toBe(state.serverName);

    // Merging identical items adds 0 duplicates
    const dupMerge = mergeImportedItems(state, imported.items);
    expect(dupMerge.addedCount).toBe(0);

    // Adding a brand-new item in JSON merges cleanly
    const extraJson = JSON.stringify({
      schema: JELLYFIN_CATALOG_SCHEMA,
      items: [
        {
          id: 'jf-custom-export-1',
          title: 'Echoes of Sapporo',
          kind: 'movie',
          year: 2025,
          runtimeSec: 6300,
          resumeSec: 420,
          genres: ['Drama'],
        },
      ],
    });
    const extraParsed = parseJellyfinCatalogJson(extraJson);
    const merged = mergeImportedItems(state, extraParsed.items);
    expect(merged.addedCount).toBe(1);
    expect(merged.state.items).toHaveLength(state.items.length + 1);

    expect(() => parseJellyfinCatalogJson('not-json')).toThrow();
    expect(() =>
      parseJellyfinCatalogJson(JSON.stringify({ schema: 'wrong/v9', items: [] })),
    ).toThrow();
  });

  it('exports and imports #EXTM3U / .m3u8 playlists preserving resume start-time and kind', () => {
    const state = createSeedJellyfinState();
    const m3u8 = exportCatalogToM3U8(state.items.slice(0, 3), 'Cinema Night');
    expect(m3u8).toContain('#EXTM3U');
    expect(m3u8).toContain('#PLAYLIST:Cinema Night');
    expect(m3u8).toContain('#EXTVLCOPT:start-time=2300');

    const imported = parseM3U8Playlist(m3u8);
    expect(imported).toHaveLength(3);
    expect(imported[0].title).toBe('Solaris Meridian');
    expect(imported[0].year).toBe(2024);
    expect(imported[0].resumeSec).toBe(2300);
    expect(imported[2].kind).toBe('series');

    expect(() => parseM3U8Playlist('NOT AN M3U8')).toThrow();
  });
});
