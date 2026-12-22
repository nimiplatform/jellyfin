import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const JELLYFIN_PROXY_PREFIX = '/_jellyfin_proxy';
export const INTERNAL_JELLYFIN_COMPANION_ORIGIN = 'https://jellyfin.invalid';
export const JELLYFIN_CLIENT_NAME = 'Nimi Jellyfin Companion';
export const JELLYFIN_DEVICE_NAME = 'Nimi Desktop';
export const JELLYFIN_CLIENT_VERSION = '1.0.0';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'instance-data',
  'jellyfin.invalid',
  'metadata',
  'metadata.google.internal',
]);

const ALLOWED_METHODS = new Set(['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECT_HOPS = 3;

export const CREDENTIAL_REQUEST_HEADERS = [
  'authorization',
  'cookie',
  'x-api-key',
  'x-emby-authorization',
  'x-emby-token',
  'x-mediabrowser-token',
] as const;

export const CREDENTIAL_QUERY_KEYS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'authorization',
  'password',
  'pw',
  'token',
  'x-emby-authorization',
  'x-emby-token',
  'x-mediabrowser-token',
]);

const NON_CREDENTIAL_FORWARDED_HEADERS = [
  'accept',
  'accept-language',
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'range',
] as const;

const FORWARDED_REQUEST_HEADERS = [
  ...NON_CREDENTIAL_FORWARDED_HEADERS,
  ...CREDENTIAL_REQUEST_HEADERS,
] as const;

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export type JellyfinAuthMode = 'credentials' | 'api-key';

export type JellyfinReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface JellyfinReconnectHint {
  readonly serverUrl: string;
  readonly username: string;
  readonly authMode: JellyfinAuthMode;
  readonly reason: JellyfinReconnectReason;
}

export interface JellyfinSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface JellyfinProxyHandlerOptions {
  readonly allowlist: JellyfinServerOriginAllowlist;
  readonly fetchImpl?: typeof fetch;
  readonly getActiveAuthHeaders?: (targetOrigin: string) => Record<string, string> | null;
  readonly getActiveServerBasePath?: (targetOrigin: string) => string | null;
  readonly getActiveServerOrigin?: () => string | null;
  readonly rendererOrigin: string;
  readonly requireActiveAuth?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedJellyfinProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
}

export interface JellyfinConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverName: string;
  readonly serverId: string;
  readonly serverVersion: string;
  readonly authMode: JellyfinAuthMode;
  readonly userId: string;
  readonly username: string;
  readonly accessToken: string;
  readonly deviceId: string;
  readonly connectedAt: string;
  readonly sessionOnly: boolean;
}

export interface PublicJellyfinConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverName: string;
  readonly serverId: string;
  readonly serverVersion: string;
  readonly authMode: JellyfinAuthMode;
  readonly userId: string;
  readonly username: string;
  readonly deviceId: string;
  readonly connectedAt: string;
  readonly sessionOnly: boolean;
}

export interface ProbedJellyfinServer {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly info: {
    readonly Id: string;
    readonly ServerName: string;
    readonly Version: string;
    readonly ProductName?: string;
    readonly LocalAddress?: string;
    readonly StartupWizardCompleted?: boolean;
  };
}

export class JellyfinProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'JellyfinProxyValidationError';
    this.statusCode = statusCode;
  }
}

const fileOperationQueues = new Map<string, Promise<void>>();

function canonicalFileQueueKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function serializeFileOperation<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = canonicalFileQueueKey(filePath);
  const previous = fileOperationQueues.get(key) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const currentDone = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const tail = previous.then(() => currentDone);
  fileOperationQueues.set(key, tail);

  return previous.then(async () => {
    try {
      return await task();
    } finally {
      releaseCurrent();
      if (fileOperationQueues.get(key) === tail) {
        fileOperationQueues.delete(key);
      }
    }
  });
}

async function renameWithWindowsTransientRetry(tempPath: string, filePath: string): Promise<void> {
  const maxAttempts = process.platform === 'win32' ? 4 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await rename(tempPath, filePath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (attempt < maxAttempts && (code === 'EPERM' || code === 'EBUSY')) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 10));
        continue;
      }
      throw error;
    }
  }
}

