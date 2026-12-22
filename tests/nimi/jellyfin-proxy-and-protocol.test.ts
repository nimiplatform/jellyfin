import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  authenticateByName,
  fetchContinueWatching,
  fetchItemDetail,
  fetchLibraryItems,
  fetchPublicSystemInfo,
  fetchUserViews,
  getMediaStreamUrl,
  getPrimaryImageUrl,
  reportPlaybackProgress,
  setItemPlayedState,
  verifyApiKeyAndResolveUser,
} from '../../src/core/jellyfin-api';
import {
  authenticateJellyfinServer,
  encodeJellyfinProxyBaseUrl,
  handleJellyfinProxyRequest,
  JellyfinConnectionStore,
  JellyfinServerOriginAllowlist,
  parseCanonicalPathSegments,
  parseJellyfinProxyRequestUrl,
  probeJellyfinServer,
  validateJellyfinServerOrigin,
  type JellyfinSecretCipher,
} from '../../src-electron/jellyfin-proxy';
import { startTestJellyfinServer } from './jellyfin-test-server';

const RENDERER_ORIGIN = 'https://jellyfin.invalid';

function createMockSafeStorageCipher(): JellyfinSecretCipher {
  return {
    isAvailable: () => true,
    encrypt: (plaintext) => `enc:${Buffer.from(plaintext, 'utf8').toString('base64')}`,
    decrypt: (ciphertext) => {
      if (!ciphertext.startsWith('enc:')) {
        throw new Error('Invalid ciphertext');
      }
      return Buffer.from(ciphertext.slice(4), 'base64').toString('utf8');
    },
  };
}

