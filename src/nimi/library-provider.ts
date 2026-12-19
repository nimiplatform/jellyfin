import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import {
  filterLibraryItems,
  getContinueWatchingItems,
  getProgressPercent,
  loadJellyfinState,
} from '@/core/storage';
import type { JellyfinState, MediaKind } from '@/core/types';

export const JELLYFIN_INTEGRATION_ID =
  'io.github.nimiplatform.jellyfin.library.v1';
export const JELLYFIN_INTEGRATION_DISPLAY_NAME =
  'Jellyfin · Home Cinema Library & Continue Watching';
export const LIBRARY_SEARCH_OP = 'library.search';
export const LIBRARY_LIST_CONTINUE_WATCHING_OP = 'library.list_continue_watching';

export interface LibrarySearchItemOutput {
  readonly id: string;
  readonly title: string;
  readonly kind: MediaKind;
  readonly year: number;
  readonly runtimeSec: number;
  readonly resumeSec: number;
  readonly progressPercent: number;
  readonly watched: boolean;
  readonly favorite: boolean;
  readonly rating: number;
  readonly genres: readonly string[];
  readonly director: string;
  readonly videoCodec: string;
  readonly audioCodec: string;
  readonly collectionTag: string | null;
  readonly noteCount: number;
}

export interface LibrarySearchOutput {
  readonly serverName: string;
  readonly totalCount: number;
  readonly items: readonly LibrarySearchItemOutput[];
}

export interface ContinueWatchingItemOutput {
  readonly id: string;
  readonly title: string;
  readonly kind: MediaKind;
  readonly year: number;
  readonly episodeLabel: string | null;
  readonly runtimeSec: number;
  readonly resumeSec: number;
  readonly remainingSec: number;
  readonly progressPercent: number;
  readonly videoCodec: string;
  readonly audioCodec: string;
  readonly lastPlayedAt: string | null;
}

export interface LibraryContinueWatchingOutput {
  readonly serverName: string;
  readonly totalCount: number;
  readonly items: readonly ContinueWatchingItemOutput[];
}

const LIBRARY_SEARCH_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string' },
    kind: { type: 'string', enum: ['movie', 'series', 'music', 'collection'] },
    genre: { type: 'string' },
    favoritesOnly: { type: 'boolean' },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  },
});

const LIBRARY_SEARCH_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    serverName: { type: 'string' },
    totalCount: { type: 'integer' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          kind: { type: 'string' },
          year: { type: 'integer' },
          runtimeSec: { type: 'integer' },
          resumeSec: { type: 'integer' },
          progressPercent: { type: 'integer' },
          watched: { type: 'boolean' },
          favorite: { type: 'boolean' },
          rating: { type: 'number' },
          genres: { type: 'array', items: { type: 'string' } },
          director: { type: 'string' },
          videoCodec: { type: 'string' },
          audioCodec: { type: 'string' },
          collectionTag: { type: ['string', 'null'] },
          noteCount: { type: 'integer' },
        },
        required: [
          'id',
          'title',
          'kind',
          'year',
          'runtimeSec',
          'resumeSec',
          'progressPercent',
          'watched',
          'favorite',
          'rating',
          'genres',
          'director',
          'videoCodec',
          'audioCodec',
          'collectionTag',
          'noteCount',
        ],
      },
    },
  },
  required: ['serverName', 'totalCount', 'items'],
});

const LIST_CONTINUE_WATCHING_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  },
});

const LIST_CONTINUE_WATCHING_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    serverName: { type: 'string' },
    totalCount: { type: 'integer' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          kind: { type: 'string' },
          year: { type: 'integer' },
          episodeLabel: { type: ['string', 'null'] },
          runtimeSec: { type: 'integer' },
          resumeSec: { type: 'integer' },
          remainingSec: { type: 'integer' },
          progressPercent: { type: 'integer' },
          videoCodec: { type: 'string' },
          audioCodec: { type: 'string' },
          lastPlayedAt: { type: ['string', 'null'] },
        },
        required: [
          'id',
          'title',
          'kind',
          'year',
          'episodeLabel',
          'runtimeSec',
          'resumeSec',
          'remainingSec',
          'progressPercent',
          'videoCodec',
          'audioCodec',
          'lastPlayedAt',
        ],
      },
    },
  },
  required: ['serverName', 'totalCount', 'items'],
});

export const JELLYFIN_INTEGRATION_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: LIBRARY_SEARCH_OP,
      displayName: 'Search Jellyfin home cinema library',
      description:
        'Searches local Jellyfin movies, TV shows, concerts, and collections by query, kind, genre, or favorites status.',
      inputSchemaJson: LIBRARY_SEARCH_INPUT_SCHEMA,
      outputSchemaJson: LIBRARY_SEARCH_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: LIBRARY_LIST_CONTINUE_WATCHING_OP,
      displayName: 'List Jellyfin Continue Watching queue',
      description:
        'Returns active partially watched titles sorted by recency, including exact resume timestamps and remaining duration.',
      inputSchemaJson: LIST_CONTINUE_WATCHING_INPUT_SCHEMA,
      outputSchemaJson: LIST_CONTINUE_WATCHING_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export interface JellyfinStateReader {
  readonly readState: () => JellyfinState;
}

const VALID_KINDS = new Set<MediaKind>(['movie', 'series', 'music', 'collection']);

