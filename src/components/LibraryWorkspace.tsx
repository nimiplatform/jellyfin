import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Film,
  Heart,
  Layers,
  ListMusic,
  Music,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Tv,
  Upload,
} from 'lucide-react';
import { formatRuntime, formatTimestamp } from '@/core/subtitles';
import {
  collectAvailableGenres,
  filterLibraryItems,
  getContinueWatchingItems,
  getProgressPercent,
} from '@/core/storage';
import type { MediaItem, MediaKind } from '@/core/types';
import { PosterArt } from './PosterArt';

interface LibraryWorkspaceProps {
  readonly items: readonly MediaItem[];
  readonly activeItemId: string;
  readonly onPlayInTheater: (itemId: string) => void;
  readonly onToggleFavorite: (itemId: string) => void;
  readonly onToggleWatched: (itemId: string) => void;
  readonly onOpenAddModal: () => void;
  readonly onExportCatalogJson: () => void;
  readonly onExportM3U8: () => void;
  readonly onImportFile: (file: File) => Promise<void>;
  readonly importNotice: { readonly kind: 'ok' | 'err'; readonly text: string } | null;
}

const KIND_TABS: readonly {
  readonly id: MediaKind | 'all';
  readonly label: string;
  readonly icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'all', label: 'All Media', icon: Sparkles },
  { id: 'movie', label: 'Movies', icon: Film },
  { id: 'series', label: 'TV Shows', icon: Tv },
  { id: 'music', label: 'Music & Concerts', icon: Music },
  { id: 'collection', label: 'Collections', icon: Layers },
];