async function atomicWriteFile0600(filePath: string, content: string): Promise<void> {
  await serializeFileOperation(filePath, async () => {
    const dir = path.dirname(filePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
    try {
      await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
      await renameWithWindowsTransientRetry(tempPath, filePath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  });
}

async function readFileSerialized(filePath: string): Promise<string> {
  return serializeFileOperation(filePath, () => readFile(filePath, 'utf8'));
}

async function removeFileSerialized(filePath: string): Promise<void> {
  await serializeFileOperation(filePath, async () => {
    await rm(filePath, {
      force: true,
      maxRetries: process.platform === 'win32' ? 4 : 0,
      retryDelay: 15,
    });
  });
}

function sanitizeHeaderParam(value: string): string {
  return value.replace(/["\\\r\n]/gu, '').trim();
}

export function buildJellyfinAuthorizationHeader(params: {
  readonly deviceId: string;
  readonly token?: string;
}): string {
  const deviceId = sanitizeHeaderParam(params.deviceId) || 'nimi-desktop-companion';
  const parts = [
    `Client="${JELLYFIN_CLIENT_NAME}"`,
    `Device="${JELLYFIN_DEVICE_NAME}"`,
    `DeviceId="${deviceId}"`,
    `Version="${JELLYFIN_CLIENT_VERSION}"`,
  ];
  const token = params.token ? sanitizeHeaderParam(params.token) : '';
  if (token) {
    parts.push(`Token="${token}"`);
  }
  return `MediaBrowser ${parts.join(', ')}`;
}

export function toPublicConnectionProfile(
  profile: JellyfinConnectionProfile,
): PublicJellyfinConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    serverName: profile.serverName,
    serverId: profile.serverId,
    serverVersion: profile.serverVersion,
    authMode: profile.authMode,
    userId: profile.userId,
    username: profile.username,
    deviceId: profile.deviceId,
    connectedAt: profile.connectedAt,
    sessionOnly: profile.sessionOnly,
  };
}

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new JellyfinProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new JellyfinProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }

  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') {
    return [];
  }

  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];

  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) {
        continue;
      }
      throw new JellyfinProxyValidationError('Proxy target path contains empty segments.', 400);
    }

    if (/%2f|%5c/iu.test(rawSegment)) {
      throw new JellyfinProxyValidationError(
        'Proxy target path segment contains encoded path separators.',
        400,
      );
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new JellyfinProxyValidationError(
        'Proxy target path segment has invalid percent-encoding.',
        400,
      );
    }

    if (decoded.includes('\0') || hasControlChars(decoded)) {
      throw new JellyfinProxyValidationError(
        'Proxy target path segment contains control characters.',
        400,
      );
    }

    if (decoded.includes('/') || decoded.includes('\\')) {
      throw new JellyfinProxyValidationError(
        'Proxy target path segment contains forbidden path separators.',
        400,
      );
    }

    if (decoded === '.' || decoded === '..') {
      throw new JellyfinProxyValidationError(
        'Proxy target path must not contain dot traversal segments.',
        400,
      );
    }

    canonical.push(decoded);
  }

  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join('/')}`;
}

function isPathnameWithinBase(pathname: string, configuredBasePathname: string): boolean {
  const segments = parseCanonicalPathSegments(pathname);
  const baseSegments = parseCanonicalPathSegments(configuredBasePathname);
  return (
    segments.length >= baseSegments.length
    && baseSegments.every((seg, idx) => segments[idx] === seg)
  );
}

export function stripQueryCredentials(url: URL): void {
  const keysToDelete: string[] = [];
  for (const key of url.searchParams.keys()) {
    if (CREDENTIAL_QUERY_KEYS.has(key.toLowerCase())) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    url.searchParams.delete(key);
  }
}

export class JellyfinServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(storageFilePath: null | string = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateJellyfinServerOrigin(rawUrl));
      } catch {
        // Ignore invalid initial entries.
      }
    }
  }

  private enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.mutationQueue;
    let releaseCurrent!: () => void;
    const currentDone = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    this.mutationQueue = previous.then(() => currentDone);
    return previous.then(async () => {
      try {
        return await task();
      } finally {
        releaseCurrent();
      }
    });
  }

  allowOrigin(rawUrl: string): Promise<string> {
    return this.enqueueMutation(async () => {
      const canonical = validateJellyfinServerOrigin(rawUrl);
      if (!this.origins.has(canonical)) {
        this.origins.add(canonical);
        await this.persist();
      }
      return canonical;
    });
  }

  clear(): Promise<void> {
    return this.enqueueMutation(async () => {
      this.origins.clear();
      await this.persist();
    });
  }

  isAllowed(origin: string): boolean {
    try {
      const canonical = validateJellyfinServerOrigin(origin);
      return this.origins.has(canonical);
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  load(): Promise<void> {
    return this.enqueueMutation(async () => {
      if (!this.storageFilePath) {
        return;
      }
      try {
        const raw = await readFileSerialized(this.storageFilePath);
        const parsed = JSON.parse(raw) as { origins?: unknown };
        if (!Array.isArray(parsed?.origins)) {
          return;
        }
        this.origins.clear();
        for (const item of parsed.origins) {
          if (typeof item !== 'string') {
            continue;
          }
          try {
            this.origins.add(validateJellyfinServerOrigin(item));
          } catch {
            // Skip invalid or retired origins.
          }
        }
      } catch {
        // Allowlist file does not exist yet on fresh install.
      }
    });
  }

  syncOrigins(
    rawUrls: readonly string[],
    options: { readonly persistEmptyOnDisk?: boolean } = {},
  ): Promise<readonly string[]> {
    return this.enqueueMutation(async () => {
      const next = new Set<string>();
      for (const item of rawUrls) {
        if (typeof item !== 'string' || !item.trim()) {
          continue;
        }
        next.add(validateJellyfinServerOrigin(item));
      }
      this.origins.clear();
      for (const origin of next) {
        this.origins.add(origin);
      }
      await this.persist(options.persistEmptyOnDisk ? [] : undefined);
      return this.list();
    });
  }

  private async persist(overrideOrigins?: readonly string[]): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const originsToPersist = overrideOrigins ?? this.list();
    await atomicWriteFile0600(
      this.storageFilePath,
      `${JSON.stringify({ origins: originsToPersist }, null, 2)}\n`,
    );
  }
}

interface StoredJellyfinConnectionPayload {
  readonly serverUrl?: unknown;
  readonly serverOrigin?: unknown;
  readonly serverName?: unknown;
  readonly serverId?: unknown;
  readonly serverVersion?: unknown;
  readonly authMode?: unknown;
  readonly userId?: unknown;
  readonly username?: unknown;
  readonly accessToken?: unknown;
  readonly accessTokenEncrypted?: unknown;
  readonly deviceId?: unknown;
  readonly connectedAt?: unknown;
}

export class JellyfinConnectionStore {
  private current: JellyfinConnectionProfile | null = null;
  private reconnectHint: JellyfinReconnectHint | null = null;
  private readonly storageFilePath: null | string;
  private readonly allowlist: JellyfinServerOriginAllowlist;
  private readonly cipher?: JellyfinSecretCipher;
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(
    storageFilePath: null | string,
    allowlist: JellyfinServerOriginAllowlist,
    cipher?: JellyfinSecretCipher,
  ) {
    this.storageFilePath = storageFilePath;
    this.allowlist = allowlist;
    this.cipher = cipher;
  }

  private enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.mutationQueue;
    let releaseCurrent!: () => void;
    const currentDone = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    this.mutationQueue = previous.then(() => currentDone);
    return previous.then(async () => {
      try {
        return await task();
      } finally {
        releaseCurrent();
      }
    });
  }

  get(): JellyfinConnectionProfile | null {
    return this.current;
  }

  getPublicProfile(): PublicJellyfinConnectionProfile | null {
    return this.current ? toPublicConnectionProfile(this.current) : null;
  }

  getReconnectHint(): JellyfinReconnectHint | null {
    return this.reconnectHint;
  }

  getActiveServerOrigin(): string | null {
    return this.current?.serverOrigin ?? null;
  }

  getBasePathnameForOrigin(targetOrigin: string): string | null {
    if (!this.current) {
      return null;
    }
    try {
      const canonical = validateJellyfinServerOrigin(targetOrigin);
      if (canonical !== this.current.serverOrigin) {
        return null;
      }
      return new URL(this.current.serverUrl).pathname;
    } catch {
      return null;
    }
  }

  getAuthHeadersForOrigin(targetOrigin: string): Record<string, string> | null {
    if (!this.current || !this.current.accessToken) {
      return null;
    }
    try {
      const canonical = validateJellyfinServerOrigin(targetOrigin);
      if (canonical !== this.current.serverOrigin) {
        return null;
      }
      return {
        authorization: buildJellyfinAuthorizationHeader({
          deviceId: this.current.deviceId,
          token: this.current.accessToken,
        }),
        'x-emby-token': this.current.accessToken,
      };
    } catch {
      return null;
    }
  }

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    await atomicWriteFile0600(this.storageFilePath, `${JSON.stringify(payload, null, 2)}\n`);
  }

  load(): Promise<JellyfinConnectionProfile | null> {
    return this.enqueueMutation(async () => {
      if (!this.storageFilePath) {
        await this.allowlist.syncOrigins(this.current ? [this.current.serverOrigin] : []);
        return this.current;
      }

      let raw: string;
      try {
        raw = await readFileSerialized(this.storageFilePath);
      } catch {
        this.current = null;
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([]);
        return null;
      }

      try {
        const parsed = JSON.parse(raw) as StoredJellyfinConnectionPayload;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new JellyfinProxyValidationError('Stored Jellyfin connection payload is invalid.');
        }

        const serverUrl = normalizeJellyfinServerUrl(
          typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
        );
        const serverOrigin = validateJellyfinServerOrigin(serverUrl);
        const authMode: JellyfinAuthMode = parsed.authMode === 'api-key' ? 'api-key' : 'credentials';
        const serverName =
          typeof parsed.serverName === 'string' && parsed.serverName.trim()
            ? parsed.serverName.trim().slice(0, 160)
            : new URL(serverOrigin).host;
        const serverId = typeof parsed.serverId === 'string' ? parsed.serverId.trim().slice(0, 128) : '';
        const serverVersion =
          typeof parsed.serverVersion === 'string' ? parsed.serverVersion.trim().slice(0, 64) : '';
        const userId = typeof parsed.userId === 'string' ? parsed.userId.trim() : '';
        const username =
          typeof parsed.username === 'string' && parsed.username.trim()
            ? parsed.username.trim().slice(0, 120)
            : 'Jellyfin User';
        const deviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId.trim() : '';
        const connectedAt =
          typeof parsed.connectedAt === 'string' && parsed.connectedAt.trim()
            ? parsed.connectedAt.trim()
            : new Date().toISOString();

        const hasLegacyPlaintext =
          (typeof parsed.accessToken === 'string' && parsed.accessToken.trim().length > 0)
          || 'accessToken' in parsed;
        const hasEncryptedField =
          typeof parsed.accessTokenEncrypted === 'string'
          && parsed.accessTokenEncrypted.trim().length > 0;

        let decryptedToken: string | null = null;
        if (hasEncryptedField && this.cipher?.isAvailable()) {
          try {
            const candidate = this.cipher.decrypt((parsed.accessTokenEncrypted as string).trim()).trim();
            if (candidate && !hasControlChars(candidate)) {
              decryptedToken = candidate;
            }
          } catch {
            decryptedToken = null;
          }
        }

        if (
          decryptedToken
          && userId
          && !hasControlChars(userId)
          && deviceId
          && !hasControlChars(deviceId)
        ) {
          if (hasLegacyPlaintext) {
            await this.writeDiskPayload({
              serverUrl,
              serverOrigin,
              serverName,
              serverId,
              serverVersion,
              authMode,
              userId,
              username,
              accessTokenEncrypted: (parsed.accessTokenEncrypted as string).trim(),
              deviceId,
              connectedAt,
            });
          }
          this.current = {
            serverUrl,
            serverOrigin,
            serverName,
            serverId,
            serverVersion,
            authMode,
            userId,
            username,
            accessToken: decryptedToken,
            deviceId,
            connectedAt,
            sessionOnly: false,
          };
          this.reconnectHint = null;
          await this.allowlist.syncOrigins([serverOrigin]);
          return this.current;
        }

        // Never accept plaintext accessToken from disk; purge legacy plaintext credentials and fail closed.
        this.current = null;
        if (hasLegacyPlaintext) {
          await this.writeDiskPayload({
            serverUrl,
            serverOrigin,
            serverName,
            serverId,
            serverVersion,
            authMode,
            userId,
            username,
            deviceId,
            connectedAt,
          });
          this.reconnectHint = {
            serverUrl,
            username,
            authMode,
            reason: 'legacy-plaintext-purged',
          };
        } else if (hasEncryptedField) {
          this.reconnectHint = {
            serverUrl,
            username,
            authMode,
            reason: 'encryption-unavailable',
          };
        } else {
          this.reconnectHint = {
            serverUrl,
            username,
            authMode,
            reason: 'session-only-reconnect',
          };
        }

        await this.allowlist.syncOrigins([]);
        return null;
      } catch {
        if (raw.includes('accessToken')) {
          await removeFileSerialized(this.storageFilePath).catch(() => undefined);
        }
        this.current = null;
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([]);
        return null;
      }
    });
  }

  save(
    input: Partial<Omit<JellyfinConnectionProfile, 'sessionOnly'>>,
  ): Promise<JellyfinConnectionProfile> {
    return this.enqueueMutation(async () => {
      const validated = validateConnectionProfileInput(input);

      let encryptedToken: string | null = null;
      if (this.cipher?.isAvailable()) {
        try {
          const candidate = this.cipher.encrypt(validated.accessToken);
          if (typeof candidate === 'string' && candidate.trim()) {
            encryptedToken = candidate.trim();
          }
        } catch {
          encryptedToken = null;
        }
      }
      const sessionOnly = encryptedToken === null;

      const next: JellyfinConnectionProfile = {
        ...validated,
        sessionOnly,
      };

      this.current = next;
      this.reconnectHint = null;
      // Evict any prior server origin immediately; when session-only, keep origin in memory only and clear persisted disk allowlist.
      await this.allowlist.syncOrigins([next.serverOrigin], { persistEmptyOnDisk: sessionOnly });

      if (this.storageFilePath) {
        // NEVER write accessToken in plaintext to disk. When OS encryption is unavailable,
        // persist only non-sensitive server metadata (overwriting any stale legacy plaintext token)
        // and keep the accessToken strictly in session-only process memory.
        await this.writeDiskPayload({
          serverUrl: next.serverUrl,
          serverOrigin: next.serverOrigin,
          serverName: next.serverName,
          serverId: next.serverId,
          serverVersion: next.serverVersion,
          authMode: next.authMode,
          userId: next.userId,
          username: next.username,
          ...(encryptedToken ? { accessTokenEncrypted: encryptedToken } : {}),
          deviceId: next.deviceId,
          connectedAt: next.connectedAt,
        });
      }

      return next;
    });
  }

  clear(): Promise<void> {
    return this.enqueueMutation(async () => {
      this.current = null;
      this.reconnectHint = null;
      await this.allowlist.clear();
      if (this.storageFilePath) {
        await removeFileSerialized(this.storageFilePath);
      }
    });
  }
}

export function validateConnectionProfileInput(
  input: Partial<Omit<JellyfinConnectionProfile, 'sessionOnly'>> | null | undefined,
): Omit<JellyfinConnectionProfile, 'sessionOnly'> {
  if (!input || typeof input !== 'object') {
    throw new JellyfinProxyValidationError('Connection profile must be an object.');
  }
  const serverUrl = normalizeJellyfinServerUrl(String(input.serverUrl ?? ''));
  const serverOrigin = validateJellyfinServerOrigin(serverUrl);
  const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
  const accessToken = typeof input.accessToken === 'string' ? input.accessToken.trim() : '';
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  const serverName =
    typeof input.serverName === 'string' && input.serverName.trim()
      ? input.serverName.trim().slice(0, 160)
      : new URL(serverOrigin).host;
  const serverId = typeof input.serverId === 'string' ? input.serverId.trim().slice(0, 128) : '';
  const serverVersion =
    typeof input.serverVersion === 'string' ? input.serverVersion.trim().slice(0, 64) : '';
  const username =
    typeof input.username === 'string' && input.username.trim()
      ? input.username.trim().slice(0, 120)
      : 'Jellyfin User';
  const authMode: JellyfinAuthMode = input.authMode === 'api-key' ? 'api-key' : 'credentials';
  const connectedAt =
    typeof input.connectedAt === 'string' && input.connectedAt.trim()
      ? input.connectedAt.trim()
      : new Date().toISOString();

  if (!userId || hasControlChars(userId)) {
    throw new JellyfinProxyValidationError('Jellyfin userId is required.');
  }
  if (!accessToken || hasControlChars(accessToken)) {
    throw new JellyfinProxyValidationError('Jellyfin access token or API key is required.');
  }
  if (!deviceId || hasControlChars(deviceId)) {
    throw new JellyfinProxyValidationError('Jellyfin deviceId is required.');
  }

  return {
    serverUrl,
    serverOrigin,
    serverName,
    serverId,
    serverVersion,
    authMode,
    userId,
    username,
    accessToken,
    deviceId,
    connectedAt,
  };
}

export function normalizeJellyfinServerUrl(rawUrl: string): string {
  const origin = validateJellyfinServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new JellyfinProxyValidationError(
      'Jellyfin server URL must not contain query parameters or hash fragments.',
    );
  }
  const canonicalSegments = parseCanonicalPathSegments(parsed.pathname);
  const subpath = canonicalSegments.length > 0 ? buildCanonicalPathname(canonicalSegments) : '';
  return `${origin}${subpath}`;
}

export function encodeJellyfinProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${JELLYFIN_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) {
    return trimmed.replace(/\/+$/u, '');
  }

  const normalizedServer = normalizeJellyfinServerUrl(trimmed);
  const parsed = new URL(normalizedServer);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':')
    ? encodeURIComponent(parsed.host)
    : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;

  return `${normalizedProxyOrigin}${JELLYFIN_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export async function handleJellyfinProxyRequest(
  request: Request,
  options: JellyfinProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');

  if (
    secFetchSite === 'cross-site'
    || (requestOrigin !== null && requestOrigin !== options.rendererOrigin)
  ) {
    return Response.json(
      { error: 'Cross-origin access to Jellyfin proxy is forbidden.' },
      { status: 403 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  let parsedTarget: ParsedJellyfinProxyTarget;
  try {
    parsedTarget = parseJellyfinProxyRequestUrl(new URL(request.url));
  } catch (error) {
    const status = error instanceof JellyfinProxyValidationError ? error.statusCode : 400;
    const message = error instanceof Error ? error.message : 'Invalid Jellyfin proxy URL.';
    return Response.json({ error: message }, { status });
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json(
      { error: 'Target Jellyfin server origin is not authorized in Jellyfin Companion.' },
      { status: 403 },
    );
  }

  if (options.getActiveServerOrigin) {
    const activeOriginRaw = options.getActiveServerOrigin();
    let canonicalActiveOrigin: string | null = null;
    if (activeOriginRaw) {
      try {
        canonicalActiveOrigin = validateJellyfinServerOrigin(activeOriginRaw);
      } catch {
        canonicalActiveOrigin = null;
      }
    }
    if (!canonicalActiveOrigin || canonicalActiveOrigin !== parsedTarget.targetOrigin) {
      return Response.json(
        { error: 'Target Jellyfin server origin does not match the selected Jellyfin server.' },
        { status: 403 },
      );
    }
  }

  let configuredBasePathname: string | null = null;
  if (options.getActiveServerBasePath) {
    configuredBasePathname = options.getActiveServerBasePath(parsedTarget.targetOrigin);
    if (
      configuredBasePathname === null
      || !isPathnameWithinBase(parsedTarget.canonicalPathname, configuredBasePathname)
    ) {
      return Response.json(
        { error: 'Target Jellyfin request path is outside the selected server base path.' },
        { status: 403 },
      );
    }
  }

  const forwardedHeaders = new Headers();
  if (options.requireActiveAuth) {
    for (const headerName of NON_CREDENTIAL_FORWARDED_HEADERS) {
      const value = request.headers.get(headerName);
      if (value && !hasControlChars(value)) {
        forwardedHeaders.set(headerName, value);
      }
    }
    stripQueryCredentials(parsedTarget.targetUrl);

    const activeHeaders = options.getActiveAuthHeaders?.(parsedTarget.targetOrigin) ?? null;
    if (!activeHeaders) {
      return Response.json(
        {
          error:
            'No active Jellyfin credentials are available for this origin. Connect to your Jellyfin server first.',
        },
        { status: 401 },
      );
    }

    let injectedAuthHeader = false;
    for (const [key, value] of Object.entries(activeHeaders)) {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (trimmed && !hasControlChars(trimmed)) {
        forwardedHeaders.set(key, trimmed);
        const lower = key.toLowerCase();
        if (lower === 'authorization' || lower === 'x-emby-token') {
          injectedAuthHeader = true;
        }
      }
    }
    if (!injectedAuthHeader) {
      return Response.json(
        { error: 'Active Jellyfin credentials are missing or invalid. Reconnect to your server.' },
        { status: 401 },
      );
    }
  } else {
    for (const headerName of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(headerName);
      if (value && !hasControlChars(value)) {
        forwardedHeaders.set(headerName, value);
      }
    }

    const hasExplicitAuth =
      forwardedHeaders.has('authorization')
      || forwardedHeaders.has('x-emby-authorization')
      || forwardedHeaders.has('x-emby-token')
      || forwardedHeaders.has('x-mediabrowser-token');
    if (!hasExplicitAuth && options.getActiveAuthHeaders) {
      const activeHeaders = options.getActiveAuthHeaders(parsedTarget.targetOrigin);
      if (activeHeaders) {
        for (const [key, value] of Object.entries(activeHeaders)) {
          if (value && !hasControlChars(value)) {
            forwardedHeaders.set(key, value);
          }
        }
      }
    }
  }

  // Request unencoded upstream bytes so Content-Length and Content-Range stay exact for 200/206 media streams.
  forwardedHeaders.set('accept-encoding', 'identity');

  const signals: AbortSignal[] = [request.signal];
  if (options.signal) {
    signals.push(options.signal);
  }
  if (options.timeoutMs && options.timeoutMs > 0) {
    signals.push(AbortSignal.timeout(options.timeoutMs));
  }
  const combinedSignal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      upstream = await fetchImpl(currentUrl, {
        headers: forwardedHeaders,
        method: currentMethod,
        ...(currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD'
          ? { body: currentBody }
          : {}),
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (!REDIRECT_STATUSES.has(upstream.status)) {
        break;
      }

      const locationHeader = upstream.headers.get('location');
      void upstream.body?.cancel().catch(() => undefined);

      if (!locationHeader || hop === MAX_REDIRECT_HOPS) {
        return Response.json(
          { error: 'Upstream Jellyfin server returned an invalid or excessive redirect.' },
          { status: 502 },
        );
      }

      let nextUrl: URL;
      try {
        nextUrl = new URL(locationHeader, currentUrl);
        validateJellyfinServerOrigin(nextUrl.origin);
        const canonicalNextSegments = parseCanonicalPathSegments(nextUrl.pathname);
        nextUrl.pathname = buildCanonicalPathname(canonicalNextSegments);
      } catch (error) {
        const status = error instanceof JellyfinProxyValidationError ? error.statusCode : 403;
        return Response.json(
          { error: 'Upstream redirect target was blocked by security policy.' },
          { status },
        );
      }

      if (!options.allowlist.isAllowed(nextUrl.origin)) {
        return Response.json(
          { error: 'Upstream redirect to an unconfigured server origin is forbidden.' },
          { status: 403 },
        );
      }

      if (
        upstream.status === 303
        || ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        forwardedHeaders.delete('content-type');
      }

      if (nextUrl.origin !== currentUrl.origin) {
        if (upstream.status === 307 || upstream.status === 308) {
          return Response.json(
            {
              error:
                currentBody !== undefined
                  ? 'Upstream cross-origin redirect with request body is forbidden.'
                  : 'Upstream cross-origin 307/308 redirect is forbidden.',
            },
            { status: 403 },
          );
        }
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
        stripQueryCredentials(nextUrl);
      } else if (
        configuredBasePathname !== null
        && nextUrl.origin === parsedTarget.targetOrigin
        && !isPathnameWithinBase(nextUrl.pathname, configuredBasePathname)
      ) {
        return Response.json(
          { error: 'Upstream redirect escaped the selected Jellyfin server base path.' },
          { status: 403 },
        );
      }

      currentUrl = nextUrl;
    }
  } catch (error) {
    if (combinedSignal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return Response.json(
      {
        error:
          error instanceof Error
            ? `Unable to reach Jellyfin server: ${error.message}`
            : 'Unable to reach Jellyfin server.',
      },
      { status: 502 },
    );
  }

  if (!upstream) {
    return Response.json({ error: 'No response from Jellyfin server.' }, { status: 502 });
  }

  const hadContentEncoding = upstream.headers.has('content-encoding');
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith('access-control-')) {
      return;
    }
    if (hadContentEncoding && (lower === 'content-encoding' || lower === 'content-length')) {
      return;
    }
    responseHeaders.set(key, value);
  });

  responseHeaders.set('x-content-type-options', 'nosniff');
  if (!isMediaContentType(responseHeaders.get('content-type'))) {
    responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");
  }

  const statusWithoutBody =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;

  return new Response(statusWithoutBody ? null : upstream.body, {
    headers: responseHeaders,
    status: upstream.status,
  });
}

export async function probeJellyfinServer(options: {
  readonly serverUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<ProbedJellyfinServer> {
  const serverUrl = normalizeJellyfinServerUrl(options.serverUrl);
  const serverOrigin = new URL(serverUrl).origin;
  const serverBasePathname = new URL(serverUrl).pathname;
  const ephemeralAllowlist = new JellyfinServerOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeJellyfinProxyBaseUrl(serverUrl, INTERNAL_JELLYFIN_COMPANION_ORIGIN);

  const resp = await handleJellyfinProxyRequest(
    new Request(`${proxyBase}/System/Info/Public`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        origin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
      },
    }),
    {
      allowlist: ephemeralAllowlist,
      fetchImpl: options.fetchImpl,
      getActiveServerBasePath: (origin) => (origin === serverOrigin ? serverBasePathname : null),
      getActiveServerOrigin: () => serverOrigin,
      rendererOrigin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
      timeoutMs: options.timeoutMs ?? 15_000,
    },
  );

  if (!resp.ok) {
    const detail = await readErrorSummary(resp);
    throw new JellyfinProxyValidationError(
      detail || `Unable to reach Jellyfin server (HTTP ${resp.status}).`,
      resp.status,
    );
  }

  const data = (await safeReadJson(resp)) as {
    Id?: unknown;
    ServerName?: unknown;
    Version?: unknown;
    ProductName?: unknown;
    LocalAddress?: unknown;
    StartupWizardCompleted?: unknown;
  } | null;

  if (!data || typeof data.ServerName !== 'string' || typeof data.Version !== 'string') {
    throw new JellyfinProxyValidationError(
      'The target server did not return a valid Jellyfin /System/Info/Public payload.',
      502,
    );
  }

  return {
    serverUrl,
    serverOrigin,
    info: {
      Id: typeof data.Id === 'string' ? data.Id : '',
      ServerName: data.ServerName,
      Version: data.Version,
      ...(typeof data.ProductName === 'string' ? { ProductName: data.ProductName } : {}),
      ...(typeof data.LocalAddress === 'string' ? { LocalAddress: data.LocalAddress } : {}),
      ...(typeof data.StartupWizardCompleted === 'boolean'
        ? { StartupWizardCompleted: data.StartupWizardCompleted }
        : {}),
    },
  };
}

export async function authenticateJellyfinServer(options: {
  readonly serverUrl: string;
  readonly authMode: JellyfinAuthMode;
  readonly username?: string;
  readonly password?: string;
  readonly apiKey?: string;
  readonly preferredUsername?: string;
  readonly deviceId?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<Omit<JellyfinConnectionProfile, 'sessionOnly'>> {
  const probed = await probeJellyfinServer({
    serverUrl: options.serverUrl,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });
  const serverBasePathname = new URL(probed.serverUrl).pathname;
  const ephemeralAllowlist = new JellyfinServerOriginAllowlist(null, [probed.serverOrigin]);
  const proxyBase = encodeJellyfinProxyBaseUrl(
    probed.serverUrl,
    INTERNAL_JELLYFIN_COMPANION_ORIGIN,
  );
  const deviceId =
    typeof options.deviceId === 'string' && options.deviceId.trim() && !hasControlChars(options.deviceId.trim())
      ? options.deviceId.trim()
      : `nimi-jf-${randomUUID()}`;

  if (options.authMode === 'credentials') {
    const cleanUser = typeof options.username === 'string' ? options.username.trim() : '';
    const rawPassword = typeof options.password === 'string' ? options.password : '';
    if (!cleanUser || hasControlChars(cleanUser)) {
      throw new JellyfinProxyValidationError('Enter your Jellyfin username.');
    }

    const resp = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/Users/AuthenticateByName`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          authorization: buildJellyfinAuthorizationHeader({ deviceId }),
          'content-type': 'application/json',
          origin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
        },
        body: JSON.stringify({
          Username: cleanUser,
          Pw: rawPassword,
        }),
      }),
      {
        allowlist: ephemeralAllowlist,
        fetchImpl: options.fetchImpl,
        getActiveServerBasePath: (origin) =>
          origin === probed.serverOrigin ? serverBasePathname : null,
        getActiveServerOrigin: () => probed.serverOrigin,
        rendererOrigin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
        timeoutMs: options.timeoutMs ?? 15_000,
      },
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new JellyfinProxyValidationError('Invalid Jellyfin username or password.', resp.status);
    }
    if (!resp.ok) {
      const detail = await readErrorSummary(resp);
      throw new JellyfinProxyValidationError(
        detail || `Jellyfin authentication failed (HTTP ${resp.status}).`,
        resp.status,
      );
    }

    const data = (await safeReadJson(resp)) as {
      AccessToken?: unknown;
      ServerId?: unknown;
      User?: { Id?: unknown; Name?: unknown };
    } | null;

    if (
      !data
      || typeof data.AccessToken !== 'string'
      || !data.AccessToken.trim()
      || typeof data.User?.Id !== 'string'
      || !data.User.Id.trim()
    ) {
      throw new JellyfinProxyValidationError(
        'Jellyfin server returned an incomplete authentication response.',
        502,
      );
    }

    return validateConnectionProfileInput({
      serverUrl: probed.serverUrl,
      serverOrigin: probed.serverOrigin,
      serverName: probed.info.ServerName,
      serverId: typeof data.ServerId === 'string' && data.ServerId.trim() ? data.ServerId : probed.info.Id,
      serverVersion: probed.info.Version,
      authMode: 'credentials',
      userId: data.User.Id,
      username: typeof data.User.Name === 'string' && data.User.Name.trim() ? data.User.Name : cleanUser,
      accessToken: data.AccessToken,
      deviceId,
      connectedAt: new Date().toISOString(),
    });
  }

  const cleanKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
  if (!cleanKey || hasControlChars(cleanKey)) {
    throw new JellyfinProxyValidationError('Enter a valid Jellyfin API key.');
  }

  const resp = await handleJellyfinProxyRequest(
    new Request(`${proxyBase}/Users`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: buildJellyfinAuthorizationHeader({ deviceId, token: cleanKey }),
        origin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
        'x-emby-token': cleanKey,
      },
    }),
    {
      allowlist: ephemeralAllowlist,
      fetchImpl: options.fetchImpl,
      getActiveServerBasePath: (origin) =>
        origin === probed.serverOrigin ? serverBasePathname : null,
      getActiveServerOrigin: () => probed.serverOrigin,
      rendererOrigin: INTERNAL_JELLYFIN_COMPANION_ORIGIN,
      timeoutMs: options.timeoutMs ?? 15_000,
    },
  );

  if (resp.status === 401 || resp.status === 403) {
    throw new JellyfinProxyValidationError('Jellyfin API key was rejected by the server.', resp.status);
  }
  if (!resp.ok) {
    const detail = await readErrorSummary(resp);
    throw new JellyfinProxyValidationError(
      detail || `Unable to verify Jellyfin API key (HTTP ${resp.status}).`,
      resp.status,
    );
  }

  const users = await safeReadJson(resp);
  if (!Array.isArray(users) || users.length === 0) {
    throw new JellyfinProxyValidationError(
      'Jellyfin server returned no user profiles for this API key.',
      502,
    );
  }
  const typedUsers = users.filter(
    (u): u is { Id: string; Name?: string } =>
      Boolean(u) && typeof u === 'object' && typeof (u as { Id?: unknown }).Id === 'string',
  );
  if (typedUsers.length === 0) {
    throw new JellyfinProxyValidationError('Jellyfin server returned no valid user accounts.', 502);
  }

  const preferred =
    typeof options.preferredUsername === 'string'
      ? options.preferredUsername.trim().toLowerCase()
      : '';
  let resolvedUser = typedUsers[0]!;
  if (preferred) {
    const matched = typedUsers.find((u) => u.Name?.toLowerCase() === preferred);
    if (!matched) {
      throw new JellyfinProxyValidationError(
        `No Jellyfin user named "${options.preferredUsername?.trim()}" was found on this server.`,
        404,
      );
    }
    resolvedUser = matched;
  }

  return validateConnectionProfileInput({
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
}

export function isJellyfinProxyPathname(pathname: string): boolean {
  return pathname === JELLYFIN_PROXY_PREFIX || pathname.startsWith(`${JELLYFIN_PROXY_PREFIX}/`);
}

export function parseJellyfinProxyRequestUrl(requestUrl: URL): ParsedJellyfinProxyTarget {
  const rawHref = requestUrl.href;
  if (hasControlChars(rawHref)) {
    throw new JellyfinProxyValidationError('Proxy request URL contains control characters.');
  }

  const prefixWithSlash = `${JELLYFIN_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new JellyfinProxyValidationError('Invalid Jellyfin proxy path prefix.');
  }

  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);
  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';

  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new JellyfinProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new JellyfinProxyValidationError('Proxy target host segment is missing.');
  }

  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new JellyfinProxyValidationError(
      'Proxy target host segment has invalid percent-encoding.',
    );
  }

  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new JellyfinProxyValidationError(
      'Proxy target host segment contains forbidden characters.',
    );
  }

  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new JellyfinProxyValidationError('Proxy target host is not a valid origin.');
  }

  if (
    candidateBase.host.toLowerCase() !== decodedHost.toLowerCase()
    || candidateBase.pathname !== '/'
  ) {
    throw new JellyfinProxyValidationError(
      'Proxy target host failed canonical host verification.',
    );
  }

  const targetOrigin = validateJellyfinServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const rawRestPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPath);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new JellyfinProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl, canonicalPathSegments, canonicalPathname };
}

