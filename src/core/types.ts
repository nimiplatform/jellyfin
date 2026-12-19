export type MediaKind = 'movie' | 'series' | 'music' | 'collection';

export type VideoCodec =
  | '4K DV'
  | '4K HDR10'
  | 'AV1 4K'
  | '1080p HEVC'
  | 'FLAC 24-bit'
  | 'DSD Stereo';

export type AudioCodec =
  | 'Dolby Atmos'
  | 'DTS-HD MA'
  | 'TrueHD 7.1'
  | 'FLAC 2.0'
  | 'AAC 5.1';

export type PosterMotif = 'prism' | 'horizon' | 'orbit' | 'neon' | 'vinyl' | 'noir';

export type MediaItemSource = 'library' | 'local-file' | 'ai-curator' | 'imported';

export interface SubtitleCue {
  readonly id: string;
  readonly index: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}

export interface ChapterMarker {
  readonly id: string;
  readonly title: string;
  readonly startSec: number;
}

export interface WatchNote {
  readonly id: string;
  readonly timestampSec: number;
  readonly author: string;
  readonly text: string;
  readonly createdAt: string;
}

export interface MediaItem {
  readonly id: string;
  readonly title: string;
  readonly kind: MediaKind;
  readonly year: number;
  readonly runtimeSec: number;
  readonly resumeSec: number;
  readonly watched: boolean;
  readonly favorite: boolean;
  readonly rating: number;
  readonly contentRating: string;
  readonly genres: readonly string[];
  readonly director: string;
  readonly overview: string;
  readonly videoCodec: VideoCodec;
  readonly audioCodec: AudioCodec;
  readonly collectionTag?: string;
  readonly episodeLabel?: string;
  readonly posterPalette: readonly [string, string, string];
  readonly posterMotif: PosterMotif;
  readonly chapters: readonly ChapterMarker[];
  readonly subtitlesVtt: string;
  readonly notes: readonly WatchNote[];
  readonly source: MediaItemSource;
  readonly localFileName?: string;
  readonly addedAt: string;
  readonly lastPlayedAt?: string;
}

export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 2;

export interface JellyfinState {
  readonly serverName: string;
  readonly items: readonly MediaItem[];
  readonly activeItemId: string;
  readonly playbackSpeed: PlaybackSpeed;
  readonly subtitlesEnabled: boolean;
  readonly theme: 'dark' | 'light';
}

export interface CuratedFilmRecommendation {
  readonly title: string;
  readonly year: number;
  readonly kind: MediaKind;
  readonly runtimeMin: number;
  readonly genres: readonly string[];
  readonly director: string;
  readonly overview: string;
  readonly videoCodec: VideoCodec;
  readonly audioCodec: AudioCodec;
  readonly contentRating: string;
  readonly rating: number;
}

export interface CuratedFilmPlan {
  readonly collectionTitle: string;
  readonly moodTag: string;
  readonly curatorialNote: string;
  readonly featuredFilm: CuratedFilmRecommendation;
  readonly doubleFeatureTitle: string;
  readonly pairingReason: string;
  readonly watchOrderNotes: readonly string[];
}

export interface LibraryFilterOptions {
  readonly kind?: MediaKind | 'all';
  readonly genre?: string;
  readonly query?: string;
  readonly favoritesOnly?: boolean;
}
