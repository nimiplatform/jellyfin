import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeBlockedResult,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';

export {
  getNimiShell,
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
};
export type {
  NimiAppScope,
  NimiRequireRuntimeBlockedResult,
  NimiRequireRuntimeOptions,
  NimiRequireRuntimeResult,
  NimiShellElement,
};

export type RequireRuntimeFn = (
  options?: NimiRequireRuntimeOptions,
) => Promise<NimiRequireRuntimeResult>;

const activeCancelHandlers = new Set<() => void>();

export function registerActiveNimiOperation(cancel: () => void): () => void {
  activeCancelHandlers.add(cancel);
  return () => {
    activeCancelHandlers.delete(cancel);
  };
}

export function abortAllActiveNimiOperations(): number {
  const handlers = [...activeCancelHandlers];
  activeCancelHandlers.clear();
  for (const cancel of handlers) {
    try {
      cancel();
    } catch {
      // Best-effort abort during disconnect or teardown.
    }
  }
  return handlers.length;
}

export interface PassiveNimiLifecycleCallbacks {
  readonly onAbortInFlightWork?: () => void;
  readonly onTransientDisconnect?: () => void;
  readonly onAccountSessionCleared?: () => void;
  readonly shell?: NimiShellElement | null;
}

/**
 * Passively attaches lifecycle listeners to the sibling `<nimi-shell>`.
 * Never calls `requireNimiRuntime` on boot and never disrupts the user's
 * connected Jellyfin server session or playback.
 */
export function attachPassiveNimiLifecycle(
  callbacks: PassiveNimiLifecycleCallbacks = {},
): () => void {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;
  let lastViewKey: string | null = null;

  const onScopeChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        scope?: { readonly viewKey?: string | null } | null;
        viewKey?: string | null;
        retained?: boolean;
        reason?: string;
      }>
    ).detail;

    const nextScope = detail?.scope ?? null;
    const nextViewKey = detail?.viewKey ?? boundShell?.snapshot?.view?.viewKey ?? null;
    const previousViewKey = lastViewKey;

    if (!detail || nextScope === null) {
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
      const viewKeyChanged =
        previousViewKey !== null && nextViewKey !== null && nextViewKey !== previousViewKey;
      if (
        viewKeyChanged
        || (detail?.retained !== true
          && (detail?.reason === 'signed-out'
            || detail?.reason === 'revoked'
            || detail?.reason === 'session-changed'))
      ) {
        lastViewKey = detail?.retained === true ? nextViewKey : null;
        callbacks.onAccountSessionCleared?.();
      } else {
        if (detail?.retained === false) {
          lastViewKey = null;
        } else if (lastViewKey === null && nextViewKey !== null) {
          lastViewKey = nextViewKey;
        }
        callbacks.onTransientDisconnect?.();
      }
      return;
    }

    const switchedSession =
      detail.reason === 'session-changed'
      || (previousViewKey !== null && nextViewKey !== null && nextViewKey !== previousViewKey);

    if (nextViewKey !== null) {
      lastViewKey = nextViewKey;
    }

    if (switchedSession) {
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
      callbacks.onAccountSessionCleared?.();
    }
  };

  const onDisconnected = (event: Event) => {
    const detail = (
      event as CustomEvent<{ retained?: boolean; manual?: boolean }>
    ).detail;
    abortAllActiveNimiOperations();
    callbacks.onAbortInFlightWork?.();
    if (detail?.retained === false && detail?.manual === true) {
      lastViewKey = null;
      callbacks.onAccountSessionCleared?.();
    }
  };

  const onRevoked = () => {
    lastViewKey = null;
    abortAllActiveNimiOperations();
    callbacks.onAbortInFlightWork?.();
    callbacks.onAccountSessionCleared?.();
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    if (shell.snapshot?.revoked) onRevoked();
    else lastViewKey = shell.snapshot?.view?.viewKey ?? null;
  };

  const immediate = callbacks.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 8_000 })
      .then((shell) => bind(shell))
      .catch(() => {
        // Standalone test environment without custom element upgrade.
      });
  }

  return () => {
    disposed = true;
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