export const LibraryWorkspace: React.FC<LibraryWorkspaceProps> = ({
  items,
  activeItemId,
  onPlayInTheater,
  onToggleFavorite,
  onToggleWatched,
  onOpenAddModal,
  onExportCatalogJson,
  onExportM3U8,
  onImportFile,
  importNotice,
}) => {
  const [selectedKind, setSelectedKind] = useState<MediaKind | 'all'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const continueWatching = useMemo(
    () => getContinueWatchingItems(items),
    [items],
  );
  const availableGenres = useMemo(() => collectAvailableGenres(items), [items]);
  const filteredItems = useMemo(
    () =>
      filterLibraryItems(items, {
        kind: selectedKind,
        genre: selectedGenre,
        query: searchQuery,
        favoritesOnly,
      }),
    [items, selectedKind, selectedGenre, searchQuery, favoritesOnly],
  );

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:px-6">
      {/* Continue Watching Rail */}
      {continueWatching.length > 0 && (
        <section aria-label="Continue Watching">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4" style={{ color: 'var(--jf-cyan)' }} />
              <h2 className="text-sm font-semibold tracking-wide uppercase">
                Continue Watching
              </h2>
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--jf-accent-soft)',
                  color: 'var(--jf-cyan)',
                }}
              >
                {continueWatching.length} in progress
              </span>
            </div>
            <span className="text-xs" style={{ color: 'var(--jf-text-muted)' }}>
              Resumes at exact saved timestamp
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {continueWatching.map((item) => {
              const pct = getProgressPercent(item);
              const remainingSec = Math.max(0, item.runtimeSec - item.resumeSec);
              return (
                <article
                  key={item.id}
                  className="jf-poster-card group relative overflow-hidden rounded-2xl border"
                  style={{
                    backgroundColor: 'var(--jf-surface)',
                    borderColor:
                      item.id === activeItemId
                        ? 'var(--jf-cyan)'
                        : 'var(--jf-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onPlayInTheater(item.id)}
                    className="block w-full text-left"
                  >
                    <div className="relative aspect-video w-full overflow-hidden">
                      <PosterArt
                        item={item}
                        aspect="backdrop"
                        className="h-full w-full object-cover"
                      />
                      {/* Top badges */}
                      <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                        <span className="rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                          {item.videoCodec} · {item.audioCodec}
                        </span>
                        <span className="rounded-md bg-black/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 backdrop-blur-xs">
                          Resume {formatTimestamp(item.resumeSec)}
                        </span>
                      </div>

                      {/* Center Play Orb */}
                      <div className="absolute inset-0 flex items-center justify-center bg-black/15 transition-colors group-hover:bg-black/35">
                        <span className="jf-gradient-bg flex h-12 w-12 items-center justify-center rounded-full text-white shadow-lg transition-transform group-hover:scale-105">
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </span>
                      </div>

                      {/* Bottom Progress Track */}
                      <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/60">
                        <div
                          className="jf-gradient-bg h-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="px-4 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold">
                            {item.title}
                          </h3>
                          <p
                            className="mt-0.5 truncate text-xs"
                            style={{ color: 'var(--jf-text-muted)' }}
                          >
                            {item.episodeLabel
                              ? item.episodeLabel
                              : `${item.year} · ${item.director}`}
                          </p>
                        </div>
                        <span
                          className="shrink-0 text-[11px] font-medium"
                          style={{ color: 'var(--jf-cyan)' }}
                        >
                          {formatRuntime(remainingSec)} left
                        </span>
                      </div>
                    </div>
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Library Filter & Action Bar */}
      <section aria-label="Home Cinema Library" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Category Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {KIND_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = selectedKind === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedKind(tab.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--jf-accent-soft)',
                          borderColor: 'var(--jf-cyan)',
                          color: 'var(--jf-cyan)',
                        }
                      : {
                          backgroundColor: 'var(--jf-surface)',
                          borderColor: 'var(--jf-border)',
                          color: 'var(--jf-text-muted)',
                        }
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Add Media & Portable Export/Import */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportCatalogJson}
              title="Export .jellyfin-catalog.json"
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--jf-surface)',
                borderColor: 'var(--jf-border)',
                color: 'var(--jf-text-muted)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Catalog JSON</span>
            </button>
            <button
              type="button"
              onClick={onExportM3U8}
              title="Export .m3u8 playlist"
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--jf-surface)',
                borderColor: 'var(--jf-border)',
                color: 'var(--jf-text-muted)',
              }}
            >
              <ListMusic className="h-3.5 w-3.5" />
              <span>M3U8</span>
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--jf-surface)',
                borderColor: 'var(--jf-border)',
                color: 'var(--jf-text-muted)',
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import</span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,.jellyfin-catalog.json,.m3u8,.m3u"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImportFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={onOpenAddModal}
              className="jf-gradient-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Local Media</span>
            </button>
          </div>
        </div>

        {/* Search, Genre, Favorites Row */}
        <div
          className="flex flex-wrap items-center gap-3 rounded-2xl border p-3"
          style={{
            backgroundColor: 'var(--jf-surface)',
            borderColor: 'var(--jf-border)',
          }}
        >
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--jf-text-muted)' }}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles, directors, codecs (4K, Atmos, FLAC), genres…"
              aria-label="Search media library"
              className="w-full rounded-xl border py-1.5 pr-3 pl-9 text-xs outline-none"
              style={{
                backgroundColor: 'var(--jf-surface-muted)',
                borderColor: 'var(--jf-border)',
                color: 'var(--jf-text)',
              }}
            />
          </div>

          <select
            aria-label="Filter by genre"
            value={selectedGenre}
            onChange={(e) => setSelectedGenre(e.target.value)}
            className="rounded-xl border px-3 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--jf-surface-muted)',
              borderColor: 'var(--jf-border)',
              color: 'var(--jf-text)',
            }}
          >
            <option value="all">All Genres</option>
            {availableGenres.map((genre) => (
              <option key={genre} value={genre}>
                {genre}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setFavoritesOnly((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors"
            style={
              favoritesOnly
                ? {
                    backgroundColor: 'var(--jf-rose-soft)',
                    borderColor: 'var(--jf-rose)',
                    color: 'var(--jf-rose)',
                  }
                : {
                    backgroundColor: 'var(--jf-surface-muted)',
                    borderColor: 'var(--jf-border)',
                    color: 'var(--jf-text-muted)',
                  }
            }
          >
            <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
            <span>Favorites</span>
          </button>

          <span className="ml-auto text-xs" style={{ color: 'var(--jf-text-muted)' }}>
            Showing {filteredItems.length} of {items.length}
          </span>
        </div>

        {importNotice && (
          <div
            role="status"
            className="rounded-xl border px-3.5 py-2 text-xs font-medium"
            style={
              importNotice.kind === 'ok'
                ? {
                    backgroundColor: 'var(--jf-emerald-soft)',
                    borderColor: 'var(--jf-emerald)',
                    color: 'var(--jf-emerald)',
                  }
                : {
                    backgroundColor: 'var(--jf-rose-soft)',
                    borderColor: 'var(--jf-rose)',
                    color: 'var(--jf-rose)',
                  }
            }
          >
            {importNotice.text}
          </div>
        )}

        {/* 2:3 Poster Card Grid */}
        {filteredItems.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center text-sm"
            style={{
              backgroundColor: 'var(--jf-surface)',
              borderColor: 'var(--jf-border)',
              color: 'var(--jf-text-muted)',
            }}
          >
            No media items match the current filters. Clear search or add a local title.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filteredItems.map((item) => {
              const pct = getProgressPercent(item);
              return (
                <article
                  key={item.id}
                  className="jf-poster-card group flex flex-col overflow-hidden rounded-2xl border"
                  style={{
                    backgroundColor: 'var(--jf-surface)',
                    borderColor:
                      item.id === activeItemId
                        ? 'var(--jf-cyan)'
                        : 'var(--jf-border)',
                  }}
                >
                  {/* 2:3 Glossy Poster */}
                  <div className="relative aspect-[2/3] w-full overflow-hidden">
                    <button
                      type="button"
                      onClick={() => onPlayInTheater(item.id)}
                      aria-label={`Play ${item.title} in Theater`}
                      className="block h-full w-full text-left"
                    >
                      <PosterArt
                        item={item}
                        aspect="poster"
                        className="h-full w-full object-cover"
                      />

                      {/* Top-left Codec Badge */}
                      <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
                        <span className="inline-block w-fit rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold tracking-tight text-cyan-300 backdrop-blur-xs">
                          {item.videoCodec}
                        </span>
                        <span className="inline-block w-fit rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-medium text-white/90 backdrop-blur-xs">
                          {item.audioCodec}
                        </span>
                      </div>

                      {/* Center Play Overlay */}
                      <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/40">
                        <span className="jf-gradient-bg flex h-11 w-11 scale-90 items-center justify-center rounded-full text-white opacity-0 shadow-xl transition-all group-hover:scale-100 group-hover:opacity-100">
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </span>
                      </div>

                      {/* Poster Bottom Info Gradient */}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-3 pt-8 pb-2.5">
                        <div className="flex items-center justify-between text-[10px] font-medium text-white/85">
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Star className="h-3 w-3 fill-current" />
                            {item.rating.toFixed(1)}
                          </span>
                          <span>{formatRuntime(item.runtimeSec)}</span>
                        </div>
                      </div>

                      {/* Playback Progress Bar */}
                      {pct > 0 && pct < 100 && (
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/70">
                          <div
                            className="jf-gradient-bg h-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </button>

                    {/* Top-right Quick Toggles */}
                    <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(item.id)}
                        aria-label={
                          item.favorite
                            ? `Remove ${item.title} from favorites`
                            : `Favorite ${item.title}`
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs transition-colors hover:bg-black/85"
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            item.favorite ? 'fill-rose-400 text-rose-400' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleWatched(item.id)}
                        aria-label={
                          item.watched
                            ? `Mark ${item.title} unwatched`
                            : `Mark ${item.title} watched`
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs transition-colors hover:bg-black/85"
                      >
                        <CheckCircle2
                          className={`h-3.5 w-3.5 ${
                            item.watched ? 'text-emerald-400' : 'opacity-75'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Card Footer Metadata */}
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      <h3 className="line-clamp-1 text-xs font-semibold">
                        {item.title}
                      </h3>
                      <p
                        className="mt-0.5 line-clamp-1 text-[11px]"
                        style={{ color: 'var(--jf-text-muted)' }}
                      >
                        {item.year} · {item.genres[0]}
                        {item.source === 'ai-curator' ? ' · Curated' : ''}
                      </p>
                    </div>
                    {item.collectionTag && (
                      <span
                        className="mt-2 inline-block w-fit max-w-full truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--jf-violet-soft)',
                          color: 'var(--jf-violet)',
                        }}
                      >
                        {item.collectionTag}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
