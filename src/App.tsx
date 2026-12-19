import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Library, Moon, Sparkles, Sun } from 'lucide-react';
import {
  exportCatalogToM3U8,
  exportJellyfinCatalogJson,
  parseJellyfinCatalogJson,
  parseM3U8Playlist,
} from '@/core/catalog-io';
import {
  addMediaItem,
  addWatchNote,
  deleteWatchNote,
  loadJellyfinState,
  mergeImportedItems,
  saveJellyfinState,
  toggleFavorite,
  toggleWatched,
  updateItemLocalFile,
  updateItemSubtitles,
  updateResumePosition,
} from '@/core/storage';
import type {
  CuratedFilmPlan,
  JellyfinState,
  MediaItem,
  PlaybackSpeed,
} from '@/core/types';
import { buildCatalogItemFromCuratedPlan } from '@/nimi/curator';
import { attachJellyfinLibraryIntegrationProvider } from '@/nimi/library-provider';
import {
  attachPassiveNimiLifecycle,
  type RequireRuntimeFn,
} from '@/nimi/runtime';
import { AddMediaModal } from './components/AddMediaModal';
import { FilmCuratorDrawer } from './components/FilmCuratorDrawer';
import { JellyfinLogo } from './components/JellyfinLogo';
import { LibraryWorkspace } from './components/LibraryWorkspace';
import { TheaterWorkspace } from './components/TheaterWorkspace';

type ActiveView = 'library' | 'theater';

