import type { JellyfinState, MediaItem } from './types';

export const SEED_MEDIA_ITEMS: readonly MediaItem[] = [
  {
    id: 'jf-solaris-meridian',
    title: 'Solaris Meridian',
    kind: 'movie',
    year: 2024,
    runtimeSec: 8040, // 2h 14m
    resumeSec: 2300, // 38:20
    watched: false,
    favorite: true,
    rating: 8.9,
    contentRating: 'PG-13',
    genres: ['Sci-Fi', 'Mystery', 'Drama'],
    director: 'Elena Rostova',
    overview:
      'Aboard a deep-orbit observatory monitoring a drifting ocean world, an acoustic cartographer uncovers time-shifted transmissions echoing her own crew logs.',
    videoCodec: '4K DV',
    audioCodec: 'Dolby Atmos',
    collectionTag: 'Orbital Cinema',
    posterPalette: ['#150f2e', '#aa5cc3', '#00a4dc'],
    posterMotif: 'orbit',
    chapters: [
      { id: 'sm-ch-1', title: 'I. Orbital Wake', startSec: 0 },
      { id: 'sm-ch-2', title: 'II. The Meridian Buoy', startSec: 1320 },
      { id: 'sm-ch-3', title: 'III. Acoustic Echoes', startSec: 2295 },
      { id: 'sm-ch-4', title: 'IV. Glass Horizon', startSec: 4680 },
      { id: 'sm-ch-5', title: 'V. Return Telemetry', startSec: 6900 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:00.500 --> 00:00:07.000
[LOW ORBITAL HUM RESONATES THROUGH THE OBSERVATORY HULL]

2
00:00:07.500 --> 00:00:14.000
Station log 419. The sea beneath Meridian Station has gone completely mirror-flat.

3
00:38:18.000 --> 00:38:25.000
Listen closely to channel four—those aren't solar flares.

4
00:38:25.500 --> 00:38:33.000
That's our own telemetry sweep coming back eleven minutes early.

5
00:38:33.500 --> 00:38:42.000
Keep the hydrophones open and mark the phase offset in the film log.

6
01:18:00.000 --> 01:18:08.000
Every wave crest maps a doorway across the upper atmosphere.
`,
    notes: [
      {
        id: 'sm-note-1',
        timestampSec: 1320,
        author: 'Host',
        text: 'Anamorphic lens flare transition into Chapter II mirrors the opening radar sweep.',
        createdAt: '2026-11-12T20:15:00.000Z',
      },
      {
        id: 'sm-note-2',
        timestampSec: 2300,
        author: 'Watch Party',
        text: 'Atmos height channel shifts right when the returning telemetry cue starts.',
        createdAt: '2026-11-12T20:42:00.000Z',
      },
    ],
    source: 'library',
    addedAt: '2026-10-04T18:00:00.000Z',
    lastPlayedAt: '2026-12-18T22:15:00.000Z',
  },
  {
    id: 'jf-nocturne-kowloon',
    title: 'Nocturne in Kowloon',
    kind: 'movie',
    year: 2023,
    runtimeSec: 6720, // 1h 52m
    resumeSec: 3975, // 1:06:15
    watched: false,
    favorite: true,
    rating: 8.6,
    contentRating: 'R',
    genres: ['Neo-Noir', 'Thriller', 'Crime'],
    director: 'Marcus Leung',
    overview:
      'During a monsoon blackout, a midnight tape restoration archivist traces an unmarked 35mm reel through rain-slicked neon arcades and rooftop jazz clubs.',
    videoCodec: '4K HDR10',
    audioCodec: 'DTS-HD MA',
    collectionTag: 'Late-Night Neo-Noir',
    posterPalette: ['#1c0f24', '#ec4899', '#00a4dc'],
    posterMotif: 'neon',
    chapters: [
      { id: 'nk-ch-1', title: 'Neon Rain', startSec: 0 },
      { id: 'nk-ch-2', title: 'The Unmarked Reel', startSec: 1480 },
      { id: 'nk-ch-3', title: 'Harbor Ferry Transfer', startSec: 3970 },
      { id: 'nk-ch-4', title: 'Dawn Over Victoria', startSec: 5580 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.000 --> 00:00:07.500
[MONSOON RAIN DRUMS AGAINST CORRUGATED AWNINGS]

2
00:00:08.000 --> 00:00:15.000
Every lost print in this city eventually surfaces on Nathan Road.

3
01:06:13.000 --> 01:06:21.000
The ferry leaves in four minutes—keep the canister under your coat.

4
01:06:21.500 --> 01:06:29.000
If the splice holds through reel three, we have the full unedited ending.
`,
    notes: [
      {
        id: 'nk-note-1',
        timestampSec: 3975,
        author: 'Host',
        text: 'Sodium-vapor cyan/magenta split lighting on the harbor pier is peak HDR10 grading.',
        createdAt: '2026-12-10T23:04:00.000Z',
      },
    ],
    source: 'library',
    addedAt: '2026-10-12T19:30:00.000Z',
    lastPlayedAt: '2026-12-17T23:10:00.000Z',
  },
  {
    id: 'jf-archive-of-glass',
    title: 'Archive of Glass',
    kind: 'series',
    year: 2025,
    runtimeSec: 3240, // 54m
    resumeSec: 1180, // 19:40
    watched: false,
    favorite: false,
    rating: 8.8,
    contentRating: 'TV-14',
    genres: ['Sci-Fi', 'Drama', 'Mystery'],
    director: 'Sora Takahashi',
    episodeLabel: 'S02 · E04 — Signal Lost',
    overview:
      'When a subterranean vault storing optical quartz memories begins replaying uncataloged dreams, two archivists race to isolate the corrupted crystal.',
    videoCodec: '4K HDR10',
    audioCodec: 'Dolby Atmos',
    collectionTag: 'Prestige Series',
    posterPalette: ['#0d182b', '#00a4dc', '#7c3aed'],
    posterMotif: 'prism',
    chapters: [
      { id: 'ag-ch-1', title: 'Cold Open: Vault 7', startSec: 0 },
      { id: 'ag-ch-2', title: 'Quartz Resonance', startSec: 1175 },
      { id: 'ag-ch-3', title: 'The Second Index', startSec: 2210 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.000 --> 00:00:08.000
Previously on Archive of Glass: Vault Seven sealed itself from the inside.

2
00:19:38.000 --> 00:19:46.000
Refraction index is climbing—someone indexed this prism twice.

3
00:19:46.500 --> 00:19:54.000
Pause the optical reader before the whole shelf re-encodes.
`,
    notes: [],
    source: 'library',
    addedAt: '2026-11-01T14:00:00.000Z',
    lastPlayedAt: '2026-12-16T21:30:00.000Z',
  },
  {
    id: 'jf-kyoto-acoustic',
    title: 'Kyoto Acoustic Sessions (Live)',
    kind: 'music',
    year: 2024,
    runtimeSec: 4680, // 1h 18m
    resumeSec: 0,
    watched: false,
    favorite: true,
    rating: 9.1,
    contentRating: 'G',
    genres: ['Concert', 'Ambient Jazz', 'Acoustic'],
    director: 'Haruto Ensemble',
    overview:
      'Recorded live in a cedar timber hall in Higashiyama with minimalist ribbon microphones—an intimate 24-bit lossless concert film of piano, cello, and koto.',
    videoCodec: 'FLAC 24-bit',
    audioCodec: 'FLAC 2.0',
    collectionTag: 'Live Studio Sessions',
    posterPalette: ['#151b24', '#2dd4bf', '#aa5cc3'],
    posterMotif: 'vinyl',
    chapters: [
      { id: 'ka-ch-1', title: 'Track 01 · Cedar Prelude', startSec: 0 },
      { id: 'ka-ch-2', title: 'Track 02 · Rain on Moss', startSec: 840 },
      { id: 'ka-ch-3', title: 'Track 03 · Evening Lanterns', startSec: 2100 },
      { id: 'ka-ch-4', title: 'Track 04 · Encore in D Minor', startSec: 3600 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.000 --> 00:00:09.000
♪ [SOFT FELT PIANO ARPEGGIO — HIGASHIYAMA TIMBER HALL, 96kHz/24-BIT] ♪

2
00:00:10.000 --> 00:00:18.000
♪ [WARM CELLO BOW ENTRY — CEDAR PRELUDE] ♪
`,
    notes: [
      {
        id: 'ka-note-1',
        timestampSec: 840,
        author: 'Host',
        text: 'Incredible hall decay on Track 02 when the room mics open up.',
        createdAt: '2026-11-28T16:10:00.000Z',
      },
    ],
    source: 'library',
    addedAt: '2026-10-20T12:00:00.000Z',
  },
  {
    id: 'jf-cartographers-atlas',
    title: "The Cartographer's Atlas",
    kind: 'movie',
    year: 2021,
    runtimeSec: 7380, // 2h 03m
    resumeSec: 7380,
    watched: true,
    favorite: true,
    rating: 8.5,
    contentRating: 'PG',
    genres: ['Adventure', 'Drama', 'Historical'],
    director: 'Clara Lindqvist',
    overview:
      'In 1927, a Norwegian hydrographer sets out across uncharted fjords with hand-engraved copper plates to complete her father’s final maritime atlas.',
    videoCodec: '1080p HEVC',
    audioCodec: 'TrueHD 7.1',
    collectionTag: 'Nordic Horizons',
    posterPalette: ['#101e2b', '#38bdf8', '#818cf8'],
    posterMotif: 'horizon',
    chapters: [
      { id: 'ca-ch-1', title: 'Bergen Shipyard', startSec: 0 },
      { id: 'ca-ch-2', title: 'The Copper Plates', startSec: 2150 },
      { id: 'ca-ch-3', title: 'Northern Soundings', startSec: 5100 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.000 --> 00:00:08.000
Every coastline shifts faster than ink can dry on copper.

2
00:00:09.000 --> 00:00:16.000
Set the sextant by the headland lighthouse before the fog rolls in.
`,
    notes: [],
    source: 'library',
    addedAt: '2026-09-14T11:20:00.000Z',
    lastPlayedAt: '2026-11-20T21:00:00.000Z',
  },
  {
    id: 'jf-signal-and-static',
    title: 'Signal & Static',
    kind: 'series',
    year: 2024,
    runtimeSec: 2880, // 48m
    resumeSec: 0,
    watched: false,
    favorite: false,
    rating: 8.4,
    contentRating: 'TV-PG',
    genres: ['Documentary', 'Tech History'],
    director: 'Devon Brooks',
    episodeLabel: 'S01 · E01 — The First Broadcast',
    overview:
      'A sleek archival docuseries tracing open-source broadcasting, analog synthesizers, and community-built pirate cinema networks from 1978 to today.',
    videoCodec: 'AV1 4K',
    audioCodec: 'AAC 5.1',
    posterPalette: ['#151326', '#6366f1', '#06b6d4'],
    posterMotif: 'prism',
    chapters: [
      { id: 'ss-ch-1', title: 'Cathode Glow', startSec: 0 },
      { id: 'ss-ch-2', title: 'Public Airwaves', startSec: 1380 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.500 --> 00:00:08.500
Before streaming algorithms, every neighborhood had a late-night cinema dial.
`,
    notes: [],
    source: 'library',
    addedAt: '2026-11-05T09:00:00.000Z',
  },
  {
    id: 'jf-midnight-analog',
    title: 'Midnight Analog: Berlin Boiler',
    kind: 'music',
    year: 2023,
    runtimeSec: 3900, // 1h 05m
    resumeSec: 0,
    watched: false,
    favorite: false,
    rating: 8.7,
    contentRating: 'NR',
    genres: ['Electronic', 'Concert', 'Synth'],
    director: 'Klangwerk Collective',
    overview:
      'All-hardware modular synthesizer performance filmed inside a converted turbine hall, mixed natively in spatial Dolby Atmos.',
    videoCodec: 'FLAC 24-bit',
    audioCodec: 'Dolby Atmos',
    collectionTag: 'Live Studio Sessions',
    posterPalette: ['#1e112a', '#a855f7', '#22d3ee'],
    posterMotif: 'vinyl',
    chapters: [
      { id: 'ma-ch-1', title: 'Warmup Patch', startSec: 0 },
      { id: 'ma-ch-2', title: 'Turbine Sequence 09', startSec: 1620 },
      { id: 'ma-ch-3', title: 'Sub-Bass Finale', startSec: 3100 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.000 --> 00:00:08.000
♪ [ANALOG TAPE DELAY & MODULAR CLOCK SYNC AT 122 BPM] ♪
`,
    notes: [],
    source: 'library',
    addedAt: '2026-10-29T20:00:00.000Z',
  },
  {
    id: 'jf-criterion-midnight',
    title: 'Midnight Neo-Noir Anthology',
    kind: 'collection',
    year: 2022,
    runtimeSec: 11400, // 3h 10m
    resumeSec: 0,
    watched: false,
    favorite: true,
    rating: 9.0,
    contentRating: 'NR',
    genres: ['Neo-Noir', 'Mystery', 'Anthology'],
    director: 'Curated Double-Feature Box',
    overview:
      'A restored double-feature cinema box pairing rain-soaked detective mysteries with director commentary tracks and film-school lighting essays.',
    videoCodec: '4K HDR10',
    audioCodec: 'DTS-HD MA',
    collectionTag: 'Late-Night Neo-Noir',
    posterPalette: ['#12121f', '#aa5cc3', '#6366f1'],
    posterMotif: 'noir',
    chapters: [
      { id: 'cm-ch-1', title: 'Curator Introduction', startSec: 0 },
      { id: 'cm-ch-2', title: 'Feature I: Velvet Alibi', startSec: 420 },
      { id: 'cm-ch-3', title: 'Intermission Essay', startSec: 5900 },
      { id: 'cm-ch-4', title: 'Feature II: Last Train to Osaka', startSec: 6420 },
    ],
    subtitlesVtt: `WEBVTT

1
00:00:01.000 --> 00:00:08.500
Welcome to the Midnight Neo-Noir Anthology—restored in 4K HDR10 from original negatives.
`,
    notes: [],
    source: 'library',
    addedAt: '2026-11-18T17:45:00.000Z',
  },
];

export function createSeedJellyfinState(): JellyfinState {
  return {
    serverName: 'Home Cinema · Local Studio',
    items: SEED_MEDIA_ITEMS.map((item) => ({
      ...item,
      genres: [...item.genres],
      chapters: item.chapters.map((c) => ({ ...c })),
      notes: item.notes.map((n) => ({ ...n })),
    })),
    activeItemId: SEED_MEDIA_ITEMS[0].id,
    playbackSpeed: 1,
    subtitlesEnabled: true,
    theme: 'dark',
  };
}
