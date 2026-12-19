import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Heart,
  ListMusic,
  MessageSquarePlus,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Subtitles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  findActiveSubtitleCues,
  formatRuntime,
  formatTimestamp,
  parseSubtitles,
  serializeToWebVtt,
} from '@/core/subtitles';
import type { MediaItem, PlaybackSpeed } from '@/core/types';
import { PosterArt } from './PosterArt';

interface TheaterWorkspaceProps {
  readonly item: MediaItem;
  readonly allItems: readonly MediaItem[];
  readonly playbackSpeed: PlaybackSpeed;
  readonly subtitlesEnabled: boolean;
  readonly localVideoUrl: string | null;
  readonly localVideoName: string | null;
  readonly onSelectItem: (itemId: string) => void;
  readonly onUpdateResume: (itemId: string, seconds: number) => void;
  readonly onChangeSpeed: (speed: PlaybackSpeed) => void;
  readonly onToggleSubtitles: () => void;
  readonly onToggleFavorite: (itemId: string) => void;
  readonly onToggleWatched: (itemId: string) => void;
  readonly onLoadLocalVideo: (itemId: string, file: File) => void;
  readonly onUpdateLocalDuration: (
    itemId: string,
    fileName: string,
    durationSec: number,
  ) => void;
  readonly onLoadSubtitles: (itemId: string, vttContent: string) => void;
  readonly onAddNote: (
    itemId: string,
    timestampSec: number,
    text: string,
    author: string,
  ) => void;
  readonly onDeleteNote: (itemId: string, noteId: string) => void;
  readonly onExportCatalogJson: () => void;
  readonly onExportM3U8: () => void;
  readonly onImportFile: (file: File) => Promise<void>;
}

const SPEED_OPTIONS: readonly PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];

