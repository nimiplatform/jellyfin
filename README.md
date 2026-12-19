# Jellyfin (Nimi v2 Standalone Adaptation)

Local-first **Personal Home Cinema & Media Theater** adapted from upstream [jellyfin/jellyfin](https://github.com/jellyfin/jellyfin) (baseline commit `4ed6ac1`, GPL-2.0 License) for Nimi (`managed-web` + `web`).

## Features

- **Home Cinema Shelves & Library**: Signature Jellyfin deep-obsidian / violet-cyan cinema hub with a live **Continue Watching** progress rail (resuming exact timestamps), **Movies**, **TV Shows**, **Music & Concerts**, and **Collections** filters, procedural 2:3 cinematic poster cards with runtime/year/4K/HDR/Dolby/FLAC badges, genre and search filtering, favorites/watched toggles, and an Add Local Media modal.
- **Theater Player & WebVTT/SRT Subtitles**: Client-side HTML5 `<video>` and widescreen cinema preview stage supporting local `.mp4`/`.webm`/`.mkv` video file drop, real `.vtt` and `.srt` subtitle parsing with live synchronized caption overlay, playback speed controls (`0.75×`–`2.0×`), interactive chapter markers, timestamped Watch Party / Film Study notes, and `.jellyfin-catalog.json` / `.m3u8` playlist export & import.
- **On-Demand AI Film Curator (`cinema_curator`)**: Slide-over drawer hosting `<nimi-model-pill slot-id="cinema_curator">` that generates tailored film & double-feature recommendations and adds curated entries straight to the local library in one click.
- **Cross-App Integration (`io.github.nimiplatform.jellyfin.library.v1`)**: Passively exposes read-only `library.search` and `library.list_continue_watching` when connected to Nimi Runtime.

## Development

```bash
pnpm install
pnpm exec nimi-app sync
pnpm run dev:web        # http://127.0.0.1:4534
pnpm run typecheck
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

## License & Attribution

Licensed under the **GNU General Public License v2.0** — see [LICENSE](./LICENSE). Adapted from upstream [Jellyfin](https://github.com/jellyfin/jellyfin) by the Jellyfin Contributors.
