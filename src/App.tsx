import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Film,
  FolderOpen,
  Home,
  Loader2,
  LogOut,
  Music,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import {
  fetchContinueWatching,
  fetchLibraryItems,
  fetchUserViews,
  getJellyfinHostBridge,
} from '@/core/jellyfin-api';
import type {
  ConnectedJellyfinSession,
  JellyfinBaseItem,
  JellyfinLibraryView,
  JellyfinReconnectHint,
} from '@/core/jellyfin-types';
import type { CinemaCopilotMode } from '@/nimi/cinema-copilot';
import { attachPassiveNimiLifecycle } from '@/nimi/runtime';
import { CinemaCopilotDrawer } from './components/CinemaCopilotDrawer';
import { ConnectServerView } from './components/ConnectServerView';
import { ItemDetailView } from './components/ItemDetailView';
import { JellyfinLogo } from './components/JellyfinLogo';
import { MediaPlayerView } from './components/MediaPlayerView';
import { MediaPoster } from './components/MediaPoster';

type ActiveRoute =
  | { readonly kind: 'home' }
  | { readonly kind: 'library'; readonly library: JellyfinLibraryView }
  | { readonly kind: 'search'; readonly query: string }
  | { readonly kind: 'detail'; readonly itemId: string }
  | { readonly kind: 'player'; readonly item: JellyfinBaseItem; readonly startSeconds: number };

function libraryIcon(collectionType?: string) {
  switch (collectionType?.toLowerCase()) {
    case 'movies':
      return <Film className="h-4 w-4 shrink-0" />;
    case 'tvshows':
      return <Tv className="h-4 w-4 shrink-0" />;
    case 'music':
      return <Music className="h-4 w-4 shrink-0" />;
    default:
      return <FolderOpen className="h-4 w-4 shrink-0" />;
  }
}

