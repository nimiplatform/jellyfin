# Jellyfin — Personal Home Cinema & Media Theater

Jellyfin is a local-first personal home cinema studio inspired by the free-software Jellyfin Media System. Organize Movies, TV Shows, Music & Concerts, and curated Collections with glossy 2:3 cinema posters, resume exact playback timestamps from your **Continue Watching** rail, watch local video files (`.mp4`, `.webm`, `.mkv`) with real synchronized `.vtt` and `.srt` subtitle overlays, capture timestamped Watch Party and film study notes, exchange portable `.jellyfin-catalog.json` libraries or `.m3u8` playlists, and optionally summon the on-demand **AI Film Curator**.

## First Steps

1. **Browse Your Cinema Shelves & Continue Watching Rail — 100% Offline** — Jellyfin opens directly into your personal cinema library with no login wall or server setup required. Resume partially watched titles from the **Continue Watching** rail, filter across **Movies**, **TV Shows**, **Music & Concerts**, and **Collections**, search by title or genre, mark favorites or watched items, or click **Add Local Media** to catalog a new title or local video file.
2. **Play Local Videos & Synchronized WebVTT / SRT Subtitles in Theater** — Open any title in **Theater** to continue at its exact saved timestamp. Drop or select a local `.mp4`, `.webm`, or `.mkv` video file to play it directly in the browser HTML5 player, or step through chapters and synced subtitles on the built-in widescreen cinema preview stage. Drop any `.vtt` or `.srt` subtitle track to parse and overlay live captions, adjust playback speed (`0.75×` to `2.0×`), jump across chapter markers, and record timestamped film study notes.
3. **Export & Import Portable Libraries** — Export your entire library (including resume timestamps, chapters, WebVTT subtitles, and watch notes) as `.jellyfin-catalog.json`, or export and import standard `#EXTM3U` / `.m3u8` playlists to move collections across devices.

## On-Demand AI Film Curator (Nimi Runtime)

Click **AI Curator** in the top navigation bar whenever you want tailored movie or double-feature curation:

- Uses the optional `cinema_curator` (`text.generate`) model slot, configurable directly from the model pill inside the drawer.
- Accepts a mood, genre, runtime, or double-feature request (or one-click sample prompt), then proposes a curated featured film, double-feature pairing rationale, codec recommendation, and watch-party discussion notes.
- Click **Add Curated Film to Library** to add the curated entry and its notes directly into your local Jellyfin catalog.

If Nimi is not connected or no model is configured for `cinema_curator`, triggering generation opens Nimi Center to guide connection or model setup while keeping all local media items, resume timestamps, subtitle cues, and watch notes intact.

## Cross-App Library Integration

When connected to Nimi Runtime, Jellyfin passively provides the read-only integration `io.github.nimiplatform.jellyfin.library.v1` with two operations:

- `library.search` — Searches your local Jellyfin library by text query, media kind (`movie`, `series`, `music`, `collection`), genre, or favorites flag, returning metadata, codec badges, progress percentages, and note counts.
- `library.list_continue_watching` — Returns active in-progress titles from your **Continue Watching** rail sorted by most recent playback, including exact resume timestamps and remaining runtime.

## Data Handling & Storage

- Your media catalog, playback resume timestamps, watched/favorite flags, chapters, imported WebVTT/SRT subtitles, watch notes, and player preferences are saved locally in browser storage (`localStorage`).
- Local video files dropped into Theater are read strictly on-device through temporary browser `ObjectURL` handles and are never uploaded.
- Jellyfin makes zero direct external network requests and collects zero telemetry. Only explicit, user-triggered requests inside **AI Curator** send your prompt and compact catalog summary to your configured Nimi Runtime model slot.

## Limitations

- This standalone browser-first studio does not run the upstream .NET Jellyfin backend server, hardware FFmpeg transcoding, or DLNA/network streaming sockets. Local video playback depends on the codecs supported by your browser (`MP4/H.264`, `WebM/VP9/AV1`, and browser-playable `MKV` containers), while cataloging, resume tracking, WebVTT/SRT subtitle rendering, notes, and `.jellyfin-catalog.json` / `.m3u8` portability work completely offline.

## Help & Upstream Project

- Jellyfin Nimi adaptation & issue tracker: https://github.com/nimiplatform/jellyfin/issues
- Upstream Jellyfin project (GPL-2.0 License): https://github.com/jellyfin/jellyfin
- Official Jellyfin documentation: https://jellyfin.org/docs/
