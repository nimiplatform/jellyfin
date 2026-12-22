import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  encodeJellyfinProxyBaseUrl,
  handleJellyfinProxyRequest,
  INTERNAL_JELLYFIN_COMPANION_ORIGIN,
  type JellyfinConnectionStore,
  type JellyfinServerOriginAllowlist,
} from './jellyfin-proxy.js';

export type JellyfinMediaIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export const JELLYFIN_MEDIA_INTEGRATION_ID = 'io.github.nimiplatform.jellyfin.media.v1';
export const JELLYFIN_MEDIA_INTEGRATION_DISPLAY_NAME = 'Jellyfin · Connected Media Server';
export const MEDIA_LIST_LIBRARIES_OP = 'media.list_libraries';
export const MEDIA_LIST_CONTINUE_WATCHING_OP = 'media.list_continue_watching';
export const MEDIA_SEARCH_ITEMS_OP = 'media.search_items';

const TICKS_PER_SECOND = 10_000_000;

const ALLOWED_INCLUDE_ITEM_TYPES = new Set([
  'Movie',
  'Series',
  'Episode',
  'Audio',
  'MusicAlbum',
  'BoxSet',
]);

export const JELLYFIN_MEDIA_OPERATIONS = [
  {
    name: MEDIA_LIST_LIBRARIES_OP,
    displayName: 'List Jellyfin libraries',
    description:
      'Reads media library views (Movies, Shows, Music, etc.) live from your connected Jellyfin server.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: MEDIA_LIST_CONTINUE_WATCHING_OP,
    displayName: 'List Jellyfin Continue Watching queue',
    description:
      'Reads active resumable movies, episodes, and audio tracks with saved playback positions from your connected Jellyfin server.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: [],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
  {
    name: MEDIA_SEARCH_ITEMS_OP,
    displayName: 'Search connected Jellyfin server',
    description:
      'Searches movies, series, episodes, albums, and tracks live on your connected Jellyfin server.',
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
    inputSchemaJson: JSON.stringify({
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        includeItemTypes: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['Movie', 'Series', 'Episode', 'Audio', 'MusicAlbum', 'BoxSet'],
          },
          maxItems: 6,
        },
        parentId: { type: 'string', minLength: 1, maxLength: 128 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: ['query'],
      additionalProperties: false,
    }),
    outputSchemaJson: JSON.stringify({ type: 'object' }),
  },
] as const;

export type JellyfinMediaOperationName = (typeof JELLYFIN_MEDIA_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(JELLYFIN_MEDIA_OPERATIONS.map((op) => op.name));

interface RawJellyfinItemsResponse {
  readonly Items?: unknown;
  readonly TotalRecordCount?: unknown;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function ticksToSeconds(ticks: unknown): number {
  const numeric = toFiniteNumber(ticks, 0);
  if (numeric <= 0) return 0;
  return Math.floor(numeric / TICKS_PER_SECOND);
}

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('JELLYFIN_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JELLYFIN_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('JELLYFIN_INVALID_INPUT');
    }
  }
}

function parseOptionalLimit(raw: unknown, defaultLimit: number): number {
  if (raw === undefined) {
    return defaultLimit;
  }
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1 || raw > 50) {
    throw new Error('JELLYFIN_INVALID_INPUT');
  }
  return raw;
}