export const App: React.FC = () => {
  const [bootLoading, setBootLoading] = useState(true);
  const [session, setSession] = useState<ConnectedJellyfinSession | null>(null);
  const [reconnectHint, setReconnectHint] = useState<JellyfinReconnectHint | null>(null);
  const [sessionOnlyBannerDismissed, setSessionOnlyBannerDismissed] = useState(false);
  const [switchingServer, setSwitchingServer] = useState(false);
  const [nimiSessionResetNonce, setNimiSessionResetNonce] = useState(0);
  const nimiSessionEpochRef = useRef(0);

  const [libraries, setLibraries] = useState<readonly JellyfinLibraryView[]>([]);
  const [continueWatching, setContinueWatching] = useState<readonly JellyfinBaseItem[]>([]);
  const [browseItems, setBrowseItems] = useState<readonly JellyfinBaseItem[]>([]);
  const [totalBrowseCount, setTotalBrowseCount] = useState(0);
  const [loadingContent, setLoadingContent] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);

  const [route, setRoute] = useState<ActiveRoute>({ kind: 'home' });
  const [previousBrowseRoute, setPreviousBrowseRoute] = useState<ActiveRoute>({ kind: 'home' });
  const [searchInput, setSearchInput] = useState('');

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotMode, setCopilotMode] = useState<CinemaCopilotMode>('tonights-pick');
  const [copilotFocusItem, setCopilotFocusItem] = useState<JellyfinBaseItem | null>(null);
  const [copilotRelatedEpisodes, setCopilotRelatedEpisodes] = useState<readonly JellyfinBaseItem[]>(
    [],
  );

  // Passive Nimi lifecycle listener — never calls requireNimiRuntime on boot,
  // clears Nimi AI output on sign-out/revoke, and keeps Jellyfin session/playback independent.
  useEffect(
    () =>
      attachPassiveNimiLifecycle({
        onAccountSessionCleared: () => {
          nimiSessionEpochRef.current += 1;
          setNimiSessionResetNonce((prev) => prev + 1);
        },
      }),
    [],
  );

  // Load persisted Jellyfin server session from main-process store on launch.
  useEffect(() => {
    let active = true;
    const host = getJellyfinHostBridge();
    if (!host) {
      setBootLoading(false);
      return;
    }
    void Promise.all([
      host.getConnection(),
      host.getReconnectHint ? host.getReconnectHint().catch(() => null) : Promise.resolve(null),
    ])
      .then(([saved, hint]) => {
        if (!active) return;
        if (saved) {
          setSession(saved);
          setReconnectHint(null);
        } else {
          setSession(null);
          setReconnectHint(hint);
        }
      })
      .catch(() => {
        if (active) {
          setSession(null);
          setReconnectHint(null);
        }
      })
      .finally(() => {
        if (active) {
          setBootLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Global Alt+J shortcut for on-demand Cinema Copilot drawer when connected.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && (event.key === 'j' || event.key === 'J')) {
        if (!session) return;
        event.preventDefault();
        setCopilotOpen((prev) => !prev);
      } else if (event.key === 'Escape' && copilotOpen) {
        setCopilotOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, copilotOpen]);

  const loadHomeAndLibraries = useCallback(
    async (activeSession: ConnectedJellyfinSession, signal?: AbortSignal) => {
      setLoadingContent(true);
      setContentError(null);
      try {
        const [views, resume, latest] = await Promise.all([
          fetchUserViews(activeSession, fetch, signal),
          fetchContinueWatching(activeSession, { limit: 16 }, fetch, signal),
          fetchLibraryItems(
            activeSession,
            {
              recursive: true,
              includeItemTypes: ['Movie', 'Series', 'MusicAlbum'],
              sortBy: 'DateCreated',
              sortOrder: 'Descending',
              limit: 24,
            },
            fetch,
            signal,
          ),
        ]);
        if (!signal?.aborted) {
          setLibraries(views);
          setContinueWatching(resume);
          setBrowseItems(latest.Items);
          setTotalBrowseCount(latest.TotalRecordCount);
        }
      } catch (error) {
        if (!signal?.aborted) {
          setContentError(
            error instanceof Error ? error.message : 'Unable to fetch Jellyfin libraries.',
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoadingContent(false);
        }
      }
    },
    [],
  );

  const loadRouteItems = useCallback(
    async (activeSession: ConnectedJellyfinSession, targetRoute: ActiveRoute, signal?: AbortSignal) => {
      if (targetRoute.kind === 'home') {
        await loadHomeAndLibraries(activeSession, signal);
        return;
      }
      if (targetRoute.kind === 'library') {
        setLoadingContent(true);
        setContentError(null);
        try {
          const resp = await fetchLibraryItems(
            activeSession,
            {
              parentId: targetRoute.library.Id,
              recursive: false,
              sortBy: 'SortName',
              sortOrder: 'Ascending',
              limit: 80,
            },
            fetch,
            signal,
          );
          if (!signal?.aborted) {
            setBrowseItems(resp.Items);
            setTotalBrowseCount(resp.TotalRecordCount);
          }
        } catch (error) {
          if (!signal?.aborted) {
            setContentError(
              error instanceof Error ? error.message : 'Unable to load library items.',
            );
          }
        } finally {
          if (!signal?.aborted) {
            setLoadingContent(false);
          }
        }
        return;
      }
      if (targetRoute.kind === 'search') {
        setLoadingContent(true);
        setContentError(null);
        try {
          const resp = await fetchLibraryItems(
            activeSession,
            {
              searchTerm: targetRoute.query,
              includeItemTypes: ['Movie', 'Series', 'Episode', 'MusicAlbum', 'Audio', 'BoxSet'],
              limit: 60,
            },
            fetch,
            signal,
          );
          if (!signal?.aborted) {
            setBrowseItems(resp.Items);
            setTotalBrowseCount(resp.TotalRecordCount);
          }
        } catch (error) {
          if (!signal?.aborted) {
            setContentError(error instanceof Error ? error.message : 'Search request failed.');
          }
        } finally {
          if (!signal?.aborted) {
            setLoadingContent(false);
          }
        }
      }
    },
    [loadHomeAndLibraries],
  );

  useEffect(() => {
    if (!session || route.kind === 'detail' || route.kind === 'player') {
      return;
    }
    const controller = new AbortController();
    void loadRouteItems(session, route, controller.signal);
    return () => controller.abort();
  }, [session, route, loadRouteItems]);

  const refreshResumeState = useCallback(() => {
    if (!session) return;
    void fetchContinueWatching(session, { limit: 16 })
      .then((items) => setContinueWatching(items))
      .catch(() => undefined);
  }, [session]);

  const handleConnected = (nextSession: ConnectedJellyfinSession) => {
    setSession(nextSession);
    setReconnectHint(null);
    setSessionOnlyBannerDismissed(false);
    setSwitchingServer(false);
    setRoute({ kind: 'home' });
    setPreviousBrowseRoute({ kind: 'home' });
    setSearchInput('');
    setCopilotFocusItem(null);
    setCopilotRelatedEpisodes([]);
  };

  const handleDisconnect = async () => {
    const host = getJellyfinHostBridge();
    if (host) {
      await host.disconnect().catch(() => undefined);
    }
    setSession(null);
    setReconnectHint(null);
    setSessionOnlyBannerDismissed(false);
    setSwitchingServer(false);
    setLibraries([]);
    setContinueWatching([]);
    setBrowseItems([]);
    setRoute({ kind: 'home' });
    setCopilotOpen(false);
    setCopilotFocusItem(null);
    setCopilotRelatedEpisodes([]);
  };

  const openItemDetail = (item: JellyfinBaseItem) => {
    if (route.kind === 'home' || route.kind === 'library' || route.kind === 'search') {
      setPreviousBrowseRoute(route);
    }
    setCopilotFocusItem(item);
    setCopilotRelatedEpisodes([]);
    setRoute({ kind: 'detail', itemId: item.Id });
  };

  const startPlayback = (item: JellyfinBaseItem, startSeconds = 0) => {
    setCopilotFocusItem(item);
    setRoute({ kind: 'player', item, startSeconds });
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const query = searchInput.trim();
    if (!query) {
      setRoute({ kind: 'home' });
      return;
    }
    setRoute({ kind: 'search', query });
  };

  const copilotContext = useMemo(
    () => ({
      serverName: session?.serverName ?? 'Jellyfin',
      serverVersion: session?.serverVersion,
      libraries,
      continueWatching,
      libraryItems: browseItems,
      focusedItem: copilotFocusItem,
      relatedEpisodes: copilotRelatedEpisodes,
    }),
    [
      session?.serverName,
      session?.serverVersion,
      libraries,
      continueWatching,
      browseItems,
      copilotFocusItem,
      copilotRelatedEpisodes,
    ],
  );

  if (bootLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--jf-text-muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading Jellyfin Companion...
      </div>
    );
  }

  if (!session || switchingServer) {
    return (
      <ConnectServerView
        initialServerUrl={session?.serverUrl ?? reconnectHint?.serverUrl ?? ''}
        initialUsername={session?.username ?? reconnectHint?.username ?? ''}
        initialAuthMode={session?.authMode ?? reconnectHint?.authMode ?? 'credentials'}
        reconnectHint={!session ? reconnectHint : null}
        onConnected={handleConnected}
        onCancelSwitch={session ? () => setSwitchingServer(false) : undefined}
      />
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--jf-bg)] text-[var(--jf-text)]">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--jf-border)] bg-[var(--jf-bg-elevated)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setRoute({ kind: 'home' });
            }}
            className="flex items-center gap-2.5 text-left focus:outline-none"
          >
            <JellyfinLogo size={26} />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight text-[var(--jf-text)]">
                {session.serverName}
              </div>
              <div className="truncate text-[11px] text-[var(--jf-text-muted)]">
                {session.username} · v{session.serverVersion || 'Jellyfin'}
              </div>
            </div>
          </button>
        </div>

        <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jf-text-muted)]" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={`Search ${session.serverName}...`}
            aria-label="Search Jellyfin server"
            className="w-full rounded-lg border border-[var(--jf-border)] bg-[var(--jf-surface)] py-1.5 pl-9 pr-8 text-sm text-[var(--jf-text)] placeholder:text-[var(--jf-text-muted)]/60 focus:border-[var(--jf-cyan)] focus:outline-none"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                if (route.kind === 'search') {
                  setRoute({ kind: 'home' });
                }
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--jf-text-muted)] hover:text-[var(--jf-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCopilotMode('tonights-pick');
              setCopilotOpen(true);
            }}
            title="Cinema Copilot (Alt+J)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jf-accent-border)] bg-[var(--jf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--jf-cyan)] hover:opacity-90"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Cinema Copilot
          </button>

          <button
            type="button"
            onClick={() => void loadRouteItems(session, route)}
            title="Refresh from Jellyfin server"
            aria-label="Refresh from Jellyfin server"
            className="rounded-lg border border-[var(--jf-border)] bg-[var(--jf-surface)] p-1.5 text-[var(--jf-text-muted)] hover:bg-[var(--jf-surface-hover)] hover:text-[var(--jf-text)]"
          >
            <RefreshCw className={`h-4 w-4 ${loadingContent ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setSwitchingServer(true)}
            title="Switch Jellyfin Server"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jf-border)] bg-[var(--jf-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--jf-text-muted)] hover:bg-[var(--jf-surface-hover)] hover:text-[var(--jf-text)]"
          >
            <Server className="h-3.5 w-3.5" />
            Switch
          </button>

          <button
            type="button"
            onClick={() => void handleDisconnect()}
            title="Disconnect from Jellyfin Server"
            aria-label="Disconnect"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--jf-border)] bg-[var(--jf-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--jf-text-muted)] hover:border-rose-500/40 hover:text-[var(--jf-rose)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Disconnect
          </button>
        </div>
      </header>

      {session.sessionOnly && !sessionOnlyBannerDismissed && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/30 bg-[var(--jf-amber-soft)] px-4 py-2 text-xs text-[var(--jf-amber)]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Session-only Jellyfin connection: OS credential encryption is unavailable, so your
            access token is held in memory for this session only and was not saved to disk. You
            will need to sign in again next time you launch Jellyfin.
          </span>
          <button
            type="button"
            onClick={() => setSessionOnlyBannerDismissed(true)}
            className="shrink-0 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {route.kind !== 'player' && (
          <nav
            aria-label="Jellyfin libraries"
            className="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r border-[var(--jf-border)] bg-[var(--jf-bg-elevated)] p-3"
          >
            <button
              type="button"
              onClick={() => setRoute({ kind: 'home' })}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                route.kind === 'home'
                  ? 'bg-[var(--jf-accent-soft)] text-[var(--jf-cyan)]'
                  : 'text-[var(--jf-text-muted)] hover:bg-[var(--jf-surface-hover)] hover:text-[var(--jf-text)]'
              }`}
            >
              <Home className="h-4 w-4 shrink-0" />
              Home
            </button>

            <div className="mt-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--jf-text-muted)]">
              Libraries
            </div>

            {libraries.length === 0 && !loadingContent ? (
              <div className="px-3 py-2 text-xs text-[var(--jf-text-muted)]">
                No libraries returned by server.
              </div>
            ) : (
              libraries.map((lib) => {
                const active = route.kind === 'library' && route.library.Id === lib.Id;
                return (
                  <button
                    key={lib.Id}
                    type="button"
                    onClick={() => setRoute({ kind: 'library', library: lib })}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[var(--jf-accent-soft)] text-[var(--jf-cyan)]'
                        : 'text-[var(--jf-text-muted)] hover:bg-[var(--jf-surface-hover)] hover:text-[var(--jf-text)]'
                    }`}
                  >
                    {libraryIcon(lib.CollectionType)}
                    <span className="truncate">{lib.Name}</span>
                  </button>
                );
              })
            )}
          </nav>
        )}

        {route.kind === 'player' ? (
          <MediaPlayerView
            session={session}
            item={route.item}
            startSeconds={route.startSeconds}
            onClose={() => setRoute({ kind: 'detail', itemId: route.item.Id })}
            onProgressSynced={refreshResumeState}
          />
        ) : route.kind === 'detail' ? (
          <ItemDetailView
            session={session}
            itemId={route.itemId}
            onBack={() => setRoute(previousBrowseRoute)}
            onPlay={startPlayback}
            onOpenItem={openItemDetail}
            onOpenCopilot={(mode, item, related) => {
              setCopilotFocusItem(item);
              setCopilotRelatedEpisodes(related);
              setCopilotMode(mode);
              setCopilotOpen(true);
            }}
            onItemMutated={refreshResumeState}
          />
        ) : (
          <main className="flex-1 overflow-y-auto p-6">
            {contentError && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-rose-500/35 bg-[var(--jf-rose-soft)] px-4 py-3 text-sm text-[var(--jf-rose)]"
              >
                {contentError}
              </div>
            )}

            {route.kind === 'home' && (
              <div className="flex flex-col gap-8">
                {continueWatching.length > 0 && (
                  <section>
                    <h2 className="text-base font-bold tracking-tight text-[var(--jf-text)]">
                      Continue Watching
                    </h2>
                    <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                      {continueWatching.map((item) => (
                        <MediaPoster
                          key={item.Id}
                          session={session}
                          item={item}
                          onSelect={openItemDetail}
                          showProgress
                        />
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold tracking-tight text-[var(--jf-text)]">
                      Recently Added on {session.serverName}
                    </h2>
                    <span className="text-xs text-[var(--jf-text-muted)]">
                      {totalBrowseCount} total items
                    </span>
                  </div>
                  {loadingContent && browseItems.length === 0 ? (
                    <div className="mt-8 flex items-center justify-center text-sm text-[var(--jf-text-muted)]">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Loading items from {session.serverName}...
                    </div>
                  ) : browseItems.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-[var(--jf-border)] bg-[var(--jf-surface)] p-6 text-sm text-[var(--jf-text-muted)]">
                      No media items found yet on {session.serverName}. Add media libraries in your
                      Jellyfin server dashboard and click Refresh.
                    </div>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                      {browseItems.map((item) => (
                        <MediaPoster
                          key={item.Id}
                          session={session}
                          item={item}
                          onSelect={openItemDetail}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {route.kind === 'library' && (
              <section>
                <div className="flex items-center justify-between">
                  <h1 className="text-xl font-bold tracking-tight text-[var(--jf-text)]">
                    {route.library.Name}
                  </h1>
                  <span className="text-xs text-[var(--jf-text-muted)]">
                    {totalBrowseCount} items
                  </span>
                </div>
                {loadingContent && browseItems.length === 0 ? (
                  <div className="mt-10 flex items-center justify-center text-sm text-[var(--jf-text-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading {route.library.Name}...
                  </div>
                ) : browseItems.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-[var(--jf-border)] bg-[var(--jf-surface)] p-6 text-sm text-[var(--jf-text-muted)]">
                    This library currently has no items on {session.serverName}.
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {browseItems.map((item) => (
                      <MediaPoster
                        key={item.Id}
                        session={session}
                        item={item}
                        onSelect={openItemDetail}
                        showProgress
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {route.kind === 'search' && (
              <section>
                <div className="flex items-center justify-between">
                  <h1 className="text-xl font-bold tracking-tight text-[var(--jf-text)]">
                    Search: &ldquo;{route.query}&rdquo;
                  </h1>
                  <span className="text-xs text-[var(--jf-text-muted)]">
                    {totalBrowseCount} matches
                  </span>
                </div>
                {loadingContent ? (
                  <div className="mt-10 flex items-center justify-center text-sm text-[var(--jf-text-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Searching {session.serverName}...
                  </div>
                ) : browseItems.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-[var(--jf-border)] bg-[var(--jf-surface)] p-6 text-sm text-[var(--jf-text-muted)]">
                    No matching items found on {session.serverName} for &ldquo;{route.query}&rdquo;.
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    {browseItems.map((item) => (
                      <MediaPoster
                        key={item.Id}
                        session={session}
                        item={item}
                        onSelect={openItemDetail}
                        showProgress
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
          </main>
        )}
      </div>

      <CinemaCopilotDrawer
        open={copilotOpen}
        initialMode={copilotMode}
        context={copilotContext}
        resetNonce={nimiSessionResetNonce}
        sessionEpochRef={nimiSessionEpochRef}
        onClose={() => setCopilotOpen(false)}
      />
    </div>
  );
};
