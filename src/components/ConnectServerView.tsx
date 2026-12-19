import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Server,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import {
  authenticateByName,
  fetchPublicSystemInfo,
  generateDeviceId,
  getJellyfinHostBridge,
  verifyApiKeyAndResolveUser,
} from '@/core/jellyfin-api';
import type {
  ConnectedJellyfinSession,
  JellyfinPublicSystemInfo,
} from '@/core/jellyfin-types';
import { JellyfinLogo } from './JellyfinLogo';

interface ConnectServerViewProps {
  readonly initialServerUrl?: string;
  readonly onConnected: (session: ConnectedJellyfinSession) => void;
  readonly onCancelSwitch?: () => void;
}

type AuthTab = 'credentials' | 'api-key';

export const ConnectServerView: React.FC<ConnectServerViewProps> = ({
  initialServerUrl = '',
  onConnected,
  onCancelSwitch,
}) => {
  const [serverUrl, setServerUrl] = useState(initialServerUrl);
  const [authTab, setAuthTab] = useState<AuthTab>('credentials');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiKeyUsername, setApiKeyUsername] = useState('');

  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [verifiedServer, setVerifiedServer] = useState<{
    readonly serverUrl: string;
    readonly serverOrigin: string;
    readonly proxyBaseUrl: string;
    readonly info: JellyfinPublicSystemInfo;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const prepareAndProbeServer = async (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      throw new Error('Enter your Jellyfin server URL (for example http://192.168.1.50:8096).');
    }
    const host = getJellyfinHostBridge();
    if (!host) {
      throw new Error(
        'Jellyfin Companion requires the native Nimi Desktop host proxy to connect safely to your Jellyfin server.',
      );
    }
    const prepared = await host.prepareServerOrigin(trimmed);
    const info = await fetchPublicSystemInfo(prepared.proxyBaseUrl);
    return { ...prepared, info };
  };

  const handleTestConnection = async () => {
    setErrorMessage(null);
    setVerifiedServer(null);
    setTesting(true);
    try {
      const result = await prepareAndProbeServer(serverUrl);
      setServerUrl(result.serverUrl);
      setVerifiedServer(result);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to reach Jellyfin server.');
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setConnecting(true);

    try {
      const host = getJellyfinHostBridge();
      if (!host) {
        throw new Error(
          'Jellyfin Companion requires the native Nimi Desktop host proxy to save your server session.',
        );
      }

      const probed =
        verifiedServer && verifiedServer.serverUrl === serverUrl.trim().replace(/\/+$/u, '')
          ? verifiedServer
          : await prepareAndProbeServer(serverUrl);
      setVerifiedServer(probed);

      const deviceId = generateDeviceId();

      if (authTab === 'credentials') {
        const cleanUser = username.trim();
        if (!cleanUser) {
          throw new Error('Enter your Jellyfin username.');
        }
        const auth = await authenticateByName(probed.proxyBaseUrl, {
          username: cleanUser,
          password,
          deviceId,
        });
        const saved = await host.saveConnection({
          serverUrl: probed.serverUrl,
          serverOrigin: probed.serverOrigin,
          serverName: probed.info.ServerName,
          serverId: auth.ServerId || probed.info.Id,
          serverVersion: probed.info.Version,
          authMode: 'credentials',
          userId: auth.User.Id,
          username: auth.User.Name || cleanUser,
          accessToken: auth.AccessToken,
          deviceId,
          connectedAt: new Date().toISOString(),
        });
        onConnected(saved);
      } else {
        const cleanKey = apiKey.trim();
        if (!cleanKey) {
          throw new Error('Enter a valid Jellyfin API key.');
        }
        const resolvedUser = await verifyApiKeyAndResolveUser(probed.proxyBaseUrl, {
          apiKey: cleanKey,
          deviceId,
          preferredUsername: apiKeyUsername.trim() || undefined,
        });
        const saved = await host.saveConnection({
          serverUrl: probed.serverUrl,
          serverOrigin: probed.serverOrigin,
          serverName: probed.info.ServerName,
          serverId: probed.info.Id,
          serverVersion: probed.info.Version,
          authMode: 'api-key',
          userId: resolvedUser.Id,
          username: resolvedUser.Name || 'API Key User',
          accessToken: cleanKey,
          deviceId,
          connectedAt: new Date().toISOString(),
        });
        onConnected(saved);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to connect to Jellyfin.');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--jf-border)] bg-[var(--jf-surface)] p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--jf-surface-muted)] border border-[var(--jf-border)]">
              <JellyfinLogo size={32} />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[var(--jf-text)]">
                Connect to Your Jellyfin Server
              </h1>
              <p className="mt-0.5 text-sm text-[var(--jf-text-muted)]">
                Real Jellyfin REST API Companion — bring your own LAN or HTTPS server.
              </p>
            </div>
          </div>
          {onCancelSwitch && (
            <button
              type="button"
              onClick={onCancelSwitch}
              className="rounded-lg border border-[var(--jf-border)] px-3 py-1.5 text-xs font-medium text-[var(--jf-text-muted)] hover:bg-[var(--jf-surface-hover)] hover:text-[var(--jf-text)]"
            >
              Back
            </button>
          )}
        </div>

        <form onSubmit={handleConnect} className="mt-6 flex flex-col gap-4">
          <div>
            <label
              htmlFor="jf-server-url"
              className="block text-xs font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]"
            >
              Jellyfin Server URL
            </label>
            <div className="mt-1.5 flex gap-2">
              <div className="relative flex-1">
                <Server className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jf-text-muted)]" />
                <input
                  id="jf-server-url"
                  type="url"
                  required
                  value={serverUrl}
                  onChange={(e) => {
                    setServerUrl(e.target.value);
                    setVerifiedServer(null);
                  }}
                  placeholder="http://192.168.1.50:8096 or https://media.example.com"
                  className="w-full rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] py-2.5 pl-9 pr-3 text-sm text-[var(--jf-text)] placeholder:text-[var(--jf-text-muted)]/60 focus:border-[var(--jf-cyan)] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testing || connecting || !serverUrl.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-surface-muted)] px-3.5 py-2 text-sm font-medium text-[var(--jf-text)] hover:bg-[var(--jf-surface-hover)] disabled:opacity-50"
              >
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Test Connection
              </button>
            </div>
          </div>

          {verifiedServer && (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-[var(--jf-emerald-soft)] px-3.5 py-2.5 text-sm text-[var(--jf-emerald)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <div>
                <span className="font-semibold">{verifiedServer.info.ServerName}</span>
                <span className="ml-2 text-xs opacity-90">
                  Jellyfin v{verifiedServer.info.Version}
                </span>
              </div>
            </div>
          )}

          <div className="mt-1 grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--jf-surface-muted)] p-1">
            <button
              type="button"
              onClick={() => setAuthTab('credentials')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                authTab === 'credentials'
                  ? 'bg-[var(--jf-surface)] text-[var(--jf-text)] shadow-sm'
                  : 'text-[var(--jf-text-muted)] hover:text-[var(--jf-text)]'
              }`}
            >
              <UserRound className="h-3.5 w-3.5" />
              Username &amp; Password
            </button>
            <button
              type="button"
              onClick={() => setAuthTab('api-key')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                authTab === 'api-key'
                  ? 'bg-[var(--jf-surface)] text-[var(--jf-text)] shadow-sm'
                  : 'text-[var(--jf-text-muted)] hover:text-[var(--jf-text)]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              API Key
            </button>
          </div>

          {authTab === 'credentials' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="jf-username"
                  className="block text-xs font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]"
                >
                  Username
                </label>
                <div className="relative mt-1.5">
                  <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jf-text-muted)]" />
                  <input
                    id="jf-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="your-jellyfin-user"
                    className="w-full rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] py-2.5 pl-9 pr-3 text-sm text-[var(--jf-text)] focus:border-[var(--jf-cyan)] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="jf-password"
                  className="block text-xs font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jf-text-muted)]" />
                  <input
                    id="jf-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] py-2.5 pl-9 pr-3 text-sm text-[var(--jf-text)] focus:border-[var(--jf-cyan)] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div>
                <label
                  htmlFor="jf-api-key"
                  className="block text-xs font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]"
                >
                  Jellyfin API Key
                </label>
                <div className="relative mt-1.5">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jf-text-muted)]" />
                  <input
                    id="jf-api-key"
                    type="password"
                    required
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste key from Jellyfin Dashboard → API Keys"
                    className="w-full rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] py-2.5 pl-9 pr-3 text-sm text-[var(--jf-text)] focus:border-[var(--jf-cyan)] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="jf-api-user"
                  className="block text-xs font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]"
                >
                  User Profile (Optional)
                </label>
                <input
                  id="jf-api-user"
                  type="text"
                  value={apiKeyUsername}
                  onChange={(e) => setApiKeyUsername(e.target.value)}
                  placeholder="Leave blank to use the first server profile"
                  className="mt-1.5 w-full rounded-lg border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] px-3 py-2.5 text-sm text-[var(--jf-text)] focus:border-[var(--jf-cyan)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-[var(--jf-rose-soft)] px-3.5 py-2.5 text-sm text-[var(--jf-rose)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={connecting || testing}
            className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl jf-gradient-bg px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {connecting ? 'Connecting to Jellyfin...' : 'Connect & Sign In'}
          </button>
        </form>

        <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[var(--jf-border)] bg-[var(--jf-bg-elevated)] p-3 text-xs text-[var(--jf-text-muted)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--jf-cyan)]" />
          <p className="m-0 leading-relaxed">
            Traffic is routed exclusively to your configured Jellyfin server origin through a
            scoped Electron main-process proxy. Connection settings are stored locally under{' '}
            <code>userData/jellyfin-companion/</code> and cleared immediately on Disconnect.
          </p>
        </div>
      </div>
    </div>
  );
};