describe('Jellyfin scoped main-process proxy, credential protection & official REST wire protocol', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('validates Jellyfin server origins and canonical paths, blocking non-HTTP schemes, cloud metadata, credentials, traversal, and control chars', () => {
    expect(validateJellyfinServerOrigin('http://127.0.0.1:8096')).toBe('http://127.0.0.1:8096');
    expect(validateJellyfinServerOrigin('http://192.168.1.50:8096/jellyfin/')).toBe(
      'http://192.168.1.50:8096',
    );
    expect(validateJellyfinServerOrigin('https://media.example.com:8920')).toBe(
      'https://media.example.com:8920',
    );
    expect(validateJellyfinServerOrigin('http://[::1]:8096')).toBe('http://[::1]:8096');

    expect(() => validateJellyfinServerOrigin('file:///C:/Windows/win.ini')).toThrow();
    expect(() => validateJellyfinServerOrigin('ftp://192.168.1.10:21')).toThrow();
    expect(() => validateJellyfinServerOrigin('http://169.254.169.254/latest/meta-data')).toThrow(
      /blocked/i,
    );
    expect(() => validateJellyfinServerOrigin('http://[fd00:ec2::254]/latest')).toThrow(
      /blocked/i,
    );
    expect(() =>
      validateJellyfinServerOrigin('http://metadata.google.internal/computeMetadata/v1/'),
    ).toThrow(/blocked/i);
    expect(() => validateJellyfinServerOrigin('http://user:pass@127.0.0.1:8096')).toThrow(
      /credentials/i,
    );
    expect(() => validateJellyfinServerOrigin('http://127.0.0.1:8096/\u0000evil')).toThrow();
    expect(() => validateJellyfinServerOrigin('https://jellyfin.invalid/')).toThrow(/blocked/i);

    expect(parseCanonicalPathSegments('/Users/u-1/Views')).toEqual(['Users', 'u-1', 'Views']);
    expect(() => parseCanonicalPathSegments('/jellyfin/../admin')).toThrow(/traversal/i);
    expect(() => parseCanonicalPathSegments('/jellyfin/%2e%2e/admin')).toThrow(/traversal/i);
    expect(() => parseCanonicalPathSegments('/jellyfin/%2fadmin')).toThrow(/encoded/i);
    expect(() => parseCanonicalPathSegments('/jellyfin\\admin')).toThrow(/forbidden/i);
  });

  it('round-trips encoded proxy URLs including reverse-proxy subpaths and IPv6 loopback', () => {
    const encoded = encodeJellyfinProxyBaseUrl(
      'http://192.168.1.50:8096/jellyfin/',
      RENDERER_ORIGIN,
    );
    expect(encoded).toBe('https://jellyfin.invalid/_jellyfin_proxy/http/192.168.1.50:8096/jellyfin');
    expect(encodeJellyfinProxyBaseUrl(encoded, RENDERER_ORIGIN)).toBe(encoded);

    const parsed = parseJellyfinProxyRequestUrl(
      new URL(`${encoded}/Videos/movie-1/stream?static=true`),
    );
    expect(parsed.targetOrigin).toBe('http://192.168.1.50:8096');
    expect(parsed.targetUrl.href).toBe(
      'http://192.168.1.50:8096/jellyfin/Videos/movie-1/stream?static=true',
    );

    const ipv6Encoded = encodeJellyfinProxyBaseUrl('http://[::1]:8096', RENDERER_ORIGIN);
    const ipv6Parsed = parseJellyfinProxyRequestUrl(new URL(`${ipv6Encoded}/System/Info/Public`));
    expect(ipv6Parsed.targetOrigin).toBe('http://[::1]:8096');
    expect(ipv6Parsed.targetUrl.href).toBe('http://[::1]:8096/System/Info/Public');
  });

  it('exercises full Jellyfin REST wire protocol through scoped proxy with safeStorage encryption: discovery, login, Views, Items, Detail, Images, Range 206 streams, and Progress/PlayedItems write-back', async () => {
    const jfServer = await startTestJellyfinServer();
    cleanups.push(() => jfServer.close());

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jellyfin-companion-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlistPath = path.join(tempDir, 'jellyfin-companion', 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'jellyfin-companion', 'connection.json');
    const cipher = createMockSafeStorageCipher();
    const allowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const store = new JellyfinConnectionStore(connectionPath, allowlist, cipher);

    // 1. Main-process probe & auth (credentials + api-key + wrong password rejection) without mutating allowlist
    const probed = await probeJellyfinServer({ serverUrl: jfServer.origin });
    expect(probed.info.ServerName).toBe('Home NAS Cinema');
    expect(probed.info.Version).toBe('10.10.6');
    expect(allowlist.list()).toEqual([]);

    await expect(
      authenticateJellyfinServer({
        serverUrl: jfServer.origin,
        authMode: 'credentials',
        username: jfServer.username,
        password: 'wrong-password',
      }),
    ).rejects.toThrow(/Invalid Jellyfin username or password/i);

    const mainAuthProfile = await authenticateJellyfinServer({
      serverUrl: jfServer.origin,
      authMode: 'credentials',
      username: jfServer.username,
      password: jfServer.password,
      deviceId: 'test-device-main-001',
    });
    expect(mainAuthProfile.accessToken).toBe(jfServer.validToken);
    expect(mainAuthProfile.userId).toBe(jfServer.userId);
    const lastAuthHeader = jfServer.recordedAuthHeaders.at(-1) ?? '';
    expect(lastAuthHeader).toContain('Client="Nimi Jellyfin Companion"');
    expect(lastAuthHeader).toContain('Device="Nimi Desktop"');
    expect(lastAuthHeader).toContain('DeviceId="test-device-main-001"');
    expect(lastAuthHeader).toContain('Version="1.0.0"');

    const mainApiKeyProfile = await authenticateJellyfinServer({
      serverUrl: jfServer.origin,
      authMode: 'api-key',
      apiKey: jfServer.apiKey,
      preferredUsername: jfServer.username,
    });
    expect(mainApiKeyProfile.userId).toBe(jfServer.userId);
    expect(mainApiKeyProfile.authMode).toBe('api-key');

    // Also verify renderer helper functions over explicit proxyFetch
    const ephemeralAllowlist = new JellyfinServerOriginAllowlist(null, [jfServer.origin]);
    const proxyBaseUrl = encodeJellyfinProxyBaseUrl(jfServer.origin, RENDERER_ORIGIN);
    const loginProxyFetch: typeof fetch = (input, init) =>
      handleJellyfinProxyRequest(new Request(input, init), {
        allowlist: ephemeralAllowlist,
        rendererOrigin: RENDERER_ORIGIN,
      });

    const sysInfo = await fetchPublicSystemInfo(proxyBaseUrl, loginProxyFetch);
    expect(sysInfo.Id).toBe('srv-home-nas-01');
    const auth = await authenticateByName(
      proxyBaseUrl,
      { username: jfServer.username, password: jfServer.password, deviceId: 'test-device-001' },
      loginProxyFetch,
    );
    expect(auth.AccessToken).toBe(jfServer.validToken);
    const apiKeyUser = await verifyApiKeyAndResolveUser(
      proxyBaseUrl,
      { apiKey: jfServer.apiKey, deviceId: 'test-device-002' },
      loginProxyFetch,
    );
    expect(apiKeyUser.Id).toBe(jfServer.userId);

    // 2. Persist encrypted connection profile under userData/jellyfin-companion/connection.json and verify reload
    await store.save(mainAuthProfile);

    const rawDiskText = await readFile(connectionPath, 'utf8');
    expect(rawDiskText).not.toContain(jfServer.validToken);
    const rawSaved = JSON.parse(rawDiskText) as Record<string, unknown>;
    expect(rawSaved.serverOrigin).toBe(jfServer.origin);
    expect(typeof rawSaved.accessTokenEncrypted).toBe('string');
    expect('accessToken' in rawSaved).toBe(false);

    const reloadedAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const reloadedStore = new JellyfinConnectionStore(connectionPath, reloadedAllowlist, cipher);
    await reloadedStore.load();
    expect(reloadedStore.get()?.serverName).toBe('Home NAS Cinema');
    expect(reloadedStore.get()?.sessionOnly).toBe(false);
    expect(reloadedAllowlist.isAllowed(jfServer.origin)).toBe(true);
    const publicProfile = reloadedStore.getPublicProfile()!;
    expect('accessToken' in publicProfile).toBe(false);

    const proxyFetch: typeof fetch = (input, init) => {
      const req = new Request(input, init);
      return handleJellyfinProxyRequest(req, {
        allowlist: reloadedAllowlist,
        getActiveAuthHeaders: (origin) => reloadedStore.getAuthHeadersForOrigin(origin),
        getActiveServerBasePath: (origin) => reloadedStore.getBasePathnameForOrigin(origin),
        getActiveServerOrigin: () => reloadedStore.getActiveServerOrigin(),
        rendererOrigin: RENDERER_ORIGIN,
        requireActiveAuth: true,
      });
    };

    const session = {
      ...publicProfile,
      proxyBaseUrl,
    };

    // 3. GET /Users/{userId}/Views
    const views = await fetchUserViews(session, proxyFetch);
    expect(views.map((v) => v.Name)).toEqual(['Movies', 'TV Shows', 'Music']);

    // 4. GET /Users/{userId}/Items (Continue Watching, library browse, search)
    const resumeItems = await fetchContinueWatching(session, { limit: 10 }, proxyFetch);
    expect(resumeItems.map((i) => i.Id)).toEqual(['movie-arrival', 'ep-expanse-s01e02']);

    const movieBrowse = await fetchLibraryItems(session, { parentId: 'lib-movies' }, proxyFetch);
    expect(movieBrowse.TotalRecordCount).toBe(2);

    const searchResult = await fetchLibraryItems(session, { searchTerm: 'Expanse' }, proxyFetch);
    expect(searchResult.Items.map((i) => i.Id)).toEqual(['ep-expanse-s01e01', 'ep-expanse-s01e02']);

    // 5. GET /Users/{userId}/Items/{itemId}
    const detail = await fetchItemDetail(session, 'movie-arrival', proxyFetch);
    expect(detail.Name).toBe('Arrival');
    expect(detail.Chapters).toHaveLength(3);

    // 6. GET /Items/{itemId}/Images/Primary (cover art proxied without sandbox CSP blocking images)
    const imageUrl = getPrimaryImageUrl(session, 'movie-arrival', { tag: 'tag-arrival-primary' });
    const imageRes = await proxyFetch(imageUrl);
    expect(imageRes.status).toBe(200);
    expect(imageRes.headers.get('content-type')).toBe('image/png');
    expect(imageRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(imageRes.headers.get('content-security-policy')).toBeNull();
    expect(Buffer.from(await imageRes.arrayBuffer()).equals(jfServer.imagePayload)).toBe(true);

    // 7. GET /Videos/{itemId}/stream with Range header -> 206 Partial Content + automatic auth header injection
    const videoStreamUrl = getMediaStreamUrl(session, detail);
    const rangeRes = await proxyFetch(videoStreamUrl, {
      headers: { range: 'bytes=12-35' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('accept-ranges')).toBe('bytes');
    expect(rangeRes.headers.get('content-range')).toBe(
      `bytes 12-35/${jfServer.videoPayload.length}`,
    );
    expect(rangeRes.headers.get('content-length')).toBe('24');
    expect(rangeRes.headers.get('content-type')).toBe('video/mp4');
    const rangedBytes = Buffer.from(await rangeRes.arrayBuffer());
    expect(rangedBytes.equals(jfServer.videoPayload.subarray(12, 36))).toBe(true);
    expect(jfServer.recordedStreamRequests[0]?.embyToken).toBe(jfServer.validToken);

    // Verify /Audio/{itemId}/stream Range 206 too
    const audioDetail = await fetchItemDetail(session, 'audio-time', proxyFetch);
    const audioRangeRes = await proxyFetch(getMediaStreamUrl(session, audioDetail), {
      headers: { range: 'bytes=0-15' },
    });
    expect(audioRangeRes.status).toBe(206);
    expect(audioRangeRes.headers.get('content-type')).toBe('audio/mpeg');
    expect(
      Buffer.from(await audioRangeRes.arrayBuffer()).equals(jfServer.audioPayload.subarray(0, 16)),
    ).toBe(true);

    // 8. POST /Sessions/Playing/Progress & POST /Users/{userId}/PlayedItems/{itemId} write-back
    await reportPlaybackProgress(
      session,
      {
        itemId: 'movie-arrival',
        mediaSourceId: 'ms-arrival',
        positionSeconds: 3600,
        isPaused: true,
        eventName: 'pause',
      },
      proxyFetch,
    );
    expect(jfServer.recordedProgressReports).toHaveLength(1);
    expect(jfServer.recordedProgressReports[0]?.PositionTicks).toBe(36_000_000_000);

    const updatedAfterProgress = await fetchItemDetail(session, 'movie-arrival', proxyFetch);
    expect(updatedAfterProgress.UserData?.PlaybackPositionTicks).toBe(36_000_000_000);

    await setItemPlayedState(session, 'movie-arrival', true, proxyFetch);
    const updatedAfterPlayed = await fetchItemDetail(session, 'movie-arrival', proxyFetch);
    expect(updatedAfterPlayed.UserData?.Played).toBe(true);

    // 9. Disconnect revokes allowlist and removes connection.json
    await reloadedStore.clear();
    expect(reloadedAllowlist.isAllowed(jfServer.origin)).toBe(false);
    expect(reloadedStore.getActiveServerOrigin()).toBeNull();
    expect(reloadedStore.getAuthHeadersForOrigin(jfServer.origin)).toBeNull();
    const afterDisconnectRes = await proxyFetch(`${proxyBaseUrl}/System/Info/Public`);
    expect(afterDisconnectRes.status).toBe(403);
  });

  it('fails closed to session-only memory when safeStorage is unavailable (zero plaintext disk write) and purges legacy plaintext tokens on migration/load/corruption', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jellyfin-safestorage-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'jellyfin-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connectionPath = path.join(companionDir, 'connection.json');

    const unavailableCipher: JellyfinSecretCipher = {
      isAvailable: () => false,
      encrypt: () => {
        throw new Error('safeStorage unavailable');
      },
      decrypt: () => {
        throw new Error('safeStorage unavailable');
      },
    };

    // 1. Pre-seed legacy plaintext connection.json and stale allowlist; saving when safeStorage unavailable MUST purge legacy plaintext and write ZERO secret bytes
    await mkdir(companionDir, { recursive: true });
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:8096',
        serverOrigin: 'http://127.0.0.1:8096',
        serverName: 'Old NAS',
        serverId: 'srv-old',
        serverVersion: '10.9.0',
        authMode: 'credentials',
        userId: 'u-old',
        username: 'old-user',
        accessToken: 'stale-plaintext-jellyfin-token-must-be-wiped',
        deviceId: 'dev-old',
        connectedAt: '2026-01-01T00:00:00Z',
      }),
      'utf8',
    );
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:8096'] }),
      'utf8',
    );

    const allowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    await allowlist.load();
    const store = new JellyfinConnectionStore(connectionPath, allowlist, unavailableCipher);

    const saved = await store.save({
      serverUrl: 'http://127.0.0.1:8097',
      serverName: 'Session Only NAS',
      serverId: 'srv-session',
      serverVersion: '10.10.6',
      authMode: 'credentials',
      userId: 'u-session',
      username: 'alex',
      accessToken: 'session-only-secret-token-xyz',
      deviceId: 'dev-session-1',
    });

    // Token works in memory for current session
    expect(saved.sessionOnly).toBe(true);
    expect(store.getPublicProfile()?.sessionOnly).toBe(true);
    expect(allowlist.isAllowed('http://127.0.0.1:8097')).toBe(true);
    expect(allowlist.isAllowed('http://127.0.0.1:8096')).toBe(false);
    expect(store.getAuthHeadersForOrigin('http://127.0.0.1:8097')?.['x-emby-token']).toBe(
      'session-only-secret-token-xyz',
    );

    // Disk MUST NOT contain either the new secret or legacy plaintext secret, and disk allowlist is cleared
    const diskAfterSave = await readFile(connectionPath, 'utf8');
    expect(diskAfterSave).not.toContain('session-only-secret-token-xyz');
    expect(diskAfterSave).not.toContain('stale-plaintext-jellyfin-token-must-be-wiped');
    const parsedAfterSave = JSON.parse(diskAfterSave) as Record<string, unknown>;
    expect('accessToken' in parsedAfterSave).toBe(false);
    expect('accessTokenEncrypted' in parsedAfterSave).toBe(false);

    const diskAllowlistAfterSessionSave = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(diskAllowlistAfterSessionSave.origins).toEqual([]);

    // Next launch requires reconnect with session-only hint and empty allowlist
    const nextAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    await nextAllowlist.load();
    expect(nextAllowlist.list()).toEqual([]);
    const nextStore = new JellyfinConnectionStore(connectionPath, nextAllowlist, unavailableCipher);
    expect(await nextStore.load()).toBeNull();
    expect(nextStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:8097',
      username: 'alex',
      authMode: 'credentials',
      reason: 'session-only-reconnect',
    });

    // 2. Legacy plaintext accessToken on disk is REFUSED & PURGED on load() even when safeStorage IS available
    const availableCipher = createMockSafeStorageCipher();
    await writeFile(
      connectionPath,
      JSON.stringify({
        serverUrl: 'http://127.0.0.1:8096',
        serverOrigin: 'http://127.0.0.1:8096',
        serverName: 'Legacy NAS',
        serverId: 'srv-legacy',
        serverVersion: '10.10.0',
        authMode: 'api-key',
        userId: 'u-legacy',
        username: 'legacy-admin',
        accessToken: 'legacy-plaintext-secret-999',
        deviceId: 'dev-legacy',
      }),
      'utf8',
    );
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:8096'] }),
      'utf8',
    );

    const legacyAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    await legacyAllowlist.load();
    const legacyStore = new JellyfinConnectionStore(connectionPath, legacyAllowlist, availableCipher);
    expect(await legacyStore.load()).toBeNull();
    expect(legacyStore.get()).toBeNull();
    expect(legacyAllowlist.list()).toEqual([]);
    expect(legacyStore.getReconnectHint()).toEqual({
      serverUrl: 'http://127.0.0.1:8096',
      username: 'legacy-admin',
      authMode: 'api-key',
      reason: 'legacy-plaintext-purged',
    });

    const purgedDiskText = await readFile(connectionPath, 'utf8');
    expect(purgedDiskText).not.toContain('legacy-plaintext-secret-999');
    expect('accessToken' in (JSON.parse(purgedDiskText) as Record<string, unknown>)).toBe(false);
    const purgedAllowlistDisk = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(purgedAllowlistDisk.origins).toEqual([]);

    // 3. Encrypted connection when safeStorage becomes unavailable -> fails closed with encryption-unavailable hint & clears allowlist
    await legacyStore.save({
      serverUrl: 'http://127.0.0.1:8096',
      serverName: 'Encrypted NAS',
      userId: 'u-enc',
      username: 'enc-user',
      accessToken: 'real-encrypted-secret',
      deviceId: 'dev-enc',
    });
    const lockedAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    await lockedAllowlist.load();
    expect(lockedAllowlist.isAllowed('http://127.0.0.1:8096')).toBe(true);
    const lockedStore = new JellyfinConnectionStore(connectionPath, lockedAllowlist, unavailableCipher);
    expect(await lockedStore.load()).toBeNull();
    expect(lockedAllowlist.list()).toEqual([]);
    expect(lockedStore.getReconnectHint()?.reason).toBe('encryption-unavailable');

    // 4. Corrupted connection.json containing plaintext accessToken -> deleted on load & stale allowlist cleared
    await writeFile(
      allowlistPath,
      JSON.stringify({ origins: ['http://127.0.0.1:8096'] }),
      'utf8',
    );
    await writeFile(connectionPath, '{"accessToken": "corrupted-secret", broken', 'utf8');
    const corruptAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    await corruptAllowlist.load();
    expect(corruptAllowlist.isAllowed('http://127.0.0.1:8096')).toBe(true);
    const corruptStore = new JellyfinConnectionStore(connectionPath, corruptAllowlist, availableCipher);
    expect(await corruptStore.load()).toBeNull();
    expect(corruptAllowlist.list()).toEqual([]);
    await expect(readFile(connectionPath, 'utf8')).rejects.toThrow();
    const clearedAllowlistDisk = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(clearedAllowlistDisk.origins).toEqual([]);
  });

  it('enforces selected-server origin binding, subpath scoping, client credential stripping, and server-switch / logout cleanup', async () => {
    const serverA = await startTestJellyfinServer();
    cleanups.push(() => serverA.close());

    let serverBHits = 0;
    let lastServerBHeaders: http.IncomingHttpHeaders = {};
    let lastServerBUrl = '';
    const serverB = http.createServer((req, res) => {
      serverBHits += 1;
      lastServerBHeaders = req.headers;
      lastServerBUrl = req.url || '';
      if (req.url?.startsWith('/jellyfin/System/Info/Public')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Id: 'srv-b', ServerName: 'Subpath Jellyfin', Version: '10.10.6' }));
        return;
      }
      if (req.url?.startsWith('/jellyfin/Users/u-b/Views')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Items: [], TotalRecordCount: 0 }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => serverB.close(() => resolve())));
    const serverBOrigin = `http://127.0.0.1:${(serverB.address() as { port: number }).port}`;
    const serverBSubpathUrl = `${serverBOrigin}/jellyfin`;

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jellyfin-origin-binding-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlist = new JellyfinServerOriginAllowlist(
      path.join(tempDir, 'proxy-allowlist.json'),
    );
    const store = new JellyfinConnectionStore(
      path.join(tempDir, 'connection.json'),
      allowlist,
      createMockSafeStorageCipher(),
    );

    // Connect to Server A
    await store.save({
      serverUrl: serverA.origin,
      serverName: 'Server A',
      userId: serverA.userId,
      username: serverA.username,
      accessToken: serverA.validToken,
      deviceId: 'dev-a',
    });

    const hardenedProxy = (request: Request) =>
      handleJellyfinProxyRequest(request, {
        allowlist,
        getActiveAuthHeaders: (origin) => store.getAuthHeadersForOrigin(origin),
        getActiveServerBasePath: (origin) => store.getBasePathnameForOrigin(origin),
        getActiveServerOrigin: () => store.getActiveServerOrigin(),
        rendererOrigin: RENDERER_ORIGIN,
        requireActiveAuth: true,
      });

    // 1. Probing Server B must NOT add Server B to active allowlist or disturb Server A
    const probedB = await probeJellyfinServer({ serverUrl: serverBSubpathUrl });
    expect(probedB.info.ServerName).toBe('Subpath Jellyfin');
    expect(allowlist.list()).toEqual([serverA.origin]);
    serverBHits = 0;

    // 2. Origin-mismatch rejection: even if allowlist temporarily contained both origins, getActiveServerOrigin blocks Server B with 403 and 0 hits
    const multiAllowlist = new JellyfinServerOriginAllowlist(null, [serverA.origin, serverBOrigin]);
    const mismatchRes = await handleJellyfinProxyRequest(
      new Request(`${encodeJellyfinProxyBaseUrl(serverBSubpathUrl, RENDERER_ORIGIN)}/Users/u-b/Views`),
      {
        allowlist: multiAllowlist,
        getActiveAuthHeaders: (origin) => store.getAuthHeadersForOrigin(origin),
        getActiveServerBasePath: (origin) => store.getBasePathnameForOrigin(origin),
        getActiveServerOrigin: () => store.getActiveServerOrigin(),
        rendererOrigin: RENDERER_ORIGIN,
        requireActiveAuth: true,
      },
    );
    expect(mismatchRes.status).toBe(403);
    expect(serverBHits).toBe(0);

    // 3. Switch to Server B (with subpath /jellyfin): Server A allowlist & cached tokens are immediately cleared!
    await store.save({
      serverUrl: serverBSubpathUrl,
      serverName: 'Subpath Jellyfin',
      userId: 'u-b',
      username: 'user-b',
      accessToken: 'server-b-real-token',
      deviceId: 'dev-b',
    });
    expect(allowlist.list()).toEqual([serverBOrigin]);
    expect(allowlist.isAllowed(serverA.origin)).toBe(false);
    expect(store.getAuthHeadersForOrigin(serverA.origin)).toBeNull();

    const hitsBeforeServerACall = serverA.requestCount();
    const staleServerARes = await hardenedProxy(
      new Request(`${encodeJellyfinProxyBaseUrl(serverA.origin, RENDERER_ORIGIN)}/Users/${serverA.userId}/Views`),
    );
    expect(staleServerARes.status).toBe(403);
    expect(serverA.requestCount()).toBe(hitsBeforeServerACall);

    // 4. Subpath enforcement: requests outside /jellyfin fail closed with 403 (0 hits on Server B)
    const outsideBaseRes = await hardenedProxy(
      new Request(`${encodeJellyfinProxyBaseUrl(serverBOrigin, RENDERER_ORIGIN)}/other-service/secret`),
    );
    expect(outsideBaseRes.status).toBe(403);
    expect(serverBHits).toBe(0);

    // 5. Client-supplied credential headers & query params are stripped; ONLY main-process auth headers reach Server B
    const validServerBRes = await hardenedProxy(
      new Request(
        `${encodeJellyfinProxyBaseUrl(serverBSubpathUrl, RENDERER_ORIGIN)}/Users/u-b/Views?api_key=forged&token=forged2&static=true`,
        {
          headers: {
            authorization: 'MediaBrowser Token="forged-client-token"',
            cookie: 'session=forged-cookie',
            'x-emby-authorization': 'MediaBrowser Token="forged-emby"',
            'x-emby-token': 'forged-token',
            'x-mediabrowser-token': 'forged-mb',
          },
        },
      ),
    );
    expect(validServerBRes.status).toBe(200);
    expect(serverBHits).toBe(1);
    expect(lastServerBHeaders.cookie).toBeUndefined();
    expect(lastServerBHeaders['x-emby-authorization']).toBeUndefined();
    expect(lastServerBHeaders['x-mediabrowser-token']).toBeUndefined();
    expect(lastServerBHeaders['x-emby-token']).toBe('server-b-real-token');
    expect(lastServerBHeaders.authorization).toContain('Token="server-b-real-token"');
    expect(lastServerBUrl).toBe('/jellyfin/Users/u-b/Views?static=true');

    // 6. Logout/disconnect clears allowlist & cached tokens -> Server B blocked with 403 and 0 hits
    await store.clear();
    expect(allowlist.list()).toEqual([]);
    expect(store.getAuthHeadersForOrigin(serverBOrigin)).toBeNull();
    const afterLogoutRes = await hardenedProxy(
      new Request(`${encodeJellyfinProxyBaseUrl(serverBSubpathUrl, RENDERER_ORIGIN)}/Users/u-b/Views`),
    );
    expect(afterLogoutRes.status).toBe(403);
    expect(serverBHits).toBe(1);
  });

  it('rejects arbitrary unconfigured origins, cross-site requests, and SSRF redirects with 403', async () => {
    const allowlist = new JellyfinServerOriginAllowlist(null, ['http://127.0.0.1:8096']);

    const unconfiguredRes = await handleJellyfinProxyRequest(
      new Request('https://jellyfin.invalid/_jellyfin_proxy/http/127.0.0.1:9999/System/Info/Public'),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(unconfiguredRes.status).toBe(403);

    const crossSiteRes = await handleJellyfinProxyRequest(
      new Request('https://jellyfin.invalid/_jellyfin_proxy/http/127.0.0.1:8096/System/Info/Public', {
        headers: {
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(crossSiteRes.status).toBe(403);

    // Upstream redirect to cloud metadata & unconfigured host must fail closed with 403
    const redirector = http.createServer((req, res) => {
      if (req.url === '/to-metadata') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
        return;
      }
      if (req.url === '/to-unconfigured') {
        res.writeHead(302, { Location: 'http://127.0.0.1:65432/secret' });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => redirector.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => redirector.close(() => resolve())));
    const port = (redirector.address() as { port: number }).port;
    const redirOrigin = `http://127.0.0.1:${port}`;
    const localAllowlist = new JellyfinServerOriginAllowlist(null, [redirOrigin]);
    const proxyBase = encodeJellyfinProxyBaseUrl(redirOrigin, RENDERER_ORIGIN);

    const metaRes = await handleJellyfinProxyRequest(new Request(`${proxyBase}/to-metadata`), {
      allowlist: localAllowlist,
      rendererOrigin: RENDERER_ORIGIN,
    });
    expect(metaRes.status).toBe(403);

    const unconfRedirRes = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/to-unconfigured`),
      { allowlist: localAllowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(unconfRedirRes.status).toBe(403);
  });

  it('fails closed (403, 0 credential bytes forwarded) on cross-origin 307/308 redirects carrying bodies/mutating methods and strips ALL credential headers AND query params on bodyless cross-origin redirects', async () => {
    let targetHitCount = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetBody = '';
    let lastTargetUrl = '';
    let seenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      lastTargetUrl = req.url || '';
      seenHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
        'x-api-key': req.headers['x-api-key'] as string | undefined,
        'x-emby-authorization': req.headers['x-emby-authorization'] as string | undefined,
        'x-emby-token': req.headers['x-emby-token'] as string | undefined,
        'x-mediabrowser-token': req.headers['x-mediabrowser-token'] as string | undefined,
      };
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        lastTargetBody = Buffer.concat(chunks).toString('utf8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => targetServer.close(() => resolve())));
    const targetPort = (targetServer.address() as { port: number }).port;
    const targetOrigin = `http://127.0.0.1:${targetPort}`;

    const sourceServer = http.createServer((req, res) => {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      if (parsed.pathname === '/redirect-307') {
        res.writeHead(307, { Location: `${targetOrigin}/Users/AuthenticateByName` });
        res.end();
        return;
      }
      if (parsed.pathname === '/redirect-308') {
        res.writeHead(308, { Location: `${targetOrigin}/Users/AuthenticateByName` });
        res.end();
        return;
      }
      if (parsed.pathname === '/redirect-302-get') {
        res.writeHead(302, {
          Location: `${targetOrigin}/System/Info/Public?static=true&api_key=leaked-key&API_KEY=leaked-upper&token=leaked-tok&access_token=leaked-access&x-emby-token=leaked-emby&pw=leaked-pw&fillWidth=420`,
        });
        res.end();
        return;
      }
      if (parsed.pathname === '/redirect-303-post') {
        res.writeHead(303, {
          Location: `${targetOrigin}/System/Info/Public?token=leaked-303&safe=1`,
        });
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => sourceServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => sourceServer.close(() => resolve())));
    const sourcePort = (sourceServer.address() as { port: number }).port;
    const sourceOrigin = `http://127.0.0.1:${sourcePort}`;

    const allowlist = new JellyfinServerOriginAllowlist(null, [sourceOrigin, targetOrigin]);
    const proxyBase = encodeJellyfinProxyBaseUrl(sourceOrigin, RENDERER_ORIGIN);

    // 1. Cross-origin 307 POST carrying login credentials -> 403, 0 hits on targetServer
    const res307 = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-307`, {
        method: 'POST',
        headers: {
          authorization: 'MediaBrowser Token="secret-a"',
          'content-type': 'application/json',
          cookie: 'session=secret-cookie',
          origin: RENDERER_ORIGIN,
          'x-emby-token': 'secret-b',
          'x-mediabrowser-token': 'secret-c',
        },
        body: JSON.stringify({ Username: 'alex', Pw: 'top-secret-password' }),
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res307.status).toBe(403);
    expect(((await res307.json()) as { error: string }).error).toBe(
      'Upstream cross-origin redirect with request body is forbidden.',
    );
    expect(targetHitCount).toBe(0);

    // 2. Cross-origin 308 POST carrying login credentials -> 403, 0 hits on targetServer
    const res308 = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-308`, {
        method: 'POST',
        headers: {
          authorization: 'MediaBrowser Token="secret-a"',
          'content-type': 'application/json',
          origin: RENDERER_ORIGIN,
        },
        body: JSON.stringify({ Username: 'alex', Pw: 'top-secret-password' }),
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res308.status).toBe(403);
    expect(targetHitCount).toBe(0);

    // 2b. Cross-origin 307 DELETE (mutating method even without body) -> 403, 0 hits on targetServer
    const res307Delete = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-307`, {
        method: 'DELETE',
        headers: { origin: RENDERER_ORIGIN },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res307Delete.status).toBe(403);
    expect(targetHitCount).toBe(0);

    // 2c. Cross-origin 307/308 on GET and HEAD (credentialed & uncredentialed) -> 403, 0 hits on targetServer
    const res307GetCreds = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-307`, {
        method: 'GET',
        headers: {
          authorization: 'MediaBrowser Token="secret-get-307"',
          origin: RENDERER_ORIGIN,
          'x-emby-token': 'secret-get-307',
        },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res307GetCreds.status).toBe(403);
    expect(((await res307GetCreds.json()) as { error: string }).error).toBe(
      'Upstream cross-origin 307/308 redirect is forbidden.',
    );
    expect(targetHitCount).toBe(0);

    const res308GetInjected = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-308`, {
        method: 'GET',
        headers: { origin: RENDERER_ORIGIN },
      }),
      {
        allowlist,
        getActiveAuthHeaders: (origin) =>
          origin === sourceOrigin
            ? {
                authorization: 'MediaBrowser Token="injected-get-308"',
                'x-emby-token': 'injected-get-308',
              }
            : null,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(res308GetInjected.status).toBe(403);
    expect(targetHitCount).toBe(0);

    const res307Head = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-307`, {
        method: 'HEAD',
        headers: {
          authorization: 'MediaBrowser Token="secret-head-307"',
          origin: RENDERER_ORIGIN,
        },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res307Head.status).toBe(403);
    expect(targetHitCount).toBe(0);

    const res308GetNoCreds = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-308`, {
        method: 'GET',
        headers: { origin: RENDERER_ORIGIN },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res308GetNoCreds.status).toBe(403);
    expect(targetHitCount).toBe(0);

    // 3. Bodyless cross-origin 302 GET -> allowed across allowlisted origins, ALL credential headers & query params stripped!
    const res302 = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-302-get?api_key=orig-secret&token=orig-tok`, {
        method: 'GET',
        headers: {
          authorization: 'MediaBrowser Token="secret-a"',
          cookie: 'session=secret-cookie',
          'x-api-key': 'secret-xapi',
          'x-emby-authorization': 'MediaBrowser Token="secret-d"',
          'x-emby-token': 'secret-b',
          'x-mediabrowser-token': 'secret-c',
        },
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res302.status).toBe(200);
    expect(targetHitCount).toBe(1);
    expect(lastTargetMethod).toBe('GET');
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
    expect(seenHeaders['x-api-key']).toBeUndefined();
    expect(seenHeaders['x-emby-authorization']).toBeUndefined();
    expect(seenHeaders['x-emby-token']).toBeUndefined();
    expect(seenHeaders['x-mediabrowser-token']).toBeUndefined();
    expect(lastTargetUrl).toBe('/System/Info/Public?static=true&fillWidth=420');

    // 3b. Auto-injected session auth headers from getActiveAuthHeaders are also stripped on cross-origin 302
    const res302Injected = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-302-get`, { method: 'GET' }),
      {
        allowlist,
        getActiveAuthHeaders: (origin) =>
          origin === sourceOrigin
            ? {
                authorization: 'MediaBrowser Token="auto-injected-token"',
                'x-emby-token': 'auto-injected-token',
              }
            : null,
        rendererOrigin: RENDERER_ORIGIN,
      },
    );
    expect(res302Injected.status).toBe(200);
    expect(targetHitCount).toBe(2);
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders['x-emby-token']).toBeUndefined();
    expect(lastTargetUrl).toBe('/System/Info/Public?static=true&fillWidth=420');

    // 4. Cross-origin 303 converts POST -> bodyless GET and strips all auth headers, query creds & body
    const res303 = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-303-post`, {
        method: 'POST',
        headers: {
          authorization: 'MediaBrowser Token="secret-a"',
          'content-type': 'application/json',
          cookie: 'session=secret-cookie',
          origin: RENDERER_ORIGIN,
          'x-emby-token': 'secret-b',
          'x-mediabrowser-token': 'secret-c',
        },
        body: JSON.stringify({ Username: 'alex', Pw: 'top-secret-password' }),
      }),
      { allowlist, rendererOrigin: RENDERER_ORIGIN },
    );
    expect(res303.status).toBe(200);
    expect(targetHitCount).toBe(3);
    expect(lastTargetMethod).toBe('GET');
    expect(lastTargetBody).toBe('');
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenHeaders.cookie).toBeUndefined();
    expect(seenHeaders['x-emby-token']).toBeUndefined();
    expect(seenHeaders['x-mediabrowser-token']).toBeUndefined();
    expect(lastTargetUrl).toBe('/System/Info/Public?safe=1');
  });

  it('serializes 20 parallel store.save() calls with 0 EPERM errors and consistent final state on disk', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jellyfin-concurrent-save-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'jellyfin-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connectionPath = path.join(companionDir, 'connection.json');
    const cipher = createMockSafeStorageCipher();
    const allowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const store = new JellyfinConnectionStore(connectionPath, allowlist, cipher);

    const saves = Array.from({ length: 20 }, (_, idx) => {
      const port = 9000 + idx;
      return store.save({
        serverUrl: `http://127.0.0.1:${port}`,
        serverName: `Parallel NAS ${idx}`,
        serverId: `srv-${idx}`,
        serverVersion: '10.10.6',
        authMode: 'credentials',
        userId: `user-${idx}`,
        username: `alex-${idx}`,
        accessToken: `secret-token-${idx}`,
        deviceId: `dev-${idx}`,
      });
    });

    const settled = await Promise.allSettled(saves);
    const rejected = settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toEqual([]);
    expect(settled).toHaveLength(20);

    // Final in-memory state, allowlist, and disk payload must match the 20th FIFO save with zero leftover temp files.
    expect(store.get()?.serverOrigin).toBe('http://127.0.0.1:9019');
    expect(store.get()?.userId).toBe('user-19');
    expect(allowlist.list()).toEqual(['http://127.0.0.1:9019']);

    const rawDisk = JSON.parse(await readFile(connectionPath, 'utf8')) as Record<string, unknown>;
    expect(rawDisk.serverOrigin).toBe('http://127.0.0.1:9019');
    expect(rawDisk.userId).toBe('user-19');
    expect('accessToken' in rawDisk).toBe(false);
    expect(typeof rawDisk.accessTokenEncrypted).toBe('string');

    const diskAllowlist = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
      origins: string[];
    };
    expect(diskAllowlist.origins).toEqual(['http://127.0.0.1:9019']);

    const dirEntries = await readdir(companionDir);
    expect(dirEntries.filter((name) => name.includes('.tmp-'))).toEqual([]);

    // Reloading into a fresh store recovers the exact 20th save.
    const reloadedAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const reloadedStore = new JellyfinConnectionStore(connectionPath, reloadedAllowlist, cipher);
    const loaded = await reloadedStore.load();
    expect(loaded?.serverOrigin).toBe('http://127.0.0.1:9019');
    expect(loaded?.accessToken).toBe('secret-token-19');
    expect(reloadedAllowlist.list()).toEqual(['http://127.0.0.1:9019']);
  });

  it('serializes 30 racing store.save() + store.clear() rounds with 0 EPERM errors and 0% connection.json resurrection', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jellyfin-save-clear-race-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const companionDir = path.join(tempDir, 'jellyfin-companion');
    const allowlistPath = path.join(companionDir, 'proxy-allowlist.json');
    const connectionPath = path.join(companionDir, 'connection.json');
    const cipher = createMockSafeStorageCipher();
    const allowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const store = new JellyfinConnectionStore(connectionPath, allowlist, cipher);

    let resurrectedCount = 0;
    let errorCount = 0;

    for (let round = 0; round < 30; round += 1) {
      const savePromise = store.save({
        serverUrl: `http://127.0.0.1:${9100 + round}`,
        serverName: `Race NAS ${round}`,
        serverId: `srv-race-${round}`,
        serverVersion: '10.10.6',
        authMode: 'credentials',
        userId: `u-race-${round}`,
        username: `user-${round}`,
        accessToken: `race-token-${round}`,
        deviceId: `dev-race-${round}`,
      });
      const clearPromise = store.clear();

      const results = await Promise.allSettled([savePromise, clearPromise]);
      for (const r of results) {
        if (r.status === 'rejected') {
          errorCount += 1;
        }
      }

      expect(store.get()).toBeNull();
      expect(allowlist.list()).toEqual([]);
      if (existsSync(connectionPath)) {
        resurrectedCount += 1;
      }
      const diskAllowlist = JSON.parse(await readFile(allowlistPath, 'utf8')) as {
        origins: string[];
      };
      expect(diskAllowlist.origins).toEqual([]);
    }

    expect(errorCount).toBe(0);
    expect(resurrectedCount).toBe(0);
    expect(existsSync(connectionPath)).toBe(false);

    // Concurrent allowlist mutations (allowOrigin + syncOrigins + load + clear) also stay serialized with 0 errors.
    const allowlistOps = [
      allowlist.allowOrigin('http://127.0.0.1:9201'),
      allowlist.syncOrigins(['http://127.0.0.1:9202']),
      allowlist.load(),
      allowlist.allowOrigin('http://127.0.0.1:9203'),
      allowlist.clear(),
    ];
    const allowlistResults = await Promise.allSettled(allowlistOps);
    expect(allowlistResults.filter((r) => r.status === 'rejected')).toEqual([]);
    expect(allowlist.list()).toEqual([]);
  });
});
