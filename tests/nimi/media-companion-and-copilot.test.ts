import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NimiRequireRuntimeResult, NimiShellElement } from '@nimiplatform/app-shell';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  buildCinemaCopilotMessages,
  CURATOR_SLOT_ID,
  runCinemaCopilotStream,
  type CinemaCopilotContext,
} from '../../src/nimi/cinema-copilot';
import {
  attachPassiveNimiLifecycle,
  registerActiveNimiOperation,
} from '../../src/nimi/runtime';
import {
  JELLYFIN_MEDIA_INTEGRATION_ID,
  JellyfinMediaCompanion,
  MEDIA_LIST_CONTINUE_WATCHING_OP,
  MEDIA_LIST_LIBRARIES_OP,
  MEDIA_SEARCH_ITEMS_OP,
  type JellyfinMediaIntegrationClient,
} from '../../src-electron/jellyfin-media-companion';
import {
  JellyfinConnectionStore,
  JellyfinServerOriginAllowlist,
} from '../../src-electron/jellyfin-proxy';
import { startTestJellyfinServer } from './jellyfin-test-server';

describe('Jellyfin cross-app media integration & Cinema Copilot', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('serves live media.list_libraries, media.list_continue_watching, and media.search_items and fails closed when disconnected or given invalid inputs', async () => {
    const jfServer = await startTestJellyfinServer();
    cleanups.push(() => jfServer.close());

    const allowlist = new JellyfinServerOriginAllowlist(null);
    const store = new JellyfinConnectionStore(null, allowlist);

    const completedCalls: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
    const registeredSpecs: Array<{ integrationId: string; operations: readonly { name: string }[] }> =
      [];
    const unregisteredRefs: string[] = [];

    let pollCount = 0;
    const queuedCalls: NimiIntegrationProviderCall[] = [
      {
        callId: 'call-1',
        targetRef: 'target-jf-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: MEDIA_LIST_LIBRARIES_OP,
        inputJson: '{}',
        inputAssets: [],
      },
      {
        callId: 'call-2',
        targetRef: 'target-jf-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: MEDIA_LIST_CONTINUE_WATCHING_OP,
        inputJson: JSON.stringify({ limit: 5 }),
        inputAssets: [],
      },
      {
        callId: 'call-3',
        targetRef: 'target-jf-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: MEDIA_SEARCH_ITEMS_OP,
        inputJson: JSON.stringify({ query: 'Arrival', includeItemTypes: ['Movie'], limit: 10 }),
        inputAssets: [],
      },
      {
        callId: 'call-bad-input',
        targetRef: 'target-jf-1',
        consumerRef: 'consumer-home',
        consumerDisplayName: 'Nimi Home',
        operation: MEDIA_SEARCH_ITEMS_OP,
        inputJson: JSON.stringify({ query: '' }),
        inputAssets: [],
      },
    ];

    let companionRef: JellyfinMediaCompanion | null = null;
    const mockIntegration: JellyfinMediaIntegrationClient = {
      registerProvider: vi.fn(async (spec) => {
        registeredSpecs.push({
          integrationId: spec.integrationId,
          operations: spec.operations,
        });
        return {
          targetRef: 'target-jf-1',
          integrationId: spec.integrationId,
          displayName: spec.displayName ?? 'Jellyfin',
          kind: 'app' as const,
          accountLabel: '',
          available: true,
          skill: spec.skill ?? '',
          operations: [...spec.operations],
          permittedOperations: [],
        };
      }),
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return { calls: queuedCalls, canceledCallIds: [] };
        }
        // Give async handlers time to finish, then stop companion loop.
        await new Promise((resolve) => setTimeout(resolve, 60));
        companionRef?.stop();
        return { calls: [], canceledCallIds: [] };
      }),
      completeProvider: vi.fn(async (payload) => {
        completedCalls.push({
          callId: payload.callId,
          resultJson: payload.resultJson ?? '',
          errorCode: payload.errorCode ?? '',
        });
        return { accepted: true };
      }),
      unregisterProvider: vi.fn(async ({ targetRef }) => {
        unregisteredRefs.push(targetRef);
        return { removed: true };
      }),
    };

    const companion = new JellyfinMediaCompanion(mockIntegration, store, allowlist);
    companionRef = companion;

    // 1. Fail closed when NO Jellyfin server is connected (0 upstream HTTP calls!)
    await expect(
      companion.executeOperation(MEDIA_LIST_LIBRARIES_OP, '{}', new AbortController().signal),
    ).rejects.toThrow('JELLYFIN_NOT_CONNECTED');
    await expect(
      companion.executeOperation(MEDIA_LIST_CONTINUE_WATCHING_OP, '{}', new AbortController().signal),
    ).rejects.toThrow('JELLYFIN_NOT_CONNECTED');
    await expect(
      companion.executeOperation(
        MEDIA_SEARCH_ITEMS_OP,
        JSON.stringify({ query: 'Arrival' }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('JELLYFIN_NOT_CONNECTED');
    expect(jfServer.requestCount()).toBe(0);

    // 2. Connect to real test Jellyfin server and verify invalid inputs still fail closed
    await store.save({
      serverUrl: jfServer.origin,
      serverOrigin: jfServer.origin,
      serverName: 'Home NAS Cinema',
      serverId: 'srv-home-nas-01',
      serverVersion: '10.10.6',
      authMode: 'credentials',
      userId: jfServer.userId,
      username: jfServer.username,
      accessToken: jfServer.validToken,
      deviceId: 'test-companion-dev',
      connectedAt: '2026-12-19T12:00:00Z',
    });

    await expect(
      companion.executeOperation(MEDIA_LIST_LIBRARIES_OP, '{bad-json', new AbortController().signal),
    ).rejects.toThrow('JELLYFIN_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        MEDIA_LIST_LIBRARIES_OP,
        JSON.stringify({ unexpectedKey: true }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('JELLYFIN_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        MEDIA_LIST_CONTINUE_WATCHING_OP,
        JSON.stringify({ limit: 500 }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('JELLYFIN_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        MEDIA_SEARCH_ITEMS_OP,
        JSON.stringify({ query: 'Arrival', includeItemTypes: ['InvalidType'] }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('JELLYFIN_INVALID_INPUT');

    // 3. Run full serve() provider loop over real Jellyfin wire protocol
    await companion.serve();

    expect(registeredSpecs).toHaveLength(1);
    expect(registeredSpecs[0]?.integrationId).toBe(JELLYFIN_MEDIA_INTEGRATION_ID);
    expect(registeredSpecs[0]?.operations.map((op) => op.name)).toEqual([
      MEDIA_LIST_LIBRARIES_OP,
      MEDIA_LIST_CONTINUE_WATCHING_OP,
      MEDIA_SEARCH_ITEMS_OP,
    ]);
    expect(unregisteredRefs).toEqual(['target-jf-1']);

    const byId = new Map(completedCalls.map((c) => [c.callId, c]));

    const libsCall = byId.get('call-1');
    expect(libsCall?.errorCode).toBe('');
    const libsPayload = JSON.parse(libsCall!.resultJson) as {
      serverName: string;
      libraries: Array<{ id: string; name: string }>;
    };
    expect(libsPayload.serverName).toBe('Home NAS Cinema');
    expect(libsPayload.libraries.map((l) => l.name)).toEqual(['Movies', 'TV Shows', 'Music']);

    const cwCall = byId.get('call-2');
    expect(cwCall?.errorCode).toBe('');
    const cwPayload = JSON.parse(cwCall!.resultJson) as {
      items: Array<{ id: string; resumeSec: number; progressPercent: number }>;
    };
    expect(cwPayload.items.map((i) => i.id)).toEqual(['movie-arrival', 'ep-expanse-s01e02']);
    expect(cwPayload.items[0]?.resumeSec).toBe(2400);

    const searchCall = byId.get('call-3');
    expect(searchCall?.errorCode).toBe('');
    const searchPayload = JSON.parse(searchCall!.resultJson) as {
      query: string;
      items: Array<{ id: string; name: string }>;
    };
    expect(searchPayload.query).toBe('Arrival');
    expect(searchPayload.items.map((i) => i.name)).toEqual(['Arrival']);

    const badCall = byId.get('call-bad-input');
    expect(badCall?.errorCode).toBe('JELLYFIN_INVALID_INPUT');
    expect(badCall?.resultJson).toBe('');
  });

  it('builds grounded Cinema Copilot prompts and streams responses via the curator slot', async () => {
    const context: CinemaCopilotContext = {
      serverName: 'Home NAS Cinema',
      serverVersion: '10.10.6',
      libraries: [
        { Id: 'lib-movies', Name: 'Movies', CollectionType: 'movies' },
        { Id: 'lib-shows', Name: 'TV Shows', CollectionType: 'tvshows' },
      ],
      continueWatching: [
        {
          Id: 'ep-expanse-s01e02',
          Name: 'The Big Empty',
          Type: 'Episode',
          SeriesName: 'The Expanse',
          ParentIndexNumber: 1,
          IndexNumber: 2,
          ProductionYear: 2015,
          Genres: ['Sci-Fi', 'Thriller'],
          RunTimeTicks: 26_400_000_000,
          Overview: 'Holden and the Knight crew fight to survive in a damaged shuttle.',
          UserData: {
            PlaybackPositionTicks: 12_000_000_000,
            Played: false,
            PlayedPercentage: 45.5,
          },
        },
      ],
      libraryItems: [
        {
          Id: 'movie-arrival',
          Name: 'Arrival',
          Type: 'Movie',
          ProductionYear: 2016,
          Genres: ['Sci-Fi', 'Drama'],
          CommunityRating: 8.1,
          RunTimeTicks: 69_600_000_000,
          Overview: 'A linguist communicates with alien visitors.',
          UserData: { PlaybackPositionTicks: 0, Played: false },
        },
      ],
      focusedItem: {
        Id: 'ep-expanse-s01e02',
        Name: 'The Big Empty',
        Type: 'Episode',
        SeriesName: 'The Expanse',
        ParentIndexNumber: 1,
        IndexNumber: 2,
        RunTimeTicks: 26_400_000_000,
        Overview: 'Holden and the Knight crew fight to survive in a damaged shuttle.',
        UserData: { PlaybackPositionTicks: 12_000_000_000, Played: false },
      },
      relatedEpisodes: [
        {
          Id: 'ep-expanse-s01e01',
          Name: 'Dulcinea',
          Type: 'Episode',
          SeriesName: 'The Expanse',
          ParentIndexNumber: 1,
          IndexNumber: 1,
          Overview: 'Detective Miller searches for Julie Mao on Ceres.',
          UserData: { PlaybackPositionTicks: 0, Played: true },
        },
      ],
    };

    // 1. Grounded prompt verification for episode-recap & tonights-pick
    const recapMessages = buildCinemaCopilotMessages({
      mode: 'episode-recap',
      prompt: 'Recap before I continue S01E02',
      context,
    });
    expect(recapMessages[0]?.role).toBe('system');
    expect(recapMessages[0]?.text).toContain('Home NAS Cinema');
    expect(recapMessages[0]?.text).toContain('SPOILER-FREE');
    expect(recapMessages[0]?.text).toContain('The Expanse S01E02');
    expect(recapMessages[0]?.text).toContain('20:00');
    expect(recapMessages[0]?.text).toContain('Dulcinea');

    const pickMessages = buildCinemaCopilotMessages({
      mode: 'tonights-pick',
      prompt: 'Thoughtful sci-fi under 2 hours',
      context,
    });
    expect(pickMessages[0]?.text).toContain('Arrival');
    expect(pickMessages[0]?.text).toContain('NEVER invent titles');

    // 2. Streaming execution via curator slot
    const capturedTurnInputs: unknown[] = [];
    const deltas: string[] = [];
    const scopeController = new AbortController();

    const streamTurn = vi.fn(async (input: unknown) => {
      capturedTurnInputs.push(input);
      async function* events() {
        yield { type: 'delta' as const, text: 'Tonight pick: ' };
        yield { type: 'delta' as const, text: '**Arrival (2016)** from Home NAS Cinema.' };
        yield { type: 'completed' as const, finishReason: 'stop' as const };
      }
      const iterator = events();
      return {
        cancel: vi.fn(async () => undefined),
        [Symbol.asyncIterator]: () => iterator,
      };
    });

    const outcome = await runCinemaCopilotStream({
      mode: 'tonights-pick',
      prompt: 'Thoughtful sci-fi under 2 hours',
      context,
      onDelta: (delta) => deltas.push(delta),
      requireRuntimeFn: async (opts) => {
        expect(opts?.slotId).toBe(CURATOR_SLOT_ID);
        expect(opts?.action).toBe('ai');
        return {
          ok: true,
          scope: {
            signal: scopeController.signal,
            client: {
              ai: {
                text: { streamTurn },
              },
            },
          },
        } as unknown as NimiRequireRuntimeResult;
      },
    });

    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.text).toBe('Tonight pick: **Arrival (2016)** from Home NAS Cinema.');
    }
    expect(deltas).toEqual(['Tonight pick: ', '**Arrival (2016)** from Home NAS Cinema.']);
    expect((capturedTurnInputs[0] as { selection: { slotId: string } }).selection.slotId).toBe(
      'curator',
    );

    // 3. Connection-required passthrough when Nimi Runtime is not connected
    const blockedOutcome = await runCinemaCopilotStream({
      mode: 'watch-queue',
      prompt: 'Queue tonight',
      context,
      requireRuntimeFn: async () =>
        ({
          ok: false,
          reason: 'connection-required',
        }) as unknown as NimiRequireRuntimeResult,
    });
    expect(blockedOutcome.status).toBe('connection-required');

    // 4. Cancellation aborts active stream cleanly
    const callerAbort = new AbortController();
    const cancelSpy = vi.fn(async () => undefined);
    const cancelledOutcome = await runCinemaCopilotStream({
      mode: 'watch-queue',
      prompt: 'Weekend marathon',
      context,
      signal: callerAbort.signal,
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: scopeController.signal,
            client: {
              ai: {
                text: {
                  streamTurn: vi.fn(async () => {
                    async function* events() {
                      yield { type: 'delta' as const, text: 'Starting queue...' };
                      callerAbort.abort();
                      yield { type: 'delta' as const, text: 'should not be appended' };
                    }
                    const iterator = events();
                    return {
                      cancel: cancelSpy,
                      [Symbol.asyncIterator]: () => iterator,
                    };
                  }),
                },
              },
            },
          },
        }) as unknown as NimiRequireRuntimeResult,
    });
    expect(cancelledOutcome.status).toBe('cancelled');
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('keeps Jellyfin session independent from Nimi disconnect/revocation while clearing Nimi AI operations and account state appropriately', async () => {
    const jfServer = await startTestJellyfinServer();
    cleanups.push(() => jfServer.close());

    const allowlist = new JellyfinServerOriginAllowlist(null);
    const store = new JellyfinConnectionStore(null, allowlist);
    await store.save({
      serverUrl: jfServer.origin,
      serverName: 'Home NAS Cinema',
      userId: jfServer.userId,
      username: jfServer.username,
      accessToken: jfServer.validToken,
      deviceId: 'dev-independent',
    });

    const fakeShell = Object.assign(new EventTarget(), { snapshot: { revoked: false, view: null } }) as unknown as NimiShellElement;
    const onAbortInFlightWork = vi.fn();
    const onTransientDisconnect = vi.fn();
    const onAccountSessionCleared = vi.fn();
    const cancelActiveOp = vi.fn();

    const detach = attachPassiveNimiLifecycle({
      shell: fakeShell,
      onAbortInFlightWork,
      onTransientDisconnect,
      onAccountSessionCleared,
    });
    const unregisterOp = registerActiveNimiOperation(cancelActiveOp);

    // 1. Transient disconnect (retained: true): aborts in-flight AI work, does NOT clear account state, Jellyfin stays connected
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'disconnected' },
      }),
    );
    expect(cancelActiveOp).toHaveBeenCalledTimes(1);
    expect(onAbortInFlightWork).toHaveBeenCalledTimes(1);
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).not.toHaveBeenCalled();
    expect(store.get()?.accessToken).toBe(jfServer.validToken);
    expect(allowlist.isAllowed(jfServer.origin)).toBe(true);

    // 2. Signed-out / revoked (retained: false): clears Nimi account state while Jellyfin session remains intact
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: false, reason: 'signed-out' },
      }),
    );
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(1);
    expect(store.get()?.accessToken).toBe(jfServer.validToken);
    expect(allowlist.isAllowed(jfServer.origin)).toBe(true);

    fakeShell.dispatchEvent(new CustomEvent('nimi:revoked'));
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(2);
    expect(store.get()?.accessToken).toBe(jfServer.validToken);

    // 3. reason === 'session-changed' with a non-null new scope MUST abort in-flight work and clear Nimi account state
    const cancelOp2 = vi.fn();
    const unregisterOp2 = registerActiveNimiOperation(cancelOp2);
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'scope-view-1' },
          viewKey: 'webview-account-a',
          retained: false,
          reason: 'session-changed',
        },
      }),
    );
    expect(cancelOp2).toHaveBeenCalledTimes(1);
    expect(onAbortInFlightWork).toHaveBeenCalledTimes(4);
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(3);
    expect(store.get()?.accessToken).toBe(jfServer.validToken);

    // 4. Reconnecting with the SAME view.viewKey after transient disconnect does NOT clear account state
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: null,
          viewKey: 'webview-account-a',
          retained: true,
          reason: 'transient-disconnect',
        },
      }),
    );
    expect(onTransientDisconnect).toHaveBeenCalledTimes(2);
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(3);

    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'scope-view-2' },
          viewKey: 'webview-account-a',
          retained: false,
          reason: 'connected',
        },
      }),
    );
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(3);

    // 5. Switching to a DIFFERENT view.viewKey with a non-null new scope (even with reason: 'connected') aborts work & clears Nimi account state
    const cancelOp3 = vi.fn();
    const unregisterOp3 = registerActiveNimiOperation(cancelOp3);
    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: { viewKey: 'scope-view-2' },
          viewKey: 'webview-account-b',
          retained: false,
          reason: 'connected',
        },
      }),
    );
    expect(cancelOp3).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).toHaveBeenCalledTimes(4);
    expect(store.get()?.accessToken).toBe(jfServer.validToken);

    unregisterOp3();
    unregisterOp2();
    unregisterOp();
    detach();
  });
});

