# Jellyfin — Real Jellyfin Media Companion

Jellyfin for Nimi Desktop is a **Real Jellyfin Media Companion** that connects directly to your own self-hosted Jellyfin server (`http://` on LAN/loopback or `https://` over the internet) using the official Jellyfin REST API. It does not bundle a .NET Jellyfin server or ship a fake demo catalog; every library view, poster, stream, search result, and watched state comes live from your server.

## First Steps

1. **Connect to Your Jellyfin Server** — Enter your Jellyfin server URL (for example, `http://192.168.1.50:8096` or `https://media.example.com`) and click **Test Connection** to verify server identity and version via `GET /System/Info/Public`.
2. **Sign In With Jellyfin Credentials or API Key** — Authenticate directly against your Jellyfin server with your Jellyfin username and password (`POST /Users/AuthenticateByName`) or connect using a Jellyfin API Key.
3. **Browse, Search & Stream Live Media** — Open your real Jellyfin Libraries (**Movies**, **TV Shows**, **Music**, and more via `GET /Users/{userId}/Views`), resume titles from **Continue Watching**, inspect item metadata and chapters, stream directly through the HTML5 player with HTTP `Range` seeking (`/Videos/{itemId}/stream` and `/Audio/{itemId}/stream`), and sync watch progress (`POST /Sessions/Playing/Progress`) and played states (`POST /Users/{userId}/PlayedItems/{itemId}`) back to your server.
4. **Switch or Disconnect Anytime** — Click **Switch Server** or **Disconnect** in the header to remove the saved connection profile and immediately revoke the proxy origin allowlist.

## On-Demand Cinema Copilot (`Alt+J`)

Press **`Alt+J`** or click **Cinema Copilot** whenever you are connected to a Jellyfin server to open the on-demand Nimi AI assistant powered by the `curator` (`text.generate`) model slot:

- **Tonight's Pick** — Recommends films, episodes, or albums strictly grounded in titles currently present on your connected Jellyfin server.
- **Previously On... Recap** — Generates spoiler-free episode recaps anchored in your real Jellyfin show/season metadata and current watch progress so you can jump back in without spoilers.
- **Watch-Queue Curation** — Builds an evening queue or mini-marathon from your connected library and Continue Watching list.

If Nimi Runtime is not connected or `curator` is not yet configured, triggering Cinema Copilot directs you to Nimi Center while keeping your Jellyfin server connection and playback completely unaffected.

## Cross-App Media Integration

When connected to Nimi Runtime, Jellyfin Companion registers the read-only integration `io.github.nimiplatform.jellyfin.media.v1` backed live by your connected Jellyfin server:

- `media.list_libraries` — Lists media library views from your connected Jellyfin server (`GET /Users/{userId}/Views`).
- `media.list_continue_watching` — Returns active resumable titles with runtime, saved resume position, and completion percentage.
- `media.search_items` — Searches your connected Jellyfin server by query and optional item types (`Movie`, `Series`, `Episode`, `Audio`, `MusicAlbum`, `BoxSet`).

All operations fail closed when no Jellyfin server is connected or when inputs are invalid.

## Data Handling, Network & Storage

- **Direct Server Traffic via Scoped Main-Process Proxy** — All Jellyfin API requests, cover artwork, and media streams pass through an Electron main-process proxy bound strictly to your selected Jellyfin server origin and configured base path. Unconfigured hosts, cloud metadata endpoints, origin-mismatched requests, path-traversal attempts, and cross-origin 307/308 redirects carrying request bodies are blocked (`403`), and credential headers (`Authorization`, `X-Emby-Authorization`, `X-Emby-Token`, `X-MediaBrowser-Token`, `X-Api-Key`, `Cookie`) plus credential query parameters (`api_key`, `token`, `access_token`, etc.) are stripped on any bodyless cross-origin redirect.
- **Encrypted Credential Storage & Session-Only Fail-Closed Mode** — Connection settings and the proxy origin allowlist are written atomically (`0600` permissions on POSIX) under your Nimi Host Electron `userData` directory in `jellyfin-companion/connection.json` and `jellyfin-companion/proxy-allowlist.json`. Access tokens and API keys are encrypted via Electron `safeStorage` and injected solely in the main process (never written in plaintext or exposed back to the renderer). When OS encryption is unavailable, credentials stay strictly in session-only process memory and are never persisted to disk; any legacy plaintext tokens are automatically purged on load or disconnect.
- **Independent Media Session & Zero Telemetry** — Your Jellyfin server session and playback remain completely independent of Nimi Runtime connectivity. Jellyfin Companion collects no analytics or crash telemetry. Only explicit, user-triggered Cinema Copilot prompts send a compact summary of your connected library context to your configured Nimi Runtime `curator` model.

## Limitations

- This app is a desktop client companion and **does not bundle the upstream .NET Jellyfin Server**; you must run or have access to an existing Jellyfin server.
- Direct playback in the HTML5 player depends on codecs supported by Electron/Chromium (`MP4/H.264`, `WebM/VP9/AV1`, `AAC/MP3/FLAC/Opus`). Containers or codecs unsupported by Chromium require server-side transcoding or a browser-compatible stream.

## Help & Upstream Project

- Jellyfin Nimi Companion issues: [Nimi Issues](https://github.com/nimiplatform/nimi/issues)
- Upstream Jellyfin project (GPL-2.0 License): https://github.com/jellyfin/jellyfin
- Official Jellyfin documentation: https://jellyfin.org/docs/
