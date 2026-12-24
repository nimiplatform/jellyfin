> **Independent Nimi adaptation** of [jellyfin/jellyfin](https://github.com/jellyfin/jellyfin)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Jellyfin — Real Jellyfin Media Companion (Nimi Native Desktop App)

Real **Jellyfin Media Companion** (`native` Electron carrier) adapted for Nimi Desktop (GPL-2.0 License). Connects directly to your self-hosted Jellyfin server (`http://` on LAN/loopback or `https://` remote) via the official Jellyfin REST API through a scoped main-process proxy. No bundled .NET server and zero fake/mock catalog data.

## Features

- **Real Jellyfin REST API Companion**: Connect via Server URL + Username/Password (`POST /Users/AuthenticateByName` with `MediaBrowser` auth headers) or API Key, test connectivity (`GET /System/Info/Public`), browse live Library Views (`GET /Users/{userId}/Views`), Continue Watching (`GET /Users/{userId}/Items`), full Item Metadata & Chapters (`GET /Users/{userId}/Items/{itemId}`), Cover Art (`/Items/{itemId}/Images/Primary`), HTML5 streaming with HTTP `Range` seeking (`/Videos/{itemId}/stream`, `/Audio/{itemId}/stream`), and real watch-progress & played-state write-back (`POST /Sessions/Playing/Progress`, `POST /Users/{userId}/PlayedItems/{itemId}`).
- **Scoped Main-Process Proxy Security**: Strictly allows only the user-configured Jellyfin server origin, blocks cloud metadata hosts and unconfigured origins (`403`), fails closed (`403`) on any cross-origin redirect carrying a request body, and strips credential headers (`Authorization`, `X-Emby-Authorization`, `X-Emby-Token`, `X-MediaBrowser-Token`, `Cookie`) on any bodyless cross-origin redirect.
- **On-Demand Cinema Copilot (`Alt+J`, `curator` slot)**: Grounded **Tonight's Pick** recommendations, spoiler-free **Previously On...** recaps from real Jellyfin watch progress, and **Watch-Queue Curation**.
- **Cross-App Media Integration (`io.github.nimiplatform.jellyfin.media.v1`)**: Exposes live Jellyfin-server-backed read operations (`media.list_libraries`, `media.list_continue_watching`, `media.search_items`), failing closed when disconnected or given invalid inputs.

## Development

```bash
pnpm install
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:electron
pnpm exec nimi-app check
```

## License & Attribution

Licensed under the **GNU General Public License v2.0** — see [LICENSE](./LICENSE). Adapted for Nimi Desktop using the official Jellyfin REST API.
