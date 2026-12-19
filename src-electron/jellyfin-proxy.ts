import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const JELLYFIN_PROXY_PREFIX = '/_jellyfin_proxy';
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
  'x-emby-authorization',
  'x-emby-token',
  'x-mediabrowser-token',
] as const;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  ...CREDENTIAL_REQUEST_HEADERS,
  'cache-control',
  'content-type',
  'if-modified-since',
  'if-none-match',
  'if-range',
  'range',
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

export interface JellyfinProxyHandlerOptions {
  readonly allowlist: JellyfinServerOriginAllowlist;
  readonly fetchImpl?: typeof fetch;
  readonly getActiveAuthHeaders?: (targetOrigin: string) => Record<string, string> | null;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ParsedJellyfinProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
}

export interface JellyfinConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverName: string;
  readonly serverId: string;
  readonly serverVersion: string;
  readonly authMode: 'credentials' | 'api-key';
  readonly userId: string;
  readonly username: string;
  readonly accessToken: string;
  readonly deviceId: string;
  readonly connectedAt: string;
}

export interface PublicJellyfinConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly serverName: string;
  readonly serverId: string;
  readonly serverVersion: string;
  readonly authMode: 'credentials' | 'api-key';
  readonly userId: string;
  readonly username: string;
  readonly deviceId: string;
  readonly connectedAt: string;
}

export class JellyfinProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'JellyfinProxyValidationError';
    this.statusCode = statusCode;
  }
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
  };
}

export class JellyfinServerOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: null | string;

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

  async allowOrigin(rawUrl: string): Promise<string> {
    const canonical = validateJellyfinServerOrigin(rawUrl);
    if (!this.origins.has(canonical)) {
      this.origins.add(canonical);
      await this.persist();
    }
    return canonical;
  }

  async clear(): Promise<void> {
    this.origins.clear();
    await this.persist();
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

  async load(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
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
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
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
    await this.persist();
    return this.list();
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) {
      return;
    }
    const dir = path.dirname(this.storageFilePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    await writeFile(
      this.storageFilePath,
      `${JSON.stringify({ origins: this.list() }, null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
  }
}

export class JellyfinConnectionStore {
  private current: JellyfinConnectionProfile | null = null;
  private readonly storageFilePath: null | string;
  private readonly allowlist: JellyfinServerOriginAllowlist;

  constructor(
    storageFilePath: null | string,
    allowlist: JellyfinServerOriginAllowlist,
  ) {
    this.storageFilePath = storageFilePath;
    this.allowlist = allowlist;
  }

  get(): JellyfinConnectionProfile | null {
    return this.current;
  }

  getPublicProfile(): PublicJellyfinConnectionProfile | null {
    return this.current ? toPublicConnectionProfile(this.current) : null;
  }

  getAuthHeadersForOrigin(targetOrigin: string): Record<string, string> | null {
    if (!this.current || !this.current.accessToken) {
      return null;
    }
    if (this.current.serverOrigin !== targetOrigin) {
      return null;
    }
    return {
      authorization: buildJellyfinAuthorizationHeader({
        deviceId: this.current.deviceId,
        token: this.current.accessToken,
      }),
      'x-emby-token': this.current.accessToken,
    };
  }

  async load(): Promise<JellyfinConnectionProfile | null> {
    if (!this.storageFilePath) {
      return this.current;
    }
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<JellyfinConnectionProfile> | null;
      const validated = validateConnectionProfileInput(parsed);
      this.current = validated;
      await this.allowlist.syncOrigins([validated.serverOrigin]);
      return validated;
    } catch {
      this.current = null;
      return null;
    }
  }

  async save(input: Partial<JellyfinConnectionProfile>): Promise<JellyfinConnectionProfile> {
    const validated = validateConnectionProfileInput(input);
    this.current = validated;
    await this.allowlist.syncOrigins([validated.serverOrigin]);
    if (this.storageFilePath) {
      const dir = path.dirname(this.storageFilePath);
      await mkdir(dir, { mode: 0o700, recursive: true });
      await writeFile(
        this.storageFilePath,
        `${JSON.stringify(validated, null, 2)}\n`,
        { encoding: 'utf8', mode: 0o600 },
      );
    }
    return validated;
  }

  async clear(): Promise<void> {
    this.current = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true });
    }
  }
}

export function validateConnectionProfileInput(
  input: Partial<JellyfinConnectionProfile> | null | undefined,
): JellyfinConnectionProfile {
  if (!input || typeof input !== 'object') {
    throw new JellyfinProxyValidationError('Connection profile must be an object.');
  }
  const serverUrl = normalizeJellyfinServerUrl(String(input.serverUrl ?? ''));
  const serverOrigin = validateJellyfinServerOrigin(serverUrl);
  const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
  const accessToken = typeof input.accessToken === 'string' ? input.accessToken.trim() : '';
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  const serverName = typeof input.serverName === 'string' && input.serverName.trim()
    ? input.serverName.trim().slice(0, 160)
    : new URL(serverOrigin).host;
  const serverId = typeof input.serverId === 'string' ? input.serverId.trim().slice(0, 128) : '';
  const serverVersion = typeof input.serverVersion === 'string'
    ? input.serverVersion.trim().slice(0, 64)
    : '';
  const username = typeof input.username === 'string' && input.username.trim()
    ? input.username.trim().slice(0, 120)
    : 'Jellyfin User';
  const authMode = input.authMode === 'api-key' ? 'api-key' : 'credentials';
  const connectedAt = typeof input.connectedAt === 'string' && input.connectedAt.trim()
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
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;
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

  const forwardedHeaders = new Headers();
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
        if (currentBody !== undefined) {
          return Response.json(
            { error: 'Upstream cross-origin redirect with request body is forbidden.' },
            { status: 403 },
          );
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) {
          forwardedHeaders.delete(headerName);
        }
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
  const restPath = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';

  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = restPath;
  targetUrl.search = requestUrl.search;

  if (targetUrl.origin !== targetOrigin) {
    throw new JellyfinProxyValidationError('Resolved target URL escaped target origin.');
  }

  return { targetOrigin, targetUrl };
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
