import { describe, expect, it, vi } from 'vitest';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createSeedJellyfinState } from '@/core/seed';
import {
  dispatchJellyfinIntegrationOperation,
  JELLYFIN_INTEGRATION_ID,
  JELLYFIN_INTEGRATION_OPERATIONS,
  LIBRARY_LIST_CONTINUE_WATCHING_OP,
  LIBRARY_SEARCH_OP,
  serveJellyfinLibraryIntegrationScope,
} from './library-provider';
import {
  attachPassiveNimiLifecycle,
  registerActiveNimiOperation,
} from './runtime';

describe('Jellyfin library integration provider and passive lifecycle', () => {
  it('declares library.search and library.list_continue_watching with strict non-retry policy', () => {
    expect(JELLYFIN_INTEGRATION_ID).toBe('io.github.nimiplatform.jellyfin.library.v1');
    expect(JELLYFIN_INTEGRATION_OPERATIONS).toHaveLength(2);
    for (const op of JELLYFIN_INTEGRATION_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
  });

  it('dispatches library.search and library.list_continue_watching cleanly', () => {
    const state = createSeedJellyfinState();
    const reader = { readState: () => state };

    const searchResult = dispatchJellyfinIntegrationOperation(
      reader,
      LIBRARY_SEARCH_OP,
      JSON.stringify({ query: 'Solaris', kind: 'movie' }),
    );
    expect('items' in searchResult).toBe(true);
    expect(searchResult.totalCount).toBe(1);
    expect(searchResult.items[0].title).toBe('Solaris Meridian');

    const continueResult = dispatchJellyfinIntegrationOperation(
      reader,
      LIBRARY_LIST_CONTINUE_WATCHING_OP,
      JSON.stringify({ limit: 2 }),
    );
    expect(continueResult.totalCount).toBeGreaterThanOrEqual(3);
    expect(continueResult.items).toHaveLength(2);
    expect(continueResult.items[0].id).toBe('jf-solaris-meridian');

    expect(() =>
      dispatchJellyfinIntegrationOperation(reader, 'library.delete_all', '{}'),
    ).toThrow('JELLYFIN_UNSUPPORTED_OPERATION');
    expect(() =>
      dispatchJellyfinIntegrationOperation(reader, LIBRARY_SEARCH_OP, '{bad'),
    ).toThrow('JELLYFIN_INVALID_INPUT');
  });

  it('registers, serves calls, completes results, and unregisters on scope abort', async () => {
    const state = createSeedJellyfinState();
    const controller = new AbortController();
    let polledOnce = false;

    const provider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn().mockResolvedValue({ targetRef: 'target-jf-1' }),
      unregisterProvider: vi.fn().mockResolvedValue(undefined),
      pollProvider: vi.fn().mockImplementation(async () => {
        if (!polledOnce) {
          polledOnce = true;
          return {
            calls: [
              {
                callId: 'call-1',
                targetRef: 'target-jf-1',
                operation: LIBRARY_LIST_CONTINUE_WATCHING_OP,
                inputJson: '{"limit": 5}',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }),
      completeProvider: vi.fn().mockResolvedValue(undefined),
    };

    await serveJellyfinLibraryIntegrationScope(
      provider,
      { readState: () => state },
      controller.signal,
    );

    expect(provider.registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: JELLYFIN_INTEGRATION_ID,
      }),
    );
    expect(provider.completeProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'call-1',
        errorCode: '',
      }),
    );
    expect(provider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target-jf-1',
    });
  });

  it('aborts in-flight AI operations on transient disconnect while retaining local state', () => {
    const fakeShell = new EventTarget();
    const cancelOp = vi.fn();
    const onTransient = vi.fn();
    const onCleared = vi.fn();

    registerActiveNimiOperation(cancelOp);
    const detach = attachPassiveNimiLifecycle({
      shell: fakeShell as never,
      onTransientDisconnect: onTransient,
      onAccountSessionCleared: onCleared,
    });

    fakeShell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, retained: true, reason: 'transient-disconnect' },
      }),
    );

    expect(cancelOp).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect(onCleared).not.toHaveBeenCalled();

    detach();
  });
});