export const TheaterWorkspace: React.FC<TheaterWorkspaceProps> = ({
  item,
  allItems,
  playbackSpeed,
  subtitlesEnabled,
  localVideoUrl,
  localVideoName,
  onSelectItem,
  onUpdateResume,
  onChangeSpeed,
  onToggleSubtitles,
  onToggleFavorite,
  onToggleWatched,
  onLoadLocalVideo,
  onUpdateLocalDuration,
  onLoadSubtitles,
  onAddNote,
  onDeleteNote,
  onExportCatalogJson,
  onExportM3U8,
  onImportFile,
}) => {
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(
    item.watched ? 0 : item.resumeSec,
  );
  const [noteInput, setNoteInput] = useState('');
  const [noteAuthor, setNoteAuthor] = useState('Watch Party');
  const [dragActive, setDragActive] = useState(false);
  const [subtitleStatus, setSubtitleStatus] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const subInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const lastSavedSecRef = useRef<number>(item.resumeSec);

  // Reset stage clock when switching active item
  useEffect(() => {
    const startAt = item.watched ? 0 : item.resumeSec;
    setCurrentTime(startAt);
    setPlaying(false);
    lastSavedSecRef.current = startAt;
    if (videoRef.current) {
      videoRef.current.currentTime = startAt;
    }
  }, [item.id]);

  // Keep HTML5 <video> playbackRate synchronized
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, localVideoUrl]);

  // Procedural Cinema Preview playback timer (when no local HTML5 video is active)
  useEffect(() => {
    if (!playing || localVideoUrl) return;
    const tickMs = 250;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = Math.min(
          item.runtimeSec,
          prev + (tickMs / 1000) * playbackSpeed,
        );
        if (Math.abs(next - lastSavedSecRef.current) >= 2 || next >= item.runtimeSec) {
          lastSavedSecRef.current = Math.floor(next);
          onUpdateResume(item.id, Math.floor(next));
        }
        if (next >= item.runtimeSec) {
          setPlaying(false);
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [playing, localVideoUrl, playbackSpeed, item.id, item.runtimeSec, onUpdateResume]);

  const parsedCues = useMemo(
    () => parseSubtitles(item.subtitlesVtt),
    [item.subtitlesVtt],
  );

  const activeCues = useMemo(
    () => (subtitlesEnabled ? findActiveSubtitleCues(parsedCues, currentTime) : []),
    [subtitlesEnabled, parsedCues, currentTime],
  );

  const activeChapter = useMemo(() => {
    let found = item.chapters[0] ?? null;
    for (const ch of item.chapters) {
      if (currentTime >= ch.startSec) {
        found = ch;
      }
    }
    return found;
  }, [item.chapters, currentTime]);

  const seekTo = (targetSec: number) => {
    const clamped = Math.max(0, Math.min(item.runtimeSec, targetSec));
    setCurrentTime(clamped);
    lastSavedSecRef.current = Math.floor(clamped);
    onUpdateResume(item.id, Math.floor(clamped));
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  };

  const togglePlay = () => {
    if (localVideoUrl && videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play().catch(() => undefined);
        setPlaying(true);
      } else {
        videoRef.current.pause();
        setPlaying(false);
      }
      return;
    }
    setPlaying((prev) => !prev);
  };

  const handleSubtitleFile = async (file: File) => {
    try {
      const raw = await file.text();
      const cues = parseSubtitles(raw);
      if (cues.length === 0) {
        setSubtitleStatus(`No valid WebVTT/SRT cues found in "${file.name}".`);
        return;
      }
      onLoadSubtitles(item.id, serializeToWebVtt(cues));
      setSubtitleStatus(`Loaded ${cues.length} synchronized cues from ${file.name}.`);
    } catch {
      setSubtitleStatus(`Unable to read "${file.name}".`);
    }
  };

  const handleDroppedFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.vtt') || lower.endsWith('.srt')) {
        await handleSubtitleFile(file);
      } else if (
        lower.endsWith('.mp4') ||
        lower.endsWith('.webm') ||
        lower.endsWith('.mkv') ||
        file.type.startsWith('video/')
      ) {
        onLoadLocalVideo(item.id, file);
      }
    }
  };

  const handleExportVtt = () => {
    const blob = new Blob([item.subtitlesVtt], { type: 'text/vtt;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.vtt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    onAddNote(item.id, Math.floor(currentTime), noteInput.trim(), noteAuthor);
    setNoteInput('');
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Top Theater Title Strip & Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-bold">{item.title}</h2>
            <span
              className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--jf-accent-soft)',
                color: 'var(--jf-cyan)',
              }}
            >
              {item.videoCodec}
            </span>
            <span
              className="rounded-md px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--jf-violet-soft)',
                color: 'var(--jf-violet)',
              }}
            >
              {item.audioCodec}
            </span>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--jf-text-muted)' }}>
            {item.episodeLabel ? `${item.episodeLabel} · ` : ''}
            {item.year} · {item.director} · {formatRuntime(item.runtimeSec)} ·{' '}
            {item.genres.join(', ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Switch Theater title"
            value={item.id}
            onChange={(e) => onSelectItem(e.target.value)}
            className="rounded-xl border px-3 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--jf-surface)',
              borderColor: 'var(--jf-border-strong)',
              color: 'var(--jf-text)',
            }}
          >
            {allItems.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title} ({entry.year})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onToggleFavorite(item.id)}
            className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium"
            style={
              item.favorite
                ? {
                    backgroundColor: 'var(--jf-rose-soft)',
                    borderColor: 'var(--jf-rose)',
                    color: 'var(--jf-rose)',
                  }
                : {
                    backgroundColor: 'var(--jf-surface)',
                    borderColor: 'var(--jf-border)',
                    color: 'var(--jf-text-muted)',
                  }
            }
          >
            <Heart className={`h-3.5 w-3.5 ${item.favorite ? 'fill-current' : ''}`} />
            <span>{item.favorite ? 'Favorited' : 'Favorite'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleWatched(item.id)}
            className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium"
            style={
              item.watched
                ? {
                    backgroundColor: 'var(--jf-emerald-soft)',
                    borderColor: 'var(--jf-emerald)',
                    color: 'var(--jf-emerald)',
                  }
                : {
                    backgroundColor: 'var(--jf-surface)',
                    borderColor: 'var(--jf-border)',
                    color: 'var(--jf-text-muted)',
                  }
            }
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{item.watched ? 'Watched' : 'Mark Watched'}</span>
          </button>
        </div>
      </div>

      {/* Main Widescreen Stage + Controls */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files.length > 0) {
            void handleDroppedFiles(e.dataTransfer.files);
          }
        }}
        className="overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: '#07080e',
          borderColor: dragActive ? 'var(--jf-cyan)' : 'var(--jf-border-strong)',
        }}
      >
        {/* 16:9 Projection Screen */}
        <div className="relative aspect-video w-full overflow-hidden bg-black">
          {localVideoUrl ? (
            <video
              ref={videoRef}
              src={localVideoUrl}
              playsInline
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur >= 10 && localVideoName) {
                  onUpdateLocalDuration(item.id, localVideoName, dur);
                }
                if (item.resumeSec > 0 && item.resumeSec < dur) {
                  e.currentTarget.currentTime = item.resumeSec;
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setCurrentTime(t);
                if (Math.abs(t - lastSavedSecRef.current) >= 2) {
                  lastSavedSecRef.current = Math.floor(t);
                  onUpdateResume(item.id, Math.floor(t));
                }
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => {
                setPlaying(false);
                onUpdateResume(item.id, item.runtimeSec);
              }}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="relative h-full w-full">
              <PosterArt
                item={item}
                aspect="backdrop"
                className="h-full w-full object-cover opacity-80"
              />
              {/* Cinema Letterbox Stage Overlay */}
              <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/85 via-black/25 to-black/60 p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="rounded-lg bg-black/65 px-3 py-1.5 text-xs text-white/90 backdrop-blur-xs">
                    <span className="font-semibold text-cyan-300">
                      {activeChapter ? activeChapter.title : 'Cinema Stage'}
                    </span>
                    <span className="ml-2 text-white/60">
                      {playing ? 'Playing Preview' : 'Paused'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/65 px-2.5 py-1.5 text-[11px] font-medium text-white backdrop-blur-xs hover:bg-black/80"
                    >
                      <Film className="h-3.5 w-3.5 text-cyan-300" />
                      <span>Load Local Video (.mp4/.webm/.mkv)</span>
                    </button>
                  </div>
                </div>

                {/* Center Play/Pause Orb + Subtle Cinema Visualizer */}
                <div className="flex flex-col items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={playing ? 'Pause playback' : 'Start playback'}
                    className="jf-gradient-bg flex h-16 w-16 items-center justify-center rounded-full text-white shadow-2xl transition-transform hover:scale-105"
                  >
                    {playing ? (
                      <Pause className="h-7 w-7 fill-current" />
                    ) : (
                      <Play className="ml-1 h-7 w-7 fill-current" />
                    )}
                  </button>
                  <div className="flex h-4 items-end gap-1" aria-hidden="true">
                    {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                      <span
                        key={idx}
                        className={`w-1 rounded-full ${playing ? 'jf-eq-bar' : ''}`}
                        style={{
                          height: `${playing ? 14 : 6}px`,
                          backgroundColor: idx % 2 === 0 ? '#aa5cc3' : '#00a4dc',
                          animationDelay: `${idx * 0.14}s`,
                          opacity: playing ? 0.9 : 0.35,
                        }}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-white/70">
                    Drop a local <code>.mp4</code>, <code>.webm</code>, <code>.mkv</code> or{' '}
                    <code>.vtt</code>/<code>.srt</code> subtitle file anywhere on this stage
                  </p>
                </div>

                <div className="h-8" />
              </div>
            </div>
          )}

          {/* Synchronized Live WebVTT / SRT Subtitle Overlay */}
          {subtitlesEnabled && activeCues.length > 0 && (
            <div
              data-testid="jf-subtitle-overlay"
              aria-live="polite"
              className="pointer-events-none absolute inset-x-6 bottom-5 flex flex-col items-center gap-1 text-center"
            >
              {activeCues.map((cue) => (
                <p
                  key={cue.id}
                  className="max-w-3xl whitespace-pre-line rounded-lg bg-black/82 px-4 py-1.5 text-sm font-medium leading-snug text-white shadow-lg sm:text-base"
                >
                  {cue.text}
                </p>
              ))}
            </div>
          )}

          {dragActive && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-cyan-950/75 text-sm font-semibold text-cyan-200 backdrop-blur-xs">
              Release to load local video or WebVTT / SRT subtitle track
            </div>
          )}
        </div>

        {/* Hidden File Inputs */}
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*,.mp4,.webm,.mkv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onLoadLocalVideo(item.id, f);
            e.target.value = '';
          }}
        />
        <input
          ref={subInputRef}
          type="file"
          accept=".vtt,.srt,text/vtt,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleSubtitleFile(f);
            e.target.value = '';
          }}
        />

        {/* Transport Scrubber & Controls */}
        <div
          className="space-y-3 border-t px-4 py-3.5 text-xs"
          style={{
            backgroundColor: 'var(--jf-surface)',
            borderColor: 'var(--jf-border)',
          }}
        >
          {/* Scrubber with chapter markers */}
          <div className="space-y-1">
            <div className="relative flex items-center">
              <input
                type="range"
                aria-label="Seek timeline"
                min={0}
                max={Math.max(1, item.runtimeSec)}
                value={Math.min(item.runtimeSec, Math.floor(currentTime))}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-cyan-400"
              />
            </div>
            <div
              className="flex items-center justify-between font-mono text-[11px]"
              style={{ color: 'var(--jf-text-muted)' }}
            >
              <span>{formatTimestamp(currentTime)}</span>
              <span>
                {localVideoName ? `Local File: ${localVideoName}` : item.overview.slice(0, 72) + (item.overview.length > 72 ? '…' : '')}
              </span>
              <span>{formatTimestamp(item.runtimeSec)}</span>
            </div>
          </div>

          {/* Button Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                className="jf-gradient-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-semibold text-white"
              >
                {playing ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Play</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => seekTo(currentTime - 15)}
                title="Rewind 15s"
                className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>-15s</span>
              </button>
              <button
                type="button"
                onClick={() => seekTo(currentTime + 15)}
                title="Forward 15s"
                className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>+15s</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Speed Selector */}
              <div
                className="inline-flex items-center rounded-xl border p-0.5"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                }}
              >
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => onChangeSpeed(spd)}
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors"
                    style={
                      playbackSpeed === spd
                        ? {
                            backgroundColor: 'var(--jf-accent-soft)',
                            color: 'var(--jf-cyan)',
                          }
                        : { color: 'var(--jf-text-muted)' }
                    }
                  >
                    {spd}×
                  </button>
                ))}
              </div>

              {/* CC Toggle */}
              <button
                type="button"
                onClick={onToggleSubtitles}
                className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-medium"
                style={
                  subtitlesEnabled
                    ? {
                        backgroundColor: 'var(--jf-accent-soft)',
                        borderColor: 'var(--jf-cyan)',
                        color: 'var(--jf-cyan)',
                      }
                    : {
                        backgroundColor: 'var(--jf-surface-muted)',
                        borderColor: 'var(--jf-border)',
                        color: 'var(--jf-text-muted)',
                      }
                }
              >
                <Subtitles className="h-3.5 w-3.5" />
                <span>CC ({parsedCues.length})</span>
              </button>

              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Video</span>
              </button>

              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Load .vtt/.srt</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Three-Column Theater Companion Panels */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Panel 1: Chapters & Portability */}
        <section
          className="flex flex-col justify-between space-y-4 rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--jf-surface)',
            borderColor: 'var(--jf-border)',
          }}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bookmark className="h-4 w-4" style={{ color: 'var(--jf-violet)' }} />
                <h3 className="text-xs font-semibold uppercase tracking-wide">
                  Chapter Markers ({item.chapters.length})
                </h3>
              </div>
            </div>
            <div className="space-y-1.5">
              {item.chapters.map((ch) => {
                const isActive = activeChapter?.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => seekTo(ch.startSec)}
                    className="flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-colors"
                    style={
                      isActive
                        ? {
                            backgroundColor: 'var(--jf-accent-soft)',
                            borderColor: 'var(--jf-cyan)',
                            color: 'var(--jf-text)',
                          }
                        : {
                            backgroundColor: 'var(--jf-surface-muted)',
                            borderColor: 'var(--jf-border)',
                            color: 'var(--jf-text)',
                          }
                    }
                  >
                    <span className="truncate font-medium">{ch.title}</span>
                    <span
                      className="ml-2 shrink-0 font-mono text-[11px]"
                      style={{ color: 'var(--jf-cyan)' }}
                    >
                      {formatTimestamp(ch.startSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Portable Export / Import Controls */}
          <div
            className="space-y-2 border-t pt-3"
            style={{ borderColor: 'var(--jf-border)' }}
          >
            <div
              className="text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--jf-text-muted)' }}
            >
              Library &amp; Playlist Portability
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onExportCatalogJson}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <Download className="h-3 w-3" />
                <span>.jellyfin-catalog.json</span>
              </button>
              <button
                type="button"
                onClick={onExportM3U8}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <ListMusic className="h-3 w-3" />
                <span>Export .m3u8</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              >
                <Upload className="h-3 w-3" />
                <span>Import JSON/M3U8</span>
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
            </div>
          </div>
        </section>

        {/* Panel 2: Synchronized WebVTT / SRT Cue Timeline */}
        <section
          className="flex flex-col space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--jf-surface)',
            borderColor: 'var(--jf-border)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Subtitles className="h-4 w-4" style={{ color: 'var(--jf-cyan)' }} />
              <h3 className="text-xs font-semibold uppercase tracking-wide">
                WebVTT / SRT Track ({parsedCues.length})
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => subInputRef.current?.click()}
                className="rounded-lg border px-2 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-cyan)',
                }}
              >
                Load .vtt/.srt
              </button>
              <button
                type="button"
                onClick={handleExportVtt}
                className="rounded-lg border px-2 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text-muted)',
                }}
              >
                Export .vtt
              </button>
            </div>
          </div>

          {subtitleStatus && (
            <p
              className="rounded-lg px-2.5 py-1.5 text-[11px]"
              style={{
                backgroundColor: 'var(--jf-accent-soft)',
                color: 'var(--jf-cyan)',
              }}
            >
              {subtitleStatus}
            </p>
          )}

          <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {parsedCues.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--jf-text-muted)' }}>
                No subtitle cues loaded. Drop a .vtt or .srt file onto the Theater player.
              </p>
            ) : (
              parsedCues.map((cue) => {
                const isLive = activeCues.some((a) => a.id === cue.id);
                return (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => seekTo(cue.startSec)}
                    className="w-full rounded-xl border px-3 py-2 text-left text-xs transition-colors"
                    style={
                      isLive
                        ? {
                            backgroundColor: 'var(--jf-accent-soft)',
                            borderColor: 'var(--jf-cyan)',
                          }
                        : {
                            backgroundColor: 'var(--jf-surface-muted)',
                            borderColor: 'var(--jf-border)',
                          }
                    }
                  >
                    <div
                      className="font-mono text-[10px]"
                      style={{ color: 'var(--jf-cyan)' }}
                    >
                      {formatTimestamp(cue.startSec)} → {formatTimestamp(cue.endSec)}
                    </div>
                    <p className="mt-0.5 whitespace-pre-line text-xs">{cue.text}</p>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Panel 3: Timestamped Watch Party / Film Study Notes */}
        <section
          className="flex flex-col space-y-3 rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--jf-surface)',
            borderColor: 'var(--jf-border)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquarePlus
                className="h-4 w-4"
                style={{ color: 'var(--jf-violet)' }}
              />
              <h3 className="text-xs font-semibold uppercase tracking-wide">
                Watch Party &amp; Film Notes ({item.notes.length})
              </h3>
            </div>
            <span
              className="rounded-md px-2 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--jf-violet-soft)',
                color: 'var(--jf-violet)',
              }}
            >
              @ {formatTimestamp(currentTime)}
            </span>
          </div>

          <form onSubmit={handleSubmitNote} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={noteAuthor}
                onChange={(e) => setNoteAuthor(e.target.value)}
                aria-label="Note author"
                className="w-28 rounded-xl border px-2.5 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              />
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Capture a timestamped scene note…"
                aria-label="Film study note text"
                className="flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border)',
                  color: 'var(--jf-text)',
                }}
              />
            </div>
            <button
              type="submit"
              className="jf-gradient-bg w-full rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
            >
              Stamp Note at {formatTimestamp(currentTime)}
            </button>
          </form>

          <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
            {item.notes.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--jf-text-muted)' }}>
                No film study notes yet. Pause or scrub to any moment and stamp an observation.
              </p>
            ) : (
              item.notes.map((note) => (
                <div
                  key={note.id}
                  className="rounded-xl border p-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--jf-surface-muted)',
                    borderColor: 'var(--jf-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => seekTo(note.timestampSec)}
                      className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--jf-accent-soft)',
                        color: 'var(--jf-cyan)',
                      }}
                    >
                      {formatTimestamp(note.timestampSec)}
                    </button>
                    <span
                      className="text-[10px] font-medium"
                      style={{ color: 'var(--jf-text-muted)' }}
                    >
                      {note.author}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(item.id, note.id)}
                      aria-label="Delete note"
                      className="ml-auto rounded p-1 hover:opacity-80"
                      style={{ color: 'var(--jf-text-muted)' }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <p className="mt-1.5 leading-relaxed">{note.text}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
