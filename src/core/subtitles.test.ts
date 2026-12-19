import { describe, expect, it } from 'vitest';
import {
  detectSubtitleFormat,
  findActiveSubtitleCues,
  formatRuntime,
  formatTimestamp,
  formatVttTimestamp,
  parseSubtitles,
  parseSubtitleTimestamp,
  serializeToWebVtt,
} from './subtitles';

describe('WebVTT and SRT subtitle parser & active cue lookup', () => {
  it('parses WebVTT cues with headers, NOTE blocks, cue settings, and inline tags', () => {
    const vtt = `\uFEFFWEBVTT - Cinema Feature

NOTE
Timing verified against 24fps master

intro-1
00:02.500 --> 00:08.250 align:center line:85%
<i>Welcome to the</i> <b>Observatory</b>.

2
01:06:15.000 --> 01:06:22.500
Line one &amp; echo
Line two &lt;signal&gt;
`;

    expect(detectSubtitleFormat(vtt, 'track.vtt')).toBe('vtt');
    const cues = parseSubtitles(vtt);
    expect(cues).toHaveLength(2);

    expect(cues[0]).toMatchObject({
      id: 'intro-1',
      index: 1,
      startSec: 2.5,
      endSec: 8.25,
      text: 'Welcome to the Observatory.',
    });

    expect(cues[1]).toMatchObject({
      id: '2',
      index: 2,
      startSec: 3975,
      endSec: 3982.5,
      text: 'Line one & echo\nLine two <signal>',
    });
  });

  it('parses SubRip (.srt) files with comma milliseconds and sorts out-of-order cues', () => {
    const srt = `2
00:01:10,500 --> 00:01:14,000
Second cue chronologically.

1
00:00:04,250 --> 00:00:09,750
First cue chronologically.
`;

    expect(detectSubtitleFormat(srt, 'movie.srt')).toBe('srt');
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0].index).toBe(1);
    expect(cues[0].startSec).toBeCloseTo(4.25, 3);
    expect(cues[0].text).toBe('First cue chronologically.');
    expect(cues[1].index).toBe(2);
    expect(cues[1].startSec).toBeCloseTo(70.5, 3);
  });

  it('finds active cues accurately including overlapping cues and boundary timestamps', () => {
    const cues = parseSubtitles(`WEBVTT

1
00:00:10.000 --> 00:00:15.000
First speaker

2
00:00:13.000 --> 00:00:18.000
Overlapping speaker
`);

    expect(findActiveSubtitleCues(cues, 9.9)).toEqual([]);
    expect(findActiveSubtitleCues(cues, 10)).toHaveLength(1);
    expect(findActiveSubtitleCues(cues, 14)).toHaveLength(2);
    expect(findActiveSubtitleCues(cues, 18)).toHaveLength(1);
    expect(findActiveSubtitleCues(cues, 18.1)).toEqual([]);
  });

  it('serializes cues back into valid WebVTT and formats timestamps cleanly', () => {
    const original = parseSubtitles(`1
00:00:05,120 --> 00:00:09,500
Test cue round-trip
`);
    const vtt = serializeToWebVtt(original);
    expect(vtt).toContain('WEBVTT');
    expect(vtt).toContain('00:00:05.120 --> 00:00:09.500');
    const reparsed = parseSubtitles(vtt);
    expect(reparsed).toHaveLength(1);
    expect(reparsed[0].text).toBe('Test cue round-trip');

    expect(parseSubtitleTimestamp('bad-ts')).toBeNull();
    expect(parseSubtitleTimestamp('00:65:00.000')).toBeNull();
    expect(formatTimestamp(65)).toBe('01:05');
    expect(formatTimestamp(3975)).toBe('1:06:15');
    expect(formatVttTimestamp(3975.5)).toBe('01:06:15.500');
    expect(formatRuntime(8040)).toBe('2h 14m');
    expect(formatRuntime(2880)).toBe('48m');
  });
});
