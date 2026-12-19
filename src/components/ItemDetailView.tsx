import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Play,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  fetchItemDetail,
  fetchLibraryItems,
  formatClockTime,
  formatDuration,
  formatEpisodeCode,
  getBackdropImageUrl,
  getItemProgressPercent,
  getPrimaryImageUrl,
  isContainerItem,
  isPlayableItem,
  setItemPlayedState,
  ticksToSeconds,
} from '@/core/jellyfin-api';
import type { ConnectedJellyfinSession, JellyfinBaseItem } from '@/core/jellyfin-types';
import type { CinemaCopilotMode } from '@/nimi/cinema-copilot';

interface ItemDetailViewProps {
  readonly session: ConnectedJellyfinSession;
  readonly itemId: string;
  readonly onBack: () => void;
  readonly onPlay: (item: JellyfinBaseItem, startSeconds?: number) => void;
  readonly onOpenItem: (item: JellyfinBaseItem) => void;
  readonly onOpenCopilot: (mode: CinemaCopilotMode, item: JellyfinBaseItem, children: readonly JellyfinBaseItem[]) => void;
  readonly onItemMutated: () => void;
}

export const ItemDetailView: React.FC<ItemDetailViewProps> = ({
  session,
  itemId,
  onBack,
  onPlay,
  onOpenItem,
  onOpenCopilot,
  onItemMutated,
}) => {
  const [item, setItem] = useState<JellyfinBaseItem | null>(null);
  const [children, setChildren] = useState<readonly JellyfinBaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingPlayed, setUpdatingPlayed] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setBackdropFailed(false);

    void (async () => {
      try {
        const detail = await fetchItemDetail(session, itemId, fetch, controller.signal);
        setItem(detail);
        if (isContainerItem(detail)) {
          const childResp = await fetchLibraryItems(
            session,
            {
              parentId: detail.Id,
              recursive: detail.Type === 'Series',
              includeItemTypes:
                detail.Type === 'Series'
                  ? ['Episode']
                  : detail.Type === 'MusicAlbum'
                    ? ['Audio']
                    : undefined,
              sortBy:
                detail.Type === 'Series' || detail.Type === 'Season'
                  ? 'ParentIndexNumber,IndexNumber,SortName'
                  : 'IndexNumber,SortName',
              sortOrder: 'Ascending',
              limit: 100,
            },
            fetch,
            controller.signal,
          );
          setChildren(childResp.Items);
        } else {
          setChildren([]);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Failed to load item metadata.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [session, itemId]);

  const handleTogglePlayed = async () => {
    if (!item || updatingPlayed) return;
    setUpdatingPlayed(true);
    const nextPlayed = !Boolean(item.UserData?.Played);
    try {
      await setItemPlayedState(session, item.Id, nextPlayed);
      setItem({
        ...item,
        UserData: {
          ...item.UserData,
          Played: nextPlayed,
          PlaybackPositionTicks: nextPlayed ? 0 : item.UserData?.PlaybackPositionTicks,
          PlayedPercentage: nextPlayed ? 100 : 0,
        },
      });
      onItemMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update played state on server.');
    } finally {
      setUpdatingPlayed(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-12 text-[var(--jf-text-muted)]">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        Loading metadata from {session.serverName}...
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="p-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jf-border)] px-3 py-1.5 text-sm hover:bg-[var(--jf-surface-hover)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <div className="mt-4 rounded-xl border border-rose-500/35 bg-[var(--jf-rose-soft)] p-4 text-sm text-[var(--jf-rose)]">
          {error || 'Item not found on connected Jellyfin server.'}
        </div>
      </div>
    );
  }

  const runtimeSec = ticksToSeconds(item.RunTimeTicks);
  const resumeSec = ticksToSeconds(item.UserData?.PlaybackPositionTicks);
  const progress = getItemProgressPercent(item);
  const isPlayed = Boolean(item.UserData?.Played);
  const playable = isPlayableItem(item);
  const episodeCode = formatEpisodeCode(item);
  const backdropTag = item.BackdropImageTags?.[0];
  const backdropUrl =
    !backdropFailed && backdropTag
      ? getBackdropImageUrl(session, item.Id, { tag: backdropTag })
      : null;
  const posterUrl = item.ImageTags?.Primary
    ? getPrimaryImageUrl(session, item.Id, { tag: item.ImageTags.Primary, fillWidth: 480 })
    : null;
  const isSeriesOrEpisode = item.Type === 'Series' || item.Type === 'Episode' || item.Type === 'Season';

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="relative border-b border-[var(--jf-border)] bg-[var(--jf-bg-elevated)]">
        {backdropUrl && (
          <img
            src={backdropUrl}
            alt=""
            onError={() => setBackdropFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
          />
        )}
        <div className="relative mx-auto max-w-6xl p-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-surface)]/90 px-3 py-1.5 text-xs font-medium text-[var(--jf-text)] hover:bg-[var(--jf-surface-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Library
          </button>

          <div className="mt-5 flex flex-col gap-6 md:flex-row">
            {posterUrl && (
              <img
                src={posterUrl}
                alt={item.Name}
                className="h-64 w-44 shrink-0 rounded-xl border border-[var(--jf-border)] object-cover shadow-xl"
              />
            )}
            <div className="flex flex-1 flex-col gap-3">
              <div>
                {item.SeriesName && (
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--jf-cyan)]">
                    {item.SeriesName} {episodeCode ? `· ${episodeCode}` : ''}
                  </div>
                )}
                <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--jf-text)]">
                  {item.Name}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--jf-text-muted)]">
                <span className="rounded-md bg-[var(--jf-surface-muted)] px-2 py-0.5 font-medium text-[var(--jf-text)]">
                  {item.Type}
                </span>
                {item.ProductionYear && <span>{item.ProductionYear}</span>}
                {item.OfficialRating && (
                  <span className="rounded border border-[var(--jf-border-strong)] px-1.5 py-0.5">
                    {item.OfficialRating}
                  </span>
                )}
                {runtimeSec > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {formatDuration(runtimeSec)}
                  </span>
                )}
                {typeof item.CommunityRating === 'number' && (
                  <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
                    <Star className="h-3.5 w-3.5 fill-current" />
                    {item.CommunityRating.toFixed(1)}
                  </span>
                )}
              </div>

              {item.Genres && item.Genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {item.Genres.map((genre) => (
                    <span
                      key={genre}
                      className="rounded-full border border-[var(--jf-border)] bg-[var(--jf-surface)] px-2.5 py-0.5 text-xs text-[var(--jf-text-muted)]"
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              {item.Overview && (
                <p className="max-w-3xl text-sm leading-relaxed text-[var(--jf-text)]/90">
                  {item.Overview}
                </p>
              )}

              {resumeSec > 0 && runtimeSec > 0 && (
                <div className="max-w-md">
                  <div className="flex justify-between text-xs text-[var(--jf-text-muted)]">
                    <span>Saved position: {formatClockTime(resumeSec)}</span>
                    <span>{progress}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--jf-surface-muted)]">
                    <div className="h-full jf-gradient-bg" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                {playable && (
                  <button
                    type="button"
                    onClick={() => onPlay(item, resumeSec > 0 ? resumeSec : 0)}
                    className="inline-flex items-center gap-2 rounded-xl jf-gradient-bg px-4 py-2 text-sm font-semibold text-white shadow hover:opacity-95"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {resumeSec > 0 ? `Resume (${formatClockTime(resumeSec)})` : 'Play'}
                  </button>
                )}

                {playable && resumeSec > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlay(item, 0)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--jf-border-strong)] bg-[var(--jf-surface)] px-3.5 py-2 text-sm font-medium hover:bg-[var(--jf-surface-hover)]"
                  >
                    Start Over
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleTogglePlayed}
                  disabled={updatingPlayed}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--jf-border-strong)] bg-[var(--jf-surface)] px-3.5 py-2 text-sm font-medium hover:bg-[var(--jf-surface-hover)] disabled:opacity-50"
                >
                  {isPlayed ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--jf-emerald)]" />
                  ) : (
                    <Circle className="h-4 w-4 text-[var(--jf-text-muted)]" />
                  )}
                  {isPlayed ? 'Watched' : 'Mark Played'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenCopilot(isSeriesOrEpisode ? 'episode-recap' : 'tonights-pick', item, children)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--jf-accent-border)] bg-[var(--jf-accent-soft)] px-3.5 py-2 text-sm font-medium text-[var(--jf-cyan)] hover:opacity-90"
                >
                  <Sparkles className="h-4 w-4" />
                  {isSeriesOrEpisode ? 'Previously On... Recap' : 'Ask Cinema Copilot'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
        {item.Chapters && item.Chapters.length > 0 && playable && (
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]">
              Chapters ({item.Chapters.length})
            </h2>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {item.Chapters.map((chapter, idx) => {
                const startSec = ticksToSeconds(chapter.StartPositionTicks);
                return (
                  <button
                    key={`${chapter.StartPositionTicks}-${idx}`}
                    type="button"
                    onClick={() => onPlay(item, startSec)}
                    className="flex items-center justify-between rounded-xl border border-[var(--jf-border)] bg-[var(--jf-surface)] px-3.5 py-2.5 text-left text-sm hover:border-[var(--jf-cyan)]"
                  >
                    <span className="truncate font-medium">
                      {chapter.Name || `Chapter ${idx + 1}`}
                    </span>
                    <span className="ml-2 shrink-0 text-xs text-[var(--jf-cyan)]">
                      {formatClockTime(startSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {children.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]">
              {item.Type === 'Series' || item.Type === 'Season'
                ? `Episodes (${children.length})`
                : item.Type === 'MusicAlbum'
                  ? `Tracks (${children.length})`
                  : `Items (${children.length})`}
            </h2>
            <div className="mt-2.5 flex flex-col gap-2">
              {children.map((child) => {
                const code = formatEpisodeCode(child);
                const childRuntime = ticksToSeconds(child.RunTimeTicks);
                const childResume = ticksToSeconds(child.UserData?.PlaybackPositionTicks);
                const childPlayable = isPlayableItem(child);
                return (
                  <div
                    key={child.Id}
                    className="flex items-center justify-between gap-4 rounded-xl border border-[var(--jf-border)] bg-[var(--jf-surface)] px-4 py-3 hover:border-[var(--jf-border-strong)]"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenItem(child)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        {code && (
                          <span className="rounded bg-[var(--jf-surface-muted)] px-1.5 py-0.5 text-xs font-semibold text-[var(--jf-cyan)]">
                            {code}
                          </span>
                        )}
                        <span className="truncate text-sm font-semibold text-[var(--jf-text)]">
                          {child.Name}
                        </span>
                        {child.UserData?.Played && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--jf-emerald)]" />
                        )}
                      </div>
                      {child.Overview && (
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--jf-text-muted)]">
                          {child.Overview}
                        </p>
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-3">
                      {childRuntime > 0 && (
                        <span className="text-xs text-[var(--jf-text-muted)]">
                          {formatDuration(childRuntime)}
                        </span>
                      )}
                      {childPlayable && (
                        <button
                          type="button"
                          onClick={() => onPlay(child, childResume)}
                          className="inline-flex items-center gap-1.5 rounded-lg jf-gradient-bg px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          {childResume > 0 ? formatClockTime(childResume) : 'Play'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