function mapJellyfinItemSummary(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const item = raw as Record<string, unknown>;
  const id = typeof item.Id === 'string' ? item.Id.trim() : '';
  const name = typeof item.Name === 'string' ? item.Name.trim() : '';
  if (!id || !name) {
    return null;
  }
  const userData =
    item.UserData && typeof item.UserData === 'object' && !Array.isArray(item.UserData)
      ? (item.UserData as Record<string, unknown>)
      : {};
  const runtimeSec = ticksToSeconds(item.RunTimeTicks);
  const resumeSec = ticksToSeconds(userData.PlaybackPositionTicks);
  const progressPercent =
    typeof userData.PlayedPercentage === 'number' && Number.isFinite(userData.PlayedPercentage)
      ? Math.max(0, Math.min(100, Math.round(userData.PlayedPercentage)))
      : runtimeSec > 0 && resumeSec > 0
        ? Math.max(0, Math.min(100, Math.round((resumeSec / runtimeSec) * 100)))
        : userData.Played === true
          ? 100
          : 0;
  const genres = Array.isArray(item.Genres)
    ? item.Genres.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
    : [];

  return {
    id,
    name,
    type: typeof item.Type === 'string' ? item.Type : 'Unknown',
    year:
      typeof item.ProductionYear === 'number' && Number.isFinite(item.ProductionYear)
        ? Math.trunc(item.ProductionYear)
        : null,
    seriesName: typeof item.SeriesName === 'string' ? item.SeriesName : null,
    seasonNumber:
      typeof item.ParentIndexNumber === 'number' && Number.isFinite(item.ParentIndexNumber)
        ? Math.trunc(item.ParentIndexNumber)
        : null,
    episodeNumber:
      typeof item.IndexNumber === 'number' && Number.isFinite(item.IndexNumber)
        ? Math.trunc(item.IndexNumber)
        : null,
    runtimeSec,
    resumeSec,
    progressPercent,
    played: Boolean(userData.Played),
    favorite: Boolean(userData.IsFavorite),
    communityRating:
      typeof item.CommunityRating === 'number' && Number.isFinite(item.CommunityRating)
        ? Number(item.CommunityRating.toFixed(1))
        : null,
    genres,
    overview: typeof item.Overview === 'string' ? item.Overview.slice(0, 400) : '',
  };
}

