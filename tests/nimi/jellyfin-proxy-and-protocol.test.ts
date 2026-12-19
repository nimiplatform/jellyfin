import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  encodeJellyfinProxyBaseUrl,
  handleJellyfinProxyRequest,
  JellyfinConnectionStore,
  JellyfinServerOriginAllowlist,
  parseJellyfinProxyRequestUrl,
  validateJellyfinServerOrigin,
} from '../../src-electron/jellyfin-proxy';
import { startTestJellyfinServer } from './jellyfin-test-server';

const RENDERER_ORIGIN = 'https://jellyfin.invalid';

describe('Jellyfin scoped main-process proxy & official REST wire protocol', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('validates Jellyfin server origins and blocks non-HTTP schemes, cloud metadata, credentials, and control chars', () => {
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

  it('exercises full Jellyfin REST wire protocol through scoped proxy: discovery, login, Views, Items, Detail, Images, Range 206 streams, and Progress/PlayedItems write-back', async () => {
    const jfServer = await startTestJellyfinServer();
    cleanups.push(() => jfServer.close());

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'jellyfin-companion-test-'));
    cleanups.push(() => rm(tempDir, { force: true, recursive: true }));

    const allowlistPath = path.join(tempDir, 'jellyfin-companion', 'proxy-allowlist.json');
    const connectionPath = path.join(tempDir, 'jellyfin-companion', 'connection.json');
    const allowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const store = new JellyfinConnectionStore(connectionPath, allowlist);
    await allowlist.syncOrigins([jfServer.origin]);

    const proxyBaseUrl = encodeJellyfinProxyBaseUrl(jfServer.origin, RENDERER_ORIGIN);
    const proxyFetch: typeof fetch = (input, init) => {
      const req = new Request(input, init);
      return handleJellyfinProxyRequest(req, {
        allowlist,
        getActiveAuthHeaders: (origin) => store.getAuthHeadersForOrigin(origin),
        rendererOrigin: RENDERER_ORIGIN,
      });
    };

    // 1. GET /System/Info/Public
    const sysInfo = await fetchPublicSystemInfo(proxyBaseUrl, proxyFetch);
    expect(sysInfo.ServerName).toBe('Home NAS Cinema');
    expect(sysInfo.Version).toBe('10.10.6');
    expect(sysInfo.Id).toBe('srv-home-nas-01');

    // 2. POST /Users/AuthenticateByName with official MediaBrowser header
    const auth = await authenticateByName(
      proxyBaseUrl,
      {
        username: jfServer.username,
        password: jfServer.password,
        deviceId: 'test-device-001',
      },
      proxyFetch,
    );
    expect(auth.AccessToken).toBe(jfServer.validToken);
    expect(auth.User.Id).toBe(jfServer.userId);
    expect(jfServer.recordedAuthHeaders[0]).toContain('Client="Nimi Jellyfin Companion"');
    expect(jfServer.recordedAuthHeaders[0]).toContain('Device="Nimi Desktop"');
    expect(jfServer.recordedAuthHeaders[0]).toContain('DeviceId="test-device-001"');
    expect(jfServer.recordedAuthHeaders[0]).toContain('Version="1.0.0"');

    // Verify API Key auth flow too
    const apiKeyUser = await verifyApiKeyAndResolveUser(
      proxyBaseUrl,
      { apiKey: jfServer.apiKey, deviceId: 'test-device-002' },
      proxyFetch,
    );
    expect(apiKeyUser.Id).toBe(jfServer.userId);

    // 3. Persist connection profile under userData/jellyfin-companion/connection.json and verify reload
    await store.save({
      serverUrl: jfServer.origin,
      serverOrigin: jfServer.origin,
      serverName: sysInfo.ServerName,
      serverId: sysInfo.Id,
      serverVersion: sysInfo.Version,
      authMode: 'credentials',
      userId: auth.User.Id,
      username: auth.User.Name,
      accessToken: auth.AccessToken,
      deviceId: 'test-device-001',
      connectedAt: '2026-12-19T12:00:00Z',
    });
    const rawSaved = JSON.parse(await readFile(connectionPath, 'utf8')) as { serverOrigin: string };
    expect(rawSaved.serverOrigin).toBe(jfServer.origin);

    const reloadedAllowlist = new JellyfinServerOriginAllowlist(allowlistPath);
    const reloadedStore = new JellyfinConnectionStore(connectionPath, reloadedAllowlist);
    await reloadedStore.load();
    expect(reloadedStore.get()?.serverName).toBe('Home NAS Cinema');
    expect(reloadedAllowlist.isAllowed(jfServer.origin)).toBe(true);

    const session = {
      ...reloadedStore.getPublicProfile()!,
      proxyBaseUrl,
    };

    // 4. GET /Users/{userId}/Views
    const views = await fetchUserViews(session, proxyFetch);
    expect(views.map((v) => v.Name)).toEqual(['Movies', 'TV Shows', 'Music']);

    // 5. GET /Users/{userId}/Items (Continue Watching, library browse, search)
    const resumeItems = await fetchContinueWatching(session, { limit: 10 }, proxyFetch);
    expect(resumeItems.map((i) => i.Id)).toEqual(['movie-arrival', 'ep-expanse-s01e02']);

    const movieBrowse = await fetchLibraryItems(session, { parentId: 'lib-movies' }, proxyFetch);
    expect(movieBrowse.TotalRecordCount).toBe(2);

    const searchResult = await fetchLibraryItems(session, { searchTerm: 'Expanse' }, proxyFetch);
    expect(searchResult.Items.map((i) => i.Id)).toEqual(['ep-expanse-s01e01', 'ep-expanse-s01e02']);

    // 6. GET /Users/{userId}/Items/{itemId}
    const detail = await fetchItemDetail(session, 'movie-arrival', proxyFetch);
    expect(detail.Name).toBe('Arrival');
    expect(detail.Chapters).toHaveLength(3);

    // 7. GET /Items/{itemId}/Images/Primary (cover art proxied without sandbox CSP blocking images)
    const imageUrl = getPrimaryImageUrl(session, 'movie-arrival', { tag: 'tag-arrival-primary' });
    const imageRes = await proxyFetch(imageUrl);
    expect(imageRes.status).toBe(200);
    expect(imageRes.headers.get('content-type')).toBe('image/png');
    expect(imageRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(imageRes.headers.get('content-security-policy')).toBeNull();
    expect(Buffer.from(await imageRes.arrayBuffer()).equals(jfServer.imagePayload)).toBe(true);

    // 8. GET /Videos/{itemId}/stream with Range header -> 206 Partial Content + automatic auth header injection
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
    expect(Buffer.from(await audioRangeRes.arrayBuffer()).equals(jfServer.audioPayload.subarray(0, 16))).toBe(
      true,
    );

    // 9. POST /Sessions/Playing/Progress & POST /Users/{userId}/PlayedItems/{itemId} write-back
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

    // 10. Disconnect revokes allowlist and removes connection.json
    await store.clear();
    expect(allowlist.isAllowed(jfServer.origin)).toBe(false);
    const afterDisconnectRes = await proxyFetch(`${proxyBaseUrl}/System/Info/Public`);
    expect(afterDisconnectRes.status).toBe(403);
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

  it('fails closed (403, 0 credential bytes forwarded) on cross-origin 307/308 POST redirects carrying a body and strips all auth headers on bodyless cross-origin redirects', async () => {
    let targetHitCount = 0;
    let lastTargetMethod: string | undefined;
    let lastTargetBody = '';
    let seenHeaders: Record<string, string | undefined> = {};

    const targetServer = http.createServer((req, res) => {
      targetHitCount += 1;
      lastTargetMethod = req.method;
      seenHeaders = {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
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
      if (req.url === '/redirect-307') {
        res.writeHead(307, { Location: `${targetOrigin}/Users/AuthenticateByName` });
        res.end();
        return;
      }
      if (req.url === '/redirect-308') {
        res.writeHead(308, { Location: `${targetOrigin}/Users/AuthenticateByName` });
        res.end();
        return;
      }
      if (req.url === '/redirect-302-get') {
        res.writeHead(302, { Location: `${targetOrigin}/System/Info/Public` });
        res.end();
        return;
      }
      if (req.url === '/redirect-303-post') {
        res.writeHead(303, { Location: `${targetOrigin}/System/Info/Public` });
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

    // 3. Bodyless cross-origin 302 GET -> allowed across allowlisted origins, ALL credential headers stripped!
    const res302 = await handleJellyfinProxyRequest(
      new Request(`${proxyBase}/redirect-302-get`, {
        method: 'GET',
        headers: {
          authorization: 'MediaBrowser Token="secret-a"',
          cookie: 'session=secret-cookie',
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
    expect(seenHeaders['x-emby-authorization']).toBeUndefined();
    expect(seenHeaders['x-emby-token']).toBeUndefined();
    expect(seenHeaders['x-mediabrowser-token']).toBeUndefined();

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

    // 4. Cross-origin 303 converts POST -> bodyless GET and strips all auth headers & body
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
  });
});