interface AppProps {
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export const App: React.FC<AppProps> = ({ requireRuntimeFn }) => {
  const [state, setState] = useState<JellyfinState>(() => loadJellyfinState());
  const [activeView, setActiveView] = useState<ActiveView>('library');
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<{
    readonly kind: 'ok' | 'err';
    readonly text: string;
  } | null>(null);

  // Ephemeral local ObjectURLs for dropped browser video files (keyed by itemId)
  const [localVideoMap, setLocalVideoMap] = useState<
    Record<string, { readonly url: string; readonly name: string }>
  >({});
  const stateRef = useRef<JellyfinState>(state);
  const localVideoMapRef = useRef(localVideoMap);

  useEffect(() => {
    stateRef.current = state;
    saveJellyfinState(state);
  }, [state]);

  useEffect(() => {
    localVideoMapRef.current = localVideoMap;
  }, [localVideoMap]);

  // Revoke any created local video ObjectURLs on unmount
  useEffect(() => {
    return () => {
      for (const entry of Object.values(localVideoMapRef.current)) {
        URL.revokeObjectURL(entry.url);
      }
    };
  }, []);

  // Passively attach Nimi v2 lifecycle & integration provider (NEVER calls requireNimiRuntime on boot).
  // Retains all local cinema items, resume timestamps, subtitles, and watch notes across disconnects.
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle();
    const detachIntegration = attachJellyfinLibraryIntegrationProvider({
      reader: { readState: () => stateRef.current },
    });
    return () => {
      detachLifecycle();
      detachIntegration();
    };
  }, []);

  const activeItem = useMemo(
    () =>
      state.items.find((item) => item.id === state.activeItemId) ??
      state.items[0],
    [state.items, state.activeItemId],
  );

  const handlePlayInTheater = useCallback((itemId: string) => {
    setState((prev) => ({ ...prev, activeItemId: itemId }));
    setActiveView('theater');
  }, []);

  const handleSelectItem = useCallback((itemId: string) => {
    setState((prev) => ({ ...prev, activeItemId: itemId }));
  }, []);

  const handleUpdateResume = useCallback((itemId: string, seconds: number) => {
    setState((prev) => updateResumePosition(prev, itemId, seconds));
  }, []);

  const handleToggleFavorite = useCallback((itemId: string) => {
    setState((prev) => toggleFavorite(prev, itemId));
  }, []);

  const handleToggleWatched = useCallback((itemId: string) => {
    setState((prev) => toggleWatched(prev, itemId));
  }, []);

  const handleChangeSpeed = useCallback((speed: PlaybackSpeed) => {
    setState((prev) => ({ ...prev, playbackSpeed: speed }));
  }, []);

  const handleToggleSubtitles = useCallback(() => {
    setState((prev) => ({ ...prev, subtitlesEnabled: !prev.subtitlesEnabled }));
  }, []);

  const handleLoadLocalVideo = useCallback((itemId: string, file: File) => {
    const objectUrl = URL.createObjectURL(file);
    setLocalVideoMap((prev) => {
      const existing = prev[itemId];
      if (existing) URL.revokeObjectURL(existing.url);
      return {
        ...prev,
        [itemId]: { url: objectUrl, name: file.name },
      };
    });
    setState((prev) => updateItemLocalFile(prev, itemId, file.name));
  }, []);

  const handleUpdateLocalDuration = useCallback(
    (itemId: string, fileName: string, durationSec: number) => {
      setState((prev) => updateItemLocalFile(prev, itemId, fileName, durationSec));
    },
    [],
  );

  const handleLoadSubtitles = useCallback(
    (itemId: string, vttContent: string) => {
      setState((prev) => updateItemSubtitles(prev, itemId, vttContent));
    },
    [],
  );

  const handleAddNote = useCallback(
    (itemId: string, timestampSec: number, text: string, author: string) => {
      setState((prev) => addWatchNote(prev, itemId, timestampSec, text, author));
    },
    [],
  );

  const handleDeleteNote = useCallback((itemId: string, noteId: string) => {
    setState((prev) => deleteWatchNote(prev, itemId, noteId));
  }, []);

  const handleAddLocalMediaItem = useCallback(
    (item: MediaItem, localVideoFile?: File) => {
      setState((prev) => addMediaItem(prev, item));
      if (localVideoFile) {
        const objectUrl = URL.createObjectURL(localVideoFile);
        setLocalVideoMap((prev) => ({
          ...prev,
          [item.id]: { url: objectUrl, name: localVideoFile.name },
        }));
        setActiveView('theater');
      }
    },
    [],
  );

  const handleSaveCuratedPlan = useCallback((plan: CuratedFilmPlan): MediaItem => {
    const newItem = buildCatalogItemFromCuratedPlan(plan);
    setState((prev) => addMediaItem(prev, newItem));
    return newItem;
  }, []);

  const handleExportCatalogJson = useCallback(() => {
    const json = exportJellyfinCatalogJson(stateRef.current);
    triggerDownload(
      'home-cinema.jellyfin-catalog.json',
      json,
      'application/json;charset=utf-8',
    );
  }, []);

  const handleExportM3U8 = useCallback(() => {
    const m3u8 = exportCatalogToM3U8(
      stateRef.current.items,
      stateRef.current.serverName,
    );
    triggerDownload(
      'jellyfin-home-cinema.m3u8',
      m3u8,
      'application/vnd.apple.mpegurl;charset=utf-8',
    );
  }, []);

  const handleImportFile = useCallback(async (file: File) => {
    try {
      const content = await file.text();
      const lower = file.name.toLowerCase();
      let importedItems: readonly MediaItem[];
      let serverName: string | undefined;

      if (lower.endsWith('.m3u8') || lower.endsWith('.m3u') || content.trimStart().startsWith('#EXTM3U')) {
        importedItems = parseM3U8Playlist(content);
      } else {
        const result = parseJellyfinCatalogJson(content);
        importedItems = result.items;
        serverName = result.serverName;
      }

      let addedCount = 0;
      setState((prev) => {
        const merged = mergeImportedItems(prev, importedItems, serverName);
        addedCount = merged.addedCount;
        return merged.state;
      });
      setImportNotice({
        kind: 'ok',
        text:
          addedCount > 0
            ? `Imported ${addedCount} new title${addedCount === 1 ? '' : 's'} from ${file.name}.`
            : `All ${importedItems.length} title${importedItems.length === 1 ? '' : 's'} in ${file.name} are already in your library.`,
      });
    } catch (error) {
      setImportNotice({
        kind: 'err',
        text: error instanceof Error ? error.message : 'Could not import catalog file.',
      });
    }
  }, []);

  const activeLocalVideo = activeItem ? localVideoMap[activeItem.id] : undefined;

  return (
    <div
      className={`flex min-h-full flex-col ${
        state.theme === 'light' ? 'jf-light' : ''
      }`}
      style={{
        backgroundColor: 'var(--jf-bg)',
        color: 'var(--jf-text)',
      }}
    >
      {/* Clean Jellyfin Home Cinema Top Bar (Zero permanent Nimi status chrome) */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor:
            state.theme === 'dark'
              ? 'rgba(11, 12, 18, 0.88)'
              : 'rgba(255, 255, 255, 0.9)',
          borderColor: 'var(--jf-border)',
        }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <JellyfinLogo size={28} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight">Jellyfin</h1>
                <span
                  data-testid="jf-item-count"
                  className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--jf-surface-muted)',
                    borderColor: 'var(--jf-border)',
                    color: 'var(--jf-cyan)',
                  }}
                >
                  {state.items.length} titles
                </span>
              </div>
              <p
                className="text-[11px] leading-tight"
                style={{ color: 'var(--jf-text-muted)' }}
              >
                {state.serverName}
              </p>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav
            aria-label="Primary Workspace Views"
            className="flex items-center rounded-xl border p-1"
            style={{
              backgroundColor: 'var(--jf-surface)',
              borderColor: 'var(--jf-border)',
            }}
          >
            <button
              type="button"
              data-testid="jf-nav-library"
              onClick={() => setActiveView('library')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
              style={
                activeView === 'library'
                  ? {
                      backgroundColor: 'var(--jf-accent-soft)',
                      color: 'var(--jf-cyan)',
                    }
                  : { color: 'var(--jf-text-muted)' }
              }
            >
              <Library className="h-3.5 w-3.5" />
              <span>Library</span>
            </button>
            <button
              type="button"
              data-testid="jf-nav-theater"
              onClick={() => setActiveView('theater')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
              style={
                activeView === 'theater'
                  ? {
                      backgroundColor: 'var(--jf-accent-soft)',
                      color: 'var(--jf-cyan)',
                    }
                  : { color: 'var(--jf-text-muted)' }
              }
            >
              <Clapperboard className="h-3.5 w-3.5" />
              <span>Theater</span>
            </button>
          </nav>

          {/* Actions: Theme + On-Demand AI Film Curator */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setState((prev) => ({
                  ...prev,
                  theme: prev.theme === 'dark' ? 'light' : 'dark',
                }))
              }
              aria-label={
                state.theme === 'dark'
                  ? 'Switch to Daylight mode'
                  : 'Switch to Cinema Dark mode'
              }
              className="rounded-xl border p-2 transition-colors"
              style={{
                backgroundColor: 'var(--jf-surface)',
                borderColor: 'var(--jf-border)',
                color: 'var(--jf-text-muted)',
              }}
            >
              {state.theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              data-testid="jf-open-ai-btn"
              onClick={() => setAiDrawerOpen(true)}
              className="jf-gradient-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-opacity hover:opacity-95"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Curator</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {activeView === 'library' ? (
          <LibraryWorkspace
            items={state.items}
            activeItemId={activeItem.id}
            onPlayInTheater={handlePlayInTheater}
            onToggleFavorite={handleToggleFavorite}
            onToggleWatched={handleToggleWatched}
            onOpenAddModal={() => setAddModalOpen(true)}
            onExportCatalogJson={handleExportCatalogJson}
            onExportM3U8={handleExportM3U8}
            onImportFile={handleImportFile}
            importNotice={importNotice}
          />
        ) : (
          <TheaterWorkspace
            item={activeItem}
            allItems={state.items}
            playbackSpeed={state.playbackSpeed}
            subtitlesEnabled={state.subtitlesEnabled}
            localVideoUrl={activeLocalVideo?.url ?? null}
            localVideoName={activeLocalVideo?.name ?? null}
            onSelectItem={handleSelectItem}
            onUpdateResume={handleUpdateResume}
            onChangeSpeed={handleChangeSpeed}
            onToggleSubtitles={handleToggleSubtitles}
            onToggleFavorite={handleToggleFavorite}
            onToggleWatched={handleToggleWatched}
            onLoadLocalVideo={handleLoadLocalVideo}
            onUpdateLocalDuration={handleUpdateLocalDuration}
            onLoadSubtitles={handleLoadSubtitles}
            onAddNote={handleAddNote}
            onDeleteNote={handleDeleteNote}
            onExportCatalogJson={handleExportCatalogJson}
            onExportM3U8={handleExportM3U8}
            onImportFile={handleImportFile}
          />
        )}
      </main>

      {/* Add Local Media Modal */}
      <AddMediaModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAddItem={handleAddLocalMediaItem}
      />

      {/* On-Demand AI Film Curator Slide-Over Drawer */}
      <FilmCuratorDrawer
        open={aiDrawerOpen}
        libraryItems={state.items}
        onClose={() => setAiDrawerOpen(false)}
        onSaveCuratedPlan={handleSaveCuratedPlan}
        onOpenInTheater={handlePlayInTheater}
        requireRuntimeFn={requireRuntimeFn}
      />
    </div>
  );
};