export function selectLibrarySearchOutput(
  state: JellyfinState,
  params: {
    readonly query?: string;
    readonly kind?: MediaKind;
    readonly genre?: string;
    readonly favoritesOnly?: boolean;
    readonly limit?: number;
  } = {},
): LibrarySearchOutput {
  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.max(1, Math.min(50, Math.floor(params.limit)))
      : 20;

  const filtered = filterLibraryItems(state.items, {
    query: params.query,
    kind: params.kind,
    genre: params.genre,
    favoritesOnly: params.favoritesOnly,
  });

  return {
    serverName: state.serverName,
    totalCount: filtered.length,
    items: filtered.slice(0, limit).map((item) => ({
      id: item.id,
      title: item.title,
      kind: item.kind,
      year: item.year,
      runtimeSec: item.runtimeSec,
      resumeSec: item.resumeSec,
      progressPercent: getProgressPercent(item),
      watched: item.watched,
      favorite: item.favorite,
      rating: item.rating,
      genres: [...item.genres],
      director: item.director,
      videoCodec: item.videoCodec,
      audioCodec: item.audioCodec,
      collectionTag: item.collectionTag ?? null,
      noteCount: item.notes.length,
    })),
  };
}

export function selectContinueWatchingOutput(
  state: JellyfinState,
  params: { readonly limit?: number } = {},
): LibraryContinueWatchingOutput {
  const limit =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.max(1, Math.min(50, Math.floor(params.limit)))
      : 20;

  const queue = getContinueWatchingItems(state.items);

  return {
    serverName: state.serverName,
    totalCount: queue.length,
    items: queue.slice(0, limit).map((item) => ({
      id: item.id,
      title: item.title,
      kind: item.kind,
      year: item.year,
      episodeLabel: item.episodeLabel ?? null,
      runtimeSec: item.runtimeSec,
      resumeSec: item.resumeSec,
      remainingSec: Math.max(0, item.runtimeSec - item.resumeSec),
      progressPercent: getProgressPercent(item),
      videoCodec: item.videoCodec,
      audioCodec: item.audioCodec,
      lastPlayedAt: item.lastPlayedAt ?? null,
    })),
  };
}

export function dispatchJellyfinIntegrationOperation(
  reader: JellyfinStateReader,
  operation: string,
  inputJson: string,
): LibrarySearchOutput | LibraryContinueWatchingOutput {
  let parsedInput: Record<string, unknown> = {};
  if (inputJson && inputJson.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('JELLYFIN_INVALID_INPUT');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('JELLYFIN_INVALID_INPUT');
    }
    parsedInput = parsed as Record<string, unknown>;
  }

  if (operation === LIBRARY_SEARCH_OP) {
    const rawKind = parsedInput.kind;
    const kind =
      typeof rawKind === 'string' && VALID_KINDS.has(rawKind as MediaKind)
        ? (rawKind as MediaKind)
        : undefined;
    return selectLibrarySearchOutput(reader.readState(), {
      query: typeof parsedInput.query === 'string' ? parsedInput.query : undefined,
      kind,
      genre: typeof parsedInput.genre === 'string' ? parsedInput.genre : undefined,
      favoritesOnly:
        typeof parsedInput.favoritesOnly === 'boolean'
          ? parsedInput.favoritesOnly
          : undefined,
      limit: typeof parsedInput.limit === 'number' ? parsedInput.limit : undefined,
    });
  }

  if (operation === LIBRARY_LIST_CONTINUE_WATCHING_OP) {
    return selectContinueWatchingOutput(reader.readState(), {
      limit: typeof parsedInput.limit === 'number' ? parsedInput.limit : undefined,
    });
  }

  throw new Error('JELLYFIN_UNSUPPORTED_OPERATION');
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveJellyfinIntegrationProvider(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime helper for integration readiness; intentionally omits `action`.
 */
export async function requireJellyfinIntegrationRuntime(
  options: {
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  return requireNimiRuntime({
    feature: 'Jellyfin Library Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

export async function serveJellyfinLibraryIntegrationScope(
  provider: NimiAppIntegrationProvider,
  reader: JellyfinStateReader,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: JELLYFIN_INTEGRATION_ID,
    displayName: JELLYFIN_INTEGRATION_DISPLAY_NAME,
    skill:
      'Search the local Jellyfin Home Cinema library and list active Continue Watching items with resume timestamps.',
    operations: [...JELLYFIN_INTEGRATION_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('JELLYFIN_TARGET_MISMATCH');
          }
          const payload = dispatchJellyfinIntegrationOperation(
            reader,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^JELLYFIN_[A-Z_]+$/u.test(cause.message)
              ? cause.message
              : 'JELLYFIN_OPERATION_FAILED';
        }

        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively binds to `<nimi-shell>` and registers `io.github.nimiplatform.jellyfin.library.v1`
 * whenever a connected Runtime scope provides `scope.client.integration`.
 */
export function attachJellyfinLibraryIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly reader?: JellyfinStateReader;
  } = {},
): () => void {
  const reader: JellyfinStateReader = options.reader ?? {
    readState: () => loadJellyfinState(),
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveJellyfinIntegrationProvider(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveJellyfinLibraryIntegrationScope(
      provider,
      reader,
      controller.signal,
    )
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
