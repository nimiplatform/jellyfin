import React, { useState } from 'react';
import { Film, Upload, X } from 'lucide-react';
import { parseSubtitles, serializeToWebVtt } from '@/core/subtitles';
import type {
  AudioCodec,
  MediaItem,
  MediaKind,
  PosterMotif,
  VideoCodec,
} from '@/core/types';

interface AddMediaModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAddItem: (
    item: MediaItem,
    localVideoFile?: File,
  ) => void;
}

const MOTIFS: readonly PosterMotif[] = [
  'orbit',
  'prism',
  'neon',
  'horizon',
  'vinyl',
  'noir',
];

const PALETTES: readonly (readonly [string, string, string])[] = [
  ['#16102d', '#aa5cc3', '#00a4dc'],
  ['#12192c', '#00a4dc', '#38bdf8'],
  ['#221129', '#e879f9', '#6366f1'],
  ['#101d26', '#2dd4bf', '#aa5cc3'],
];

export const AddMediaModal: React.FC<AddMediaModalProps> = ({
  open,
  onClose,
  onAddItem,
}) => {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<MediaKind>('movie');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [runtimeMin, setRuntimeMin] = useState('112');
  const [director, setDirector] = useState('');
  const [genresText, setGenresText] = useState('Sci-Fi, Drama');
  const [videoCodec, setVideoCodec] = useState<VideoCodec>('4K HDR10');
  const [audioCodec, setAudioCodec] = useState<AudioCodec>('Dolby Atmos');
  const [overview, setOverview] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subtitleVtt, setSubtitleVtt] = useState('');
  const [subtitleLabel, setSubtitleLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleVideoPick = (file: File | null) => {
    if (!file) return;
    setVideoFile(file);
    if (!title.trim()) {
      const cleanName = file.name
        .replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/[._-]+/g, ' ')
        .trim();
      setTitle(cleanName);
    }
  };

  const handleSubtitlePick = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSubtitles(text);
      if (parsed.length === 0) {
        setError('Subtitle file contained no valid WebVTT or SRT cues.');
        return;
      }
      setSubtitleVtt(serializeToWebVtt(parsed));
      setSubtitleLabel(`${file.name} (${parsed.length} cues)`);
      setError(null);
    } catch {
      setError('Could not read the selected subtitle file.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Enter a title or pick a local media file first.');
      return;
    }

    const parsedYear = Number.parseInt(year, 10);
    const safeYear =
      Number.isFinite(parsedYear) && parsedYear >= 1895 && parsedYear <= 2100
        ? parsedYear
        : new Date().getFullYear();

    const parsedMins = Number.parseInt(runtimeMin, 10);
    const runtimeSec =
      Number.isFinite(parsedMins) && parsedMins >= 1 && parsedMins <= 600
        ? parsedMins * 60
        : 6000;

    const genres = genresText
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean)
      .slice(0, 4);

    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || 'local-media';
    const id = `jf-local-${slug}-${Date.now().toString(36)}`;
    const hash = cleanTitle
      .split('')
      .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 0);

    const newItem: MediaItem = {
      id,
      title: cleanTitle,
      kind,
      year: safeYear,
      runtimeSec,
      resumeSec: 0,
      watched: false,
      favorite: false,
      rating: 8.4,
      contentRating: 'NR',
      genres: genres.length > 0 ? genres : ['Personal Library'],
      director: director.trim() || 'Local Media Archive',
      overview:
        overview.trim() ||
        'Added directly to your personal offline Jellyfin Home Cinema library.',
      videoCodec,
      audioCodec,
      posterPalette: PALETTES[hash % PALETTES.length],
      posterMotif: kind === 'music' ? 'vinyl' : MOTIFS[hash % MOTIFS.length],
      chapters: [
        { id: `${id}-ch-1`, title: 'Opening', startSec: 0 },
        {
          id: `${id}-ch-2`,
          title: 'Midpoint',
          startSec: Math.floor(runtimeSec * 0.45),
        },
        {
          id: `${id}-ch-3`,
          title: 'Finale',
          startSec: Math.floor(runtimeSec * 0.8),
        },
      ],
      subtitlesVtt:
        subtitleVtt ||
        `WEBVTT\n\n1\n00:00:01.000 --> 00:00:07.000\n${cleanTitle} (${safeYear})\n`,
      notes: [],
      source: videoFile ? 'local-file' : 'library',
      ...(videoFile ? { localFileName: videoFile.name } : {}),
      addedAt: new Date().toISOString(),
    };

    onAddItem(newItem, videoFile ?? undefined);
    setTitle('');
    setDirector('');
    setOverview('');
    setVideoFile(null);
    setSubtitleVtt('');
    setSubtitleLabel('');
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="Add Local Media Item"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--jf-surface)',
          borderColor: 'var(--jf-border-strong)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{
            backgroundColor: 'var(--jf-bg-elevated)',
            borderColor: 'var(--jf-border)',
          }}
        >
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4" style={{ color: 'var(--jf-cyan)' }} />
            <h2 className="text-sm font-semibold">Add Local Media to Library</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Media Modal"
            className="rounded-lg p-1.5"
            style={{ color: 'var(--jf-text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-medium">Local Video File (optional)</span>
              <div
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 py-2"
                style={{
                  borderColor: 'var(--jf-accent-border)',
                  backgroundColor: 'var(--jf-surface-muted)',
                }}
              >
                <Upload className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--jf-cyan)' }} />
                <span className="truncate" style={{ color: 'var(--jf-text-muted)' }}>
                  {videoFile ? videoFile.name : '.mp4 / .webm / .mkv'}
                </span>
                <input
                  type="file"
                  accept="video/*,.mkv,.mp4,.webm"
                  className="hidden"
                  onChange={(e) => handleVideoPick(e.target.files?.[0] ?? null)}
                />
              </div>
            </label>

            <label className="block space-y-1">
              <span className="font-medium">Subtitle Track (optional)</span>
              <div
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 py-2"
                style={{
                  borderColor: 'var(--jf-border-strong)',
                  backgroundColor: 'var(--jf-surface-muted)',
                }}
              >
                <Upload className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--jf-violet)' }} />
                <span className="truncate" style={{ color: 'var(--jf-text-muted)' }}>
                  {subtitleLabel || '.vtt / .srt captions'}
                </span>
                <input
                  type="file"
                  accept=".vtt,.srt,text/vtt,text/plain"
                  className="hidden"
                  onChange={(e) => void handleSubtitlePick(e.target.files?.[0] ?? null)}
                />
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block space-y-1 sm:col-span-2">
              <span className="font-medium">Title *</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Blade Runner 2049"
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              />
            </label>

            <label className="block space-y-1">
              <span className="font-medium">Category</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as MediaKind)}
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              >
                <option value="movie">Movie</option>
                <option value="series">TV Show</option>
                <option value="music">Music &amp; Concert</option>
                <option value="collection">Collection</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="block space-y-1">
              <span className="font-medium">Year</span>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full rounded-xl border px-2.5 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Runtime (min)</span>
              <input
                type="number"
                value={runtimeMin}
                onChange={(e) => setRuntimeMin(e.target.value)}
                className="w-full rounded-xl border px-2.5 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Video / Format</span>
              <select
                value={videoCodec}
                onChange={(e) => setVideoCodec(e.target.value as VideoCodec)}
                className="w-full rounded-xl border px-2 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              >
                <option value="4K DV">4K DV</option>
                <option value="4K HDR10">4K HDR10</option>
                <option value="AV1 4K">AV1 4K</option>
                <option value="1080p HEVC">1080p HEVC</option>
                <option value="FLAC 24-bit">FLAC 24-bit</option>
                <option value="DSD Stereo">DSD Stereo</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Audio</span>
              <select
                value={audioCodec}
                onChange={(e) => setAudioCodec(e.target.value as AudioCodec)}
                className="w-full rounded-xl border px-2 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              >
                <option value="Dolby Atmos">Dolby Atmos</option>
                <option value="DTS-HD MA">DTS-HD MA</option>
                <option value="TrueHD 7.1">TrueHD 7.1</option>
                <option value="FLAC 2.0">FLAC 2.0</option>
                <option value="AAC 5.1">AAC 5.1</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-medium">Director / Artist</span>
              <input
                type="text"
                value={director}
                onChange={(e) => setDirector(e.target.value)}
                placeholder="e.g. Denis Villeneuve"
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Genres (comma-separated)</span>
              <input
                type="text"
                value={genresText}
                onChange={(e) => setGenresText(e.target.value)}
                placeholder="Sci-Fi, Neo-Noir"
                className="w-full rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: 'var(--jf-surface-muted)',
                  borderColor: 'var(--jf-border-strong)',
                  color: 'var(--jf-text)',
                }}
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-medium">Overview</span>
            <textarea
              rows={2}
              value={overview}
              onChange={(e) => setOverview(e.target.value)}
              placeholder="Short synopsis or concert liner note…"
              className="w-full resize-none rounded-xl border px-3 py-2 outline-none"
              style={{
                backgroundColor: 'var(--jf-surface-muted)',
                borderColor: 'var(--jf-border-strong)',
                color: 'var(--jf-text)',
              }}
            />
          </label>

          {error && (
            <p
              className="rounded-lg px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--jf-rose-soft)',
                color: 'var(--jf-rose)',
              }}
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border px-3.5 py-2 font-medium"
              style={{
                borderColor: 'var(--jf-border-strong)',
                color: 'var(--jf-text-muted)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="jf-gradient-bg rounded-xl px-4 py-2 font-semibold text-white"
            >
              Add to Library
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
