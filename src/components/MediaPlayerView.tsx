import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Music, Radio } from 'lucide-react';
import {
  formatClockTime,
  formatEpisodeCode,
  getMediaStreamUrl,
  getPrimaryImageUrl,
  isPlayableAudioItem,
  reportPlaybackProgress,
  setItemPlayedState,
  ticksToSeconds,
} from '@/core/jellyfin-api';
import type { ConnectedJellyfinSession, JellyfinBaseItem } from '@/core/jellyfin-types';

interface MediaPlayerViewProps {
  readonly session: ConnectedJellyfinSession;
  readonly item: JellyfinBaseItem;
  readonly startSeconds?: number;
  readonly onClose: () => void;
  readonly onProgressSynced: () => void;
}

export const MediaPlayerView: React.FC<MediaPlayerViewProps> = ({
  session,
  item,
  startSeconds = 0,
  onClose,
  onProgressSynced,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastReportedSecRef = useRef<number>(-1);
  const [syncMessage, setSyncMessage] = useState<string>('Connected to Jellyfin stream');
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [markedPlayed, setMarkedPlayed] = useState<boolean>(Boolean(item.UserData?.Played));

  const isAudio = isPlayableAudioItem(item);
  const streamUrl = getMediaStreamUrl(session, item);
  const mediaSourceId = item.MediaSources?.[0]?.Id;
  const episodeCode = formatEpisodeCode(item);
  const coverUrl = item.ImageTags?.Primary
    ? getPrimaryImageUrl(session, item.Id, { tag: item.ImageTags.Primary, fillWidth: 420 })
    : null;

  const getMediaElement = useCallback((): HTMLMediaElement | null => {
    return isAudio ? audioRef.current : videoRef.current;
  }, [isAudio]);

  const syncProgress = useCallback(
    async (
      eventName: 'timeupdate' | 'pause' | 'unpause' | 'seek' | 'stop',
      force = false,
    ) => {
      const el = getMediaElement();
      if (!el) return;
      const pos = Number.isFinite(el.currentTime) ? Math.floor(el.currentTime) : 0;
      if (!force && Math.abs(pos - lastReportedSecRef.current) < 8) {
        return;
      }
      lastReportedSecRef.current = pos;
      try {
        await reportPlaybackProgress(session, {
          itemId: item.Id,
          mediaSourceId,
          positionSeconds: pos,
          isPaused: el.paused,
          isMuted: el.muted,
          eventName,
        });
        setSyncMessage(`Progress synced to ${session.serverName} at ${formatClockTime(pos)}`);
        onProgressSynced();
      } catch {
        setSyncMessage('Playback active (progress sync will retry)');
      }
    },
    [getMediaElement, item.Id, mediaSourceId, onProgressSynced, session],
  );

  useEffect(() => {
    const interval = setInterval(() => {
      const el = getMediaElement();
      if (el && !el.paused && !el.ended) {
        void syncProgress('timeupdate', false);
      }
    }, 10_000);
    return () => {
      clearInterval(interval);
      void syncProgress('stop', true);
    };
  }, [getMediaElement, syncProgress]);

  const handleLoadedMetadata = () => {
    const el = getMediaElement();
    if (el && startSeconds > 0 && Number.isFinite(el.duration) && startSeconds < el.duration) {
      el.currentTime = startSeconds;
    }
  };

  const handleEnded = async () => {
    try {
      await setItemPlayedState(session, item.Id, true);
      setMarkedPlayed(true);
      setSyncMessage(`Marked as played on ${session.serverName}`);
      onProgressSynced();
    } catch {
      // Non-fatal on ended.
    }
  };

  const handleMarkPlayed = async () => {
    try {
      await setItemPlayedState(session, item.Id, true);
      setMarkedPlayed(true);
      setSyncMessage(`Marked as played on ${session.serverName}`);
      onProgressSynced();
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Unable to mark played.');
    }
  };

  const jumpToChapter = (seconds: number) => {
    const el = getMediaElement();
    if (!el) return;
    el.currentTime = seconds;
    void syncProgress('seek', true);
  };

  return (
    <div className="flex flex-1 flex-col overflow-y-auto bg-black text-white">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#0d1019] px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Close Player
          </button>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">
              {item.SeriesName
                ? `${item.SeriesName} ${episodeCode ? `· ${episodeCode} · ` : '· '}${item.Name}`
                : item.Name}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-white/60">
              <Radio className="h-3 w-3 text-[#00a4dc]" />
              <span>{syncMessage}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleMarkPlayed}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-white/90 hover:bg-white/10"
        >
          <CheckCircle2
            className={`h-3.5 w-3.5 ${markedPlayed ? 'text-emerald-400' : 'text-white/50'}`}
          />
          {markedPlayed ? 'Played' : 'Mark Played'}
        </button>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center p-4">
        {isAudio ? (
          <div className="flex w-full max-w-xl flex-col items-center gap-5 rounded-2xl border border-white/10 bg-[#121625] p-8">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={item.Name}
                className="h-56 w-56 rounded-xl object-cover shadow-2xl"
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center rounded-xl bg-white/5">
                <Music className="h-16 w-16 text-white/40" />
              </div>
            )}
            <div className="text-center">
              <div className="text-lg font-bold">{item.Name}</div>
              <div className="mt-1 text-sm text-white/60">
                {item.AlbumArtist || item.Artists?.join(', ') || item.Album || session.serverName}
              </div>
            </div>
            <audio
              ref={audioRef}
              src={streamUrl}
              controls
              autoPlay
              onLoadedMetadata={handleLoadedMetadata}
              onPause={() => void syncProgress('pause', true)}
              onPlay={() => void syncProgress('unpause', true)}
              onSeeked={() => void syncProgress('seek', true)}
              onEnded={() => void handleEnded()}
              onError={() =>
                setPlaybackError(
                  'Browser audio player could not decode this stream container/codec directly.',
                )
              }
              className="w-full"
            />
          </div>
        ) : (
          <video
            ref={videoRef}
            src={streamUrl}
            controls
            autoPlay
            playsInline
            onLoadedMetadata={handleLoadedMetadata}
            onPause={() => void syncProgress('pause', true)}
            onPlay={() => void syncProgress('unpause', true)}
            onSeeked={() => void syncProgress('seek', true)}
            onEnded={() => void handleEnded()}
            onError={() =>
              setPlaybackError(
                'Browser HTML5 video player could not decode this file codec natively (Chromium supports MP4/H.264 and WebM/VP9/AV1 directly).',
              )
            }
            className="max-h-[72vh] w-full max-w-6xl rounded-xl bg-black shadow-2xl"
          />
        )}

        {playbackError && (
          <div className="mt-4 max-w-2xl rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
            {playbackError}
          </div>
        )}

        {item.Chapters && item.Chapters.length > 0 && (
          <div className="mt-4 flex w-full max-w-6xl flex-wrap gap-2">
            {item.Chapters.map((chapter, idx) => {
              const sec = ticksToSeconds(chapter.StartPositionTicks);
              return (
                <button
                  key={`${chapter.StartPositionTicks}-${idx}`}
                  type="button"
                  onClick={() => jumpToChapter(sec)}
                  className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-white/85 hover:border-[#00a4dc] hover:text-white"
                >
                  {chapter.Name || `Chapter ${idx + 1}`} · {formatClockTime(sec)}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
