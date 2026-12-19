import React, { useState } from 'react';
import { CheckCircle2, Film, Music, Tv } from 'lucide-react';
import {
  formatEpisodeCode,
  getItemProgressPercent,
  getPrimaryImageUrl,
  isPlayableAudioItem,
} from '@/core/jellyfin-api';
import type { ConnectedJellyfinSession, JellyfinBaseItem } from '@/core/jellyfin-types';

interface MediaPosterProps {
  readonly session: ConnectedJellyfinSession;
  readonly item: JellyfinBaseItem;
  readonly onSelect: (item: JellyfinBaseItem) => void;
  readonly showProgress?: boolean;
}

export const MediaPoster: React.FC<MediaPosterProps> = ({
  session,
  item,
  onSelect,
  showProgress = false,
}) => {
  const [imageFailed, setImageFailed] = useState(false);
  const imageTag = item.ImageTags?.Primary;
  const primaryImageId = imageTag ? item.Id : item.SeriesId || item.Id;
  const imageUrl = !imageFailed
    ? getPrimaryImageUrl(session, primaryImageId, { tag: imageTag, fillWidth: 380 })
    : null;
  const episodeCode = formatEpisodeCode(item);
  const progress = getItemProgressPercent(item);
  const isPlayed = Boolean(item.UserData?.Played);
  const isAudio = isPlayableAudioItem(item) || item.Type === 'MusicAlbum';

  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="jf-poster-card group flex flex-col text-left rounded-xl overflow-hidden border bg-[var(--jf-surface)] border-[var(--jf-border)] hover:border-[var(--jf-cyan)] focus:outline-none focus:ring-2 focus:ring-[var(--jf-cyan)]"
    >
      <div
        className={`relative w-full overflow-hidden bg-[var(--jf-surface-muted)] ${
          isAudio ? 'aspect-square' : 'aspect-[2/3]'
        }`}
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={item.Name}
            loading="lazy"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-[var(--jf-text-muted)]">
            {isAudio ? (
              <Music className="h-8 w-8 opacity-60" />
            ) : item.Type === 'Series' || item.Type === 'Episode' ? (
              <Tv className="h-8 w-8 opacity-60" />
            ) : (
              <Film className="h-8 w-8 opacity-60" />
            )}
            <span className="line-clamp-3 text-xs font-medium text-[var(--jf-text)]">
              {item.Name}
            </span>
          </div>
        )}

        {isPlayed && (
          <span
            title="Watched"
            className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-emerald-300"
          >
            <CheckCircle2 className="h-3 w-3" />
          </span>
        )}

        {typeof item.CommunityRating === 'number' && (
          <span className="absolute left-2 top-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
            ★ {item.CommunityRating.toFixed(1)}
          </span>
        )}

        {showProgress && progress > 0 && progress < 100 && (
          <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/70">
            <div
              className="h-full jf-gradient-bg"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-0.5 p-2.5">
        <div className="line-clamp-1 text-sm font-semibold text-[var(--jf-text)]">
          {item.SeriesName ? item.SeriesName : item.Name}
        </div>
        <div className="line-clamp-1 text-xs text-[var(--jf-text-muted)]">
          {item.SeriesName
            ? `${episodeCode ? `${episodeCode} · ` : ''}${item.Name}`
            : item.ProductionYear
              ? `${item.ProductionYear}${item.Genres?.[0] ? ` · ${item.Genres[0]}` : ''}`
              : item.AlbumArtist || item.Artists?.[0] || item.Type}
        </div>
      </div>
    </button>
  );
};