it('clears only Nimi state when the shell was already revoked at mount', () => {
  const shell = Object.assign(new EventTarget(), { snapshot: { revoked: true, view: null } });
  const onAccountSessionCleared = vi.fn();
  const stop = attachPassiveNimiLifecycle({ shell: shell as unknown as NimiShellElement, onAccountSessionCleared });
  expect(onAccountSessionCleared).toHaveBeenCalledTimes(1);
  stop();
});

it('does not treat snapshot.view === null as revocation and aborts in-flight Cinema Copilot stream on direct viewKey switch', async () => {
  const guestShell = Object.assign(new EventTarget(), {
    snapshot: { revoked: false, view: null },
  }) as unknown as NimiShellElement;
  const onClearedGuest = vi.fn();
  const stopGuest = attachPassiveNimiLifecycle({
    shell: guestShell,
    onAccountSessionCleared: onClearedGuest,
  });
  expect(onClearedGuest).not.toHaveBeenCalled();
  stopGuest();

  const mountedShell = Object.assign(new EventTarget(), {
    snapshot: { revoked: false, view: { viewKey: 'view-account-a', scope: null } },
  }) as unknown as NimiShellElement;
  let sessionEpoch = 0;
  const onCleared = vi.fn(() => {
    sessionEpoch += 1;
  });
  const stop = attachPassiveNimiLifecycle({
    shell: mountedShell,
    onAccountSessionCleared: onCleared,
  });
  expect(onCleared).not.toHaveBeenCalled();

  const cancelSpy = vi.fn(async () => undefined);
  let releaseSecondChunk!: () => void;
  const secondChunkGate = new Promise<void>((resolve) => {
    releaseSecondChunk = resolve;
  });
  let firstChunkDelivered!: () => void;
  const firstChunkReady = new Promise<void>((resolve) => {
    firstChunkDelivered = resolve;
  });
  const scopeController = new AbortController();
  const deltas: string[] = [];
  const capturedEpoch = sessionEpoch;

  const streamPromise = runCinemaCopilotStream({
    mode: 'tonights-pick',
    prompt: 'Pick a movie',
    context: {
      serverName: 'Home NAS Cinema',
      libraries: [],
      continueWatching: [],
      libraryItems: [],
    },
    onDelta: (delta) => {
      if (sessionEpoch === capturedEpoch) {
        deltas.push(delta);
      }
    },
    requireRuntimeFn: async () =>
      ({
        ok: true,
        scope: {
          signal: scopeController.signal,
          client: {
            ai: {
              text: {
                streamTurn: async () => {
                  async function* events() {
                    yield { type: 'delta' as const, text: 'Pick: Arrival' };
                    firstChunkDelivered();
                    await secondChunkGate;
                    yield { type: 'delta' as const, text: ' stale-after-switch' };
                    yield { type: 'completed' as const, finishReason: 'stop' as const };
                  }
                  const iterator = events();
                  return {
                    cancel: cancelSpy,
                    [Symbol.asyncIterator]: () => iterator,
                  };
                },
              },
            },
          },
        },
      }) as unknown as NimiRequireRuntimeResult,
  });

  await firstChunkReady;
  mountedShell.dispatchEvent(
    new CustomEvent('nimi:scope-change', {
      detail: {
        scope: { viewKey: 'ephemeral-scope-new' },
        viewKey: 'view-account-b',
        retained: false,
        reason: 'connected',
      },
    }),
  );
  releaseSecondChunk();

  const outcome = await streamPromise;
  expect(outcome.status).toBe('cancelled');
  expect(cancelSpy).toHaveBeenCalled();
  expect(onCleared).toHaveBeenCalledTimes(1);
  expect(deltas).toEqual(['Pick: Arrival']);
  stop();
});
