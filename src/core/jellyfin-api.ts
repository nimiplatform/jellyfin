import type {
  ConnectedJellyfinSession,
  JellyfinAuthResponse,
  JellyfinBaseItem,
  JellyfinItemsResponse,
  JellyfinLibraryView,
  JellyfinNimiHostBridge,
  JellyfinPublicSystemInfo,
  JellyfinUserDto,
  JellyfinViewsResponse,
} from './jellyfin-types';

export const JELLYFIN_CLIENT_NAME = 'Nimi Jellyfin Companion';
export const JELLYFIN_DEVICE_NAME = 'Nimi Desktop';
export const JELLYFIN_CLIENT_VERSION = '1.0.0';
export const TICKS_PER_SECOND = 10_000_000;

function sanitizeHeaderValue(value: string): string {
  return value.replace(/["\\\r\n]/gu, '').trim();
}

export function buildJellyfinAuthHeader(deviceId: string, token?: string): string {
  const safeDeviceId = sanitizeHeaderValue(deviceId) || 'nimi-desktop-companion';
  const fields = [
    `Client="${JELLYFIN_CLIENT_NAME}"`,
    `Device="${JELLYFIN_DEVICE_NAME}"`,
    `DeviceId="${safeDeviceId}"`,
    `Version="${JELLYFIN_CLIENT_VERSION}"`,
  ];
  const safeToken = token ? sanitizeHeaderValue(token) : '';
  if (safeToken) {
    fields.push(`Token="${safeToken}"`);
  }
  return `MediaBrowser ${fields.join(', ')}`;
}

export function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `nimi-jf-${crypto.randomUUID()}`;
  }
  return `nimi-jf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getJellyfinHostBridge(): JellyfinNimiHostBridge | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as { jellyfinNimiHost?: JellyfinNimiHostBridge };
  return win.jellyfinNimiHost ?? null;
}

export function ticksToSeconds(ticks: number | undefined | null): number {
  if (typeof ticks !== 'number' || !Number.isFinite(ticks) || ticks <= 0) {
    return 0;
  }
  return Math.floor(ticks / TICKS_PER_SECOND);
}

export function secondsToTicks(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return Math.floor(seconds * TICKS_PER_SECOND);
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function formatClockTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatEpisodeCode(item: Pick<JellyfinBaseItem, 'ParentIndexNumber' | 'IndexNumber'>): string | null {
  if (typeof item.ParentIndexNumber === 'number' && typeof item.IndexNumber === 'number') {
    return `S${String(item.ParentIndexNumber).padStart(2, '0')}E${String(item.IndexNumber).padStart(2, '0')}`;
  }
  if (typeof item.IndexNumber === 'number') {
    return `E${String(item.IndexNumber).padStart(2, '0')}`;
  }
  return null;
}

export function getItemProgressPercent(item: JellyfinBaseItem): number {
  const pct = item.UserData?.PlayedPercentage;
  if (typeof pct === 'number' && Number.isFinite(pct)) {
    return Math.max(0, Math.min(100, Math.round(pct)));
  }
  const runtimeSec = ticksToSeconds(item.RunTimeTicks);
  const resumeSec = ticksToSeconds(item.UserData?.PlaybackPositionTicks);
  if (runtimeSec > 0 && resumeSec > 0) {
    return Math.max(0, Math.min(100, Math.round((resumeSec / runtimeSec) * 100)));
  }
  return item.UserData?.Played ? 100 : 0;
}

export function isPlayableAudioItem(item: Pick<JellyfinBaseItem, 'Type'>): boolean {
  return item.Type === 'Audio' || item.Type === 'AudioBook';
}

export function isPlayableVideoItem(item: Pick<JellyfinBaseItem, 'Type'>): boolean {
  return (
    item.Type === 'Movie'
    || item.Type === 'Episode'
    || item.Type === 'Video'
    || item.Type === 'MusicVideo'
    || item.Type === 'Trailer'
  );
}

export function isPlayableItem(item: Pick<JellyfinBaseItem, 'Type'>): boolean {
  return isPlayableVideoItem(item) || isPlayableAudioItem(item);
}

export function isContainerItem(item: Pick<JellyfinBaseItem, 'Type'>): boolean {
  return (
    item.Type === 'Series'
    || item.Type === 'Season'
    || item.Type === 'MusicAlbum'
    || item.Type === 'MusicArtist'
    || item.Type === 'BoxSet'
    || item.Type === 'Folder'
    || item.Type === 'Playlist'
  );
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as { error?: unknown; Message?: unknown; title?: unknown };
      if (typeof payload.error === 'string' && payload.error.trim()) {
        return payload.error.trim();
      }
      if (typeof payload.Message === 'string' && payload.Message.trim()) {
        return payload.Message.trim();
      }
      if (typeof payload.title === 'string' && payload.title.trim()) {
        return payload.title.trim();
      }
    } else {
      const text = (await response.text()).trim();
      if (text && text.length <= 240) {
        return text;
      }
    }
  } catch {
    // Fall back to status text.
  }
  return `${fallback} (HTTP ${response.status})`;
}

function joinBase(baseUrl: string, apiPath: string): string {
  const cleanBase = baseUrl.replace(/\/+$/u, '');
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  return `${cleanBase}${cleanPath}`;
}

export async function fetchPublicSystemInfo(
  proxyBaseUrl: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<JellyfinPublicSystemInfo> {
  const resp = await fetchImpl(joinBase(proxyBaseUrl, '/System/Info/Public'), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    signal,
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to reach Jellyfin server'));
  }
  const data = (await resp.json()) as Partial<JellyfinPublicSystemInfo>;
  if (!data || typeof data.ServerName !== 'string' || typeof data.Version !== 'string') {
    throw new Error('The target server did not return a valid Jellyfin /System/Info/Public payload.');
  }
  return {
    Id: typeof data.Id === 'string' ? data.Id : '',
    ServerName: data.ServerName,
    Version: data.Version,
    ProductName: typeof data.ProductName === 'string' ? data.ProductName : undefined,
    LocalAddress: typeof data.LocalAddress === 'string' ? data.LocalAddress : undefined,
    StartupWizardCompleted:
      typeof data.StartupWizardCompleted === 'boolean' ? data.StartupWizardCompleted : undefined,
  };
}

export async function authenticateByName(
  proxyBaseUrl: string,
  params: {
    readonly username: string;
    readonly password: string;
    readonly deviceId: string;
  },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<JellyfinAuthResponse> {
  const resp = await fetchImpl(joinBase(proxyBaseUrl, '/Users/AuthenticateByName'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: buildJellyfinAuthHeader(params.deviceId),
    },
    body: JSON.stringify({
      Username: params.username,
      Pw: params.password,
    }),
    signal,
  });

  if (resp.status === 401 || resp.status === 403) {
    throw new Error('Invalid Jellyfin username or password.');
  }
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Jellyfin authentication failed'));
  }

  const data = (await resp.json()) as Partial<JellyfinAuthResponse>;
  if (!data?.AccessToken || !data?.User?.Id) {
    throw new Error('Jellyfin server returned an incomplete authentication response.');
  }
  return {
    AccessToken: data.AccessToken,
    ServerId: typeof data.ServerId === 'string' ? data.ServerId : '',
    User: {
      Id: data.User.Id,
      Name: typeof data.User.Name === 'string' ? data.User.Name : params.username,
      ServerId: data.User.ServerId,
    },
  };
}

export async function verifyApiKeyAndResolveUser(
  proxyBaseUrl: string,
  params: {
    readonly apiKey: string;
    readonly deviceId: string;
    readonly preferredUsername?: string;
  },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<JellyfinUserDto> {
  const headers = {
    Accept: 'application/json',
    Authorization: buildJellyfinAuthHeader(params.deviceId, params.apiKey),
    'X-Emby-Token': params.apiKey,
  };
  const resp = await fetchImpl(joinBase(proxyBaseUrl, '/Users'), {
    method: 'GET',
    headers,
    signal,
  });
  if (resp.status === 401 || resp.status === 403) {
    throw new Error('Jellyfin API key was rejected by the server.');
  }
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to verify Jellyfin API key'));
  }
  const users = (await resp.json()) as unknown;
  if (!Array.isArray(users) || users.length === 0) {
    throw new Error('Jellyfin server returned no user profiles for this API key.');
  }
  const typedUsers = users.filter(
    (u): u is JellyfinUserDto =>
      Boolean(u) && typeof u === 'object' && typeof (u as JellyfinUserDto).Id === 'string',
  );
  if (typedUsers.length === 0) {
    throw new Error('Jellyfin server returned no valid user accounts.');
  }
  const preferred = params.preferredUsername?.trim().toLowerCase();
  if (preferred) {
    const matched = typedUsers.find((u) => u.Name?.toLowerCase() === preferred);
    if (matched) {
      return matched;
    }
    throw new Error(`No Jellyfin user named "${params.preferredUsername?.trim()}" was found on this server.`);
  }
  return typedUsers[0]!;
}

export async function fetchUserViews(
  session: ConnectedJellyfinSession,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly JellyfinLibraryView[]> {
  const resp = await fetchImpl(
    joinBase(session.proxyBaseUrl, `/Users/${encodeURIComponent(session.userId)}/Views`),
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Failed to load Jellyfin libraries'));
  }
  const data = (await resp.json()) as Partial<JellyfinViewsResponse>;
  return Array.isArray(data.Items) ? data.Items : [];
}

export async function fetchContinueWatching(
  session: ConnectedJellyfinSession,
  options: { readonly limit?: number } = {},
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly JellyfinBaseItem[]> {
  const params = new URLSearchParams({
    Filters: 'IsResumable',
    Recursive: 'true',
    SortBy: 'DatePlayed',
    SortOrder: 'Descending',
    IncludeItemTypes: 'Movie,Episode,Video,Audio',
    Fields: 'Overview,Genres,MediaSources,PrimaryImageAspectRatio',
    Limit: String(options.limit ?? 20),
  });
  const resp = await fetchImpl(
    joinBase(
      session.proxyBaseUrl,
      `/Users/${encodeURIComponent(session.userId)}/Items?${params.toString()}`,
    ),
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Failed to load Continue Watching items'));
  }
  const data = (await resp.json()) as Partial<JellyfinItemsResponse>;
  return Array.isArray(data.Items) ? data.Items : [];
}

export async function fetchLibraryItems(
  session: ConnectedJellyfinSession,
  options: {
    readonly parentId?: string;
    readonly searchTerm?: string;
    readonly includeItemTypes?: readonly string[];
    readonly recursive?: boolean;
    readonly sortBy?: string;
    readonly sortOrder?: 'Ascending' | 'Descending';
    readonly limit?: number;
    readonly startIndex?: number;
  } = {},
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<JellyfinItemsResponse> {
  const params = new URLSearchParams({
    Fields: 'Overview,Genres,MediaSources,Chapters,PrimaryImageAspectRatio,DateCreated',
    ImageTypeLimit: '1',
    EnableImageTypes: 'Primary,Backdrop',
    Limit: String(options.limit ?? 60),
    StartIndex: String(options.startIndex ?? 0),
  });
  if (options.parentId) {
    params.set('ParentId', options.parentId);
  }
  if (options.searchTerm?.trim()) {
    params.set('SearchTerm', options.searchTerm.trim());
    params.set('Recursive', 'true');
  } else if (options.recursive !== undefined) {
    params.set('Recursive', options.recursive ? 'true' : 'false');
  }
  if (options.includeItemTypes && options.includeItemTypes.length > 0) {
    params.set('IncludeItemTypes', options.includeItemTypes.join(','));
  }
  if (options.sortBy) {
    params.set('SortBy', options.sortBy);
  }
  if (options.sortOrder) {
    params.set('SortOrder', options.sortOrder);
  }

  const resp = await fetchImpl(
    joinBase(
      session.proxyBaseUrl,
      `/Users/${encodeURIComponent(session.userId)}/Items?${params.toString()}`,
    ),
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Failed to load Jellyfin items'));
  }
  const data = (await resp.json()) as Partial<JellyfinItemsResponse>;
  const items = Array.isArray(data.Items) ? data.Items : [];
  return {
    Items: items,
    TotalRecordCount: typeof data.TotalRecordCount === 'number' ? data.TotalRecordCount : items.length,
    StartIndex: typeof data.StartIndex === 'number' ? data.StartIndex : 0,
  };
}

export async function fetchItemDetail(
  session: ConnectedJellyfinSession,
  itemId: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<JellyfinBaseItem> {
  const resp = await fetchImpl(
    joinBase(
      session.proxyBaseUrl,
      `/Users/${encodeURIComponent(session.userId)}/Items/${encodeURIComponent(itemId)}`,
    ),
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Failed to load Jellyfin item details'));
  }
  return (await resp.json()) as JellyfinBaseItem;
}

export function getPrimaryImageUrl(
  session: ConnectedJellyfinSession,
  itemId: string,
  options: { readonly tag?: string; readonly fillWidth?: number } = {},
): string {
  const params = new URLSearchParams({
    fillWidth: String(options.fillWidth ?? 420),
    quality: '90',
  });
  if (options.tag) {
    params.set('tag', options.tag);
  }
  return joinBase(
    session.proxyBaseUrl,
    `/Items/${encodeURIComponent(itemId)}/Images/Primary?${params.toString()}`,
  );
}

export function getBackdropImageUrl(
  session: ConnectedJellyfinSession,
  itemId: string,
  options: { readonly tag?: string; readonly maxWidth?: number } = {},
): string {
  const params = new URLSearchParams({
    maxWidth: String(options.maxWidth ?? 1280),
    quality: '85',
  });
  if (options.tag) {
    params.set('tag', options.tag);
  }
  return joinBase(
    session.proxyBaseUrl,
    `/Items/${encodeURIComponent(itemId)}/Images/Backdrop/0?${params.toString()}`,
  );
}

export function getMediaStreamUrl(
  session: ConnectedJellyfinSession,
  item: Pick<JellyfinBaseItem, 'Id' | 'Type' | 'MediaSources'>,
): string {
  const params = new URLSearchParams({ static: 'true' });
  const mediaSourceId = item.MediaSources?.[0]?.Id;
  if (mediaSourceId) {
    params.set('mediaSourceId', mediaSourceId);
  }
  const routePrefix = isPlayableAudioItem(item) ? '/Audio' : '/Videos';
  return joinBase(
    session.proxyBaseUrl,
    `${routePrefix}/${encodeURIComponent(item.Id)}/stream?${params.toString()}`,
  );
}

export async function reportPlaybackProgress(
  session: ConnectedJellyfinSession,
  payload: {
    readonly itemId: string;
    readonly mediaSourceId?: string;
    readonly positionSeconds: number;
    readonly isPaused: boolean;
    readonly isMuted?: boolean;
    readonly eventName?: 'timeupdate' | 'pause' | 'unpause' | 'seek' | 'stop';
  },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetchImpl(joinBase(session.proxyBaseUrl, '/Sessions/Playing/Progress'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ItemId: payload.itemId,
      ...(payload.mediaSourceId ? { MediaSourceId: payload.mediaSourceId } : {}),
      PositionTicks: secondsToTicks(payload.positionSeconds),
      IsPaused: payload.isPaused,
      IsMuted: Boolean(payload.isMuted),
      PlayMethod: 'DirectStream',
      EventName: payload.eventName ?? 'timeupdate',
    }),
    signal,
  });
  if (!resp.ok && resp.status !== 204) {
    throw new Error(await readErrorMessage(resp, 'Failed to sync playback progress to Jellyfin'));
  }
}

export async function setItemPlayedState(
  session: ConnectedJellyfinSession,
  itemId: string,
  played: boolean,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<void> {
  const resp = await fetchImpl(
    joinBase(
      session.proxyBaseUrl,
      `/Users/${encodeURIComponent(session.userId)}/PlayedItems/${encodeURIComponent(itemId)}`,
    ),
    {
      method: played ? 'POST' : 'DELETE',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  if (!resp.ok && resp.status !== 204) {
    throw new Error(
      await readErrorMessage(
        resp,
        played ? 'Failed to mark item as played on Jellyfin' : 'Failed to mark item as unplayed',
      ),
    );
  }
}