export function validateJellyfinServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new JellyfinProxyValidationError('Jellyfin server URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new JellyfinProxyValidationError(
      'Jellyfin server URL is empty or contains invalid characters.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new JellyfinProxyValidationError(
      'Jellyfin server URL must be a valid absolute HTTP(S) URL.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new JellyfinProxyValidationError(
      'Only http:// and https:// Jellyfin server URLs are allowed.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new JellyfinProxyValidationError('Jellyfin server URL must not embed credentials.');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new JellyfinProxyValidationError(
      `Jellyfin server host "${parsed.hostname}" is blocked by security policy.`,
      403,
    );
  }

  if (isJellyfinProxyPathname(parsed.pathname)) {
    throw new JellyfinProxyValidationError(
      'Jellyfin server URL cannot target the local proxy path.',
    );
  }

  return parsed.origin;
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  if (BLOCKED_METADATA_HOSTS.has(normalized)) {
    return true;
  }
  if (normalized.endsWith('.invalid')) {
    return true;
  }
  if (normalized.startsWith('169.254.')) {
    return true;
  }
  if (
    normalized.startsWith('[fe80:')
    || normalized.startsWith('fe80:')
    || normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

function isMediaContentType(contentType: null | string): boolean {
  if (!contentType) {
    return false;
  }
  const lower = contentType.trim().toLowerCase();
  return lower.startsWith('audio/') || lower.startsWith('image/') || lower.startsWith('video/');
}

async function safeReadJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function readErrorSummary(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { error?: unknown; Message?: unknown; title?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim().slice(0, 240);
      }
      if (typeof parsed.Message === 'string' && parsed.Message.trim()) {
        return parsed.Message.trim().slice(0, 240);
      }
      if (typeof parsed.title === 'string' && parsed.title.trim()) {
        return parsed.title.trim().slice(0, 240);
      }
    } catch {
      // Not JSON; fall back to plain text summary.
    }
    return text.slice(0, 240);
  } catch {
    return '';
  }
}
