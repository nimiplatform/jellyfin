import type { SubtitleCue } from './types';

export type SubtitleFormat = 'vtt' | 'srt';

const TIMESTAMP_PATTERN =
  /^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{1,3})$/;

/**
 * Parses a WebVTT (`HH:MM:SS.mmm` or `MM:SS.mmm`) or SubRip (`HH:MM:SS,mmm`)
 * timestamp string into seconds. Returns `null` if invalid.
 */
export function parseSubtitleTimestamp(raw: string): number | null {
  const match = raw.trim().match(TIMESTAMP_PATTERN);
  if (!match) return null;

  const hours = match[1] ? Number.parseInt(match[1], 10) : 0;
  const minutes = Number.parseInt(match[2], 10);
  const seconds = Number.parseInt(match[3], 10);
  const millisRaw = match[4].padEnd(3, '0');
  const millis = Number.parseInt(millisRaw, 10);

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(millis) ||
    minutes >= 60 ||
    seconds >= 60
  ) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

/**
 * Formats seconds as `MM:SS` or `H:MM:SS` for cinema playback UI.
 */
export function formatTimestamp(totalSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Formats seconds into canonical WebVTT timestamp (`HH:MM:SS.mmm`).
 */
export function formatVttTimestamp(totalSec: number): string {
  const safeMs = Math.max(
    0,
    Math.round((Number.isFinite(totalSec) ? totalSec : 0) * 1000),
  );
  const hours = Math.floor(safeMs / 3_600_000);
  const minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Formats a media runtime in human-readable form (e.g., `2h 14m` or `48m`).
 */
export function formatRuntime(runtimeSec: number): string {
  const totalMin = Math.max(1, Math.round(runtimeSec / 60));
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function sanitizeCueText(rawLines: readonly string[]): string {
  return rawLines
    .map((line) =>
      line
        .replace(/<\/?(?:i|b|u|c|v|lang|ruby|rt)(?:\.[^>\s]*|\s+[^>]*)?>/gi, '')
        .replace(/<font[^>]*>|<\/font>/gi, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('\n');
}

export function detectSubtitleFormat(
  content: string,
  fileName?: string,
): SubtitleFormat {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.vtt')) return 'vtt';
  const trimmed = content.replace(/^\uFEFF/, '').trimStart();
  if (/^WEBVTT\b/i.test(trimmed)) return 'vtt';
  if (/\d{2}:\d{2}:\d{2},\d{3}\s*-->/.test(trimmed)) return 'srt';
  return 'vtt';
}

/**
 * Parses both WebVTT (`.vtt`) and SubRip (`.srt`) subtitle tracks into
 * sorted, sanitized `SubtitleCue` objects.
 */
export function parseSubtitles(content: string): SubtitleCue[] {
  if (!content || !content.trim()) return [];

  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0);

    if (lines.length === 0) continue;

    const firstTrimmed = lines[0].trim();
    if (
      /^WEBVTT\b/i.test(firstTrimmed) ||
      /^NOTE\b/i.test(firstTrimmed) ||
      /^STYLE\b/i.test(firstTrimmed) ||
      /^REGION\b/i.test(firstTrimmed)
    ) {
      continue;
    }

    let timingLineIdx = lines.findIndex((line) => line.includes('-->'));
    if (timingLineIdx < 0) continue;

    const timingLine = lines[timingLineIdx];
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length < 2) continue;

    const startRaw = arrowParts[0].trim();
    // Strip WebVTT cue settings following end timestamp (e.g., `align:center line:85%`)
    const endRaw = arrowParts[1].trim().split(/\s+/)[0] ?? '';

    const startSec = parseSubtitleTimestamp(startRaw);
    const endSec = parseSubtitleTimestamp(endRaw);
    if (startSec === null || endSec === null || endSec < startSec) {
      continue;
    }

    const textLines = lines.slice(timingLineIdx + 1);
    const text = sanitizeCueText(textLines);
    if (!text) continue;

    const optionalId =
      timingLineIdx > 0 ? lines[timingLineIdx - 1].trim() : '';

    cues.push({
      id: optionalId || `cue-${cues.length + 1}`,
      index: cues.length + 1,
      startSec,
      endSec,
      text,
    });
  }

  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  return cues.map((cue, idx) => ({
    ...cue,
    index: idx + 1,
  }));
}

/**
 * Looks up all active subtitle cues at `currentTimeSec` (inclusive bounds).
 */
export function findActiveSubtitleCues(
  cues: readonly SubtitleCue[],
  currentTimeSec: number,
): SubtitleCue[] {
  if (!Number.isFinite(currentTimeSec) || cues.length === 0) return [];
  return cues.filter(
    (cue) => currentTimeSec >= cue.startSec && currentTimeSec <= cue.endSec,
  );
}

/**
 * Serializes `SubtitleCue[]` into a standards-compliant WebVTT document.
 */
export function serializeToWebVtt(cues: readonly SubtitleCue[]): string {
  const lines: string[] = ['WEBVTT', ''];
  cues.forEach((cue, idx) => {
    lines.push(`${idx + 1}`);
    lines.push(
      `${formatVttTimestamp(cue.startSec)} --> ${formatVttTimestamp(cue.endSec)}`,
    );
    lines.push(cue.text);
    lines.push('');
  });
  return lines.join('\n').trimEnd() + '\n';
}