export class JellyfinMediaCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: JellyfinMediaIntegrationClient,
    private readonly connectionStore: JellyfinConnectionStore,
    private readonly allowlist: JellyfinServerOriginAllowlist,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: JELLYFIN_MEDIA_INTEGRATION_ID,
      displayName: JELLYFIN_MEDIA_INTEGRATION_DISPLAY_NAME,
      operations: [...JELLYFIN_MEDIA_OPERATIONS],
      skill:
        'List media libraries, read active Continue Watching resume items, and search titles live on your connected Jellyfin server. Fails closed when no server is connected.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  private async requestConnectedJellyfin(
    apiPathWithQuery: string,
    signal: AbortSignal,
  ): Promise<{
    readonly serverName: string;
    readonly serverVersion: string;
    readonly data: RawJellyfinItemsResponse;
  }> {
    const profile = this.connectionStore.get();
    if (!profile) {
      throw new Error('JELLYFIN_NOT_CONNECTED');
    }

    const proxyBase = encodeJellyfinProxyBaseUrl(
      profile.serverUrl,
      INTERNAL_JELLYFIN_COMPANION_ORIGIN,
    );
    const requestUrl = `${proxyBase}${apiPathWithQuery.startsWith('/') ? apiPathWithQuery : `/${apiPathWithQuery}`}`;
    const req = new Request(requestUrl, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        origin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
      },
      signal,
    });

    const resp = await handleJellyfinProxyRequest(req, {
      allowlist: this.allowlist,
      fetchImpl: this.fetchImpl,
      getActiveAuthHeaders: (origin) => this.connectionStore.getAuthHeadersForOrigin(origin),
      getActiveServerBasePath: (origin) => this.connectionStore.getBasePathnameForOrigin(origin),
      getActiveServerOrigin: () => this.connectionStore.getActiveServerOrigin(),
      rendererOrigin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
      requireActiveAuth: true,
      signal,
      timeoutMs: 15_000,
    });

    if (!resp.ok) {
      throw new Error(`JELLYFIN_UPSTREAM_${resp.status}`);
    }

    const data = (await resp.json()) as RawJellyfinItemsResponse;
    return {
      serverName: profile.serverName,
      serverVersion: profile.serverVersion,
      data,
    };
  }

  async executeOperation(
    operation: JellyfinMediaOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    const profile = this.connectionStore.get();
    if (!profile) {
      throw new Error('JELLYFIN_NOT_CONNECTED');
    }

    const encodedUserId = encodeURIComponent(profile.userId);

    switch (operation) {
      case MEDIA_LIST_LIBRARIES_OP: {
        assertOnlyAllowedKeys(input, []);
        const { serverName, serverVersion, data } = await this.requestConnectedJellyfin(
          `/Users/${encodedUserId}/Views`,
          signal,
        );
        const rawItems = Array.isArray(data.Items) ? data.Items : [];
        const libraries = rawItems
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            id: typeof item.Id === 'string' ? item.Id : '',
            name: typeof item.Name === 'string' ? item.Name : 'Untitled Library',
            collectionType:
              typeof item.CollectionType === 'string' ? item.CollectionType : 'mixed',
            childCount:
              typeof item.ChildCount === 'number' && Number.isFinite(item.ChildCount)
                ? Math.trunc(item.ChildCount)
                : null,
          }))
          .filter((lib) => Boolean(lib.id));

        return {
          serverName,
          serverVersion,
          totalCount: libraries.length,
          libraries,
        };
      }

      case MEDIA_LIST_CONTINUE_WATCHING_OP: {
        assertOnlyAllowedKeys(input, ['limit']);
        const limit = parseOptionalLimit(input.limit, 20);
        const params = new URLSearchParams({
          Filters: 'IsResumable',
          Recursive: 'true',
          SortBy: 'DatePlayed',
          SortOrder: 'Descending',
          IncludeItemTypes: 'Movie,Episode,Video,Audio',
          Fields: 'Overview,Genres,MediaSources',
          Limit: String(limit),
        });
        const { serverName, serverVersion, data } = await this.requestConnectedJellyfin(
          `/Users/${encodedUserId}/Items?${params.toString()}`,
          signal,
        );
        const rawItems = Array.isArray(data.Items) ? data.Items : [];
        const items = rawItems
          .map(mapJellyfinItemSummary)
          .filter((entry): entry is Record<string, unknown> => entry !== null);

        return {
          serverName,
          serverVersion,
          totalCount: toFiniteNumber(data.TotalRecordCount, items.length),
          items,
        };
      }

      case MEDIA_SEARCH_ITEMS_OP: {
        assertOnlyAllowedKeys(input, ['query', 'includeItemTypes', 'parentId', 'limit']);
        if (typeof input.query !== 'string') {
          throw new Error('JELLYFIN_INVALID_INPUT');
        }
        const query = input.query.trim();
        if (!query || query.length > 200) {
          throw new Error('JELLYFIN_INVALID_INPUT');
        }
        const limit = parseOptionalLimit(input.limit, 25);

        let includeItemTypes: string[] = ['Movie', 'Series', 'Episode', 'Audio', 'MusicAlbum', 'BoxSet'];
        if (input.includeItemTypes !== undefined) {
          if (
            !Array.isArray(input.includeItemTypes)
            || input.includeItemTypes.length === 0
            || input.includeItemTypes.length > 6
          ) {
            throw new Error('JELLYFIN_INVALID_INPUT');
          }
          const validatedTypes: string[] = [];
          for (const rawType of input.includeItemTypes) {
            if (typeof rawType !== 'string' || !ALLOWED_INCLUDE_ITEM_TYPES.has(rawType)) {
              throw new Error('JELLYFIN_INVALID_INPUT');
            }
            validatedTypes.push(rawType);
          }
          includeItemTypes = validatedTypes;
        }

        let parentId: string | undefined;
        if (input.parentId !== undefined) {
          if (
            typeof input.parentId !== 'string'
            || !input.parentId.trim()
            || input.parentId.trim().length > 128
          ) {
            throw new Error('JELLYFIN_INVALID_INPUT');
          }
          parentId = input.parentId.trim();
        }

        const params = new URLSearchParams({
          SearchTerm: query,
          Recursive: 'true',
          IncludeItemTypes: includeItemTypes.join(','),
          Fields: 'Overview,Genres,MediaSources',
          Limit: String(limit),
        });
        if (parentId) {
          params.set('ParentId', parentId);
        }

        const { serverName, serverVersion, data } = await this.requestConnectedJellyfin(
          `/Users/${encodedUserId}/Items?${params.toString()}`,
          signal,
        );
        const rawItems = Array.isArray(data.Items) ? data.Items : [];
        const items = rawItems
          .map(mapJellyfinItemSummary)
          .filter((entry): entry is Record<string, unknown> => entry !== null);

        return {
          serverName,
          serverVersion,
          query,
          totalCount: toFiniteNumber(data.TotalRecordCount, items.length),
          items,
        };
      }
    }
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (call.targetRef !== this.target || !call.consumerRef || !OPERATION_NAMES.has(call.operation)) {
      throw new Error('JELLYFIN_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(
      call.operation as JellyfinMediaOperationName,
      call.inputJson,
      signal,
    );
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode =
          error instanceof Error && /^JELLYFIN_[A-Z0-9_]+$/u.test(error.message)
            ? error.message
            : 'JELLYFIN_REQUEST_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}
