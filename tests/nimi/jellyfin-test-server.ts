import http from 'node:http';

export interface TestJellyfinItem {
  Id: string;
  Name: string;
  Type: string;
  ParentId: string;
  ProductionYear?: number;
  Overview?: string;
  Genres?: string[];
  CommunityRating?: number;
  OfficialRating?: string;
  RunTimeTicks?: number;
  SeriesId?: string;
  SeriesName?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  Chapters?: Array<{ StartPositionTicks: number; Name: string }>;
  MediaSources?: Array<{ Id: string; Container: string; SupportsDirectStream: boolean }>;
  ImageTags?: { Primary?: string };
  UserData: {
    PlaybackPositionTicks: number;
    PlayCount: number;
    IsFavorite: boolean;
    Played: boolean;
    PlayedPercentage?: number;
    LastPlayedDate?: string;
  };
}

export interface TestJellyfinServerHandle {
  readonly origin: string;
  readonly validToken: string;
  readonly apiKey: string;
  readonly userId: string;
  readonly username: string;
  readonly password: string;
  readonly videoPayload: Buffer;
  readonly audioPayload: Buffer;
  readonly imagePayload: Buffer;
  readonly recordedAuthHeaders: string[];
  readonly recordedProgressReports: Array<Record<string, unknown>>;
  readonly recordedStreamRequests: Array<{
    readonly url: string;
    readonly range?: string;
    readonly authorization?: string;
    readonly embyToken?: string;
  }>;
  readonly requestCount: () => number;
  readonly close: () => Promise<void>;
}

const ONE_PIXEL_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf0000020501025f6d1d790000000049454e44ae426082',
  'hex',
);

export async function startTestJellyfinServer(): Promise<TestJellyfinServerHandle> {
  const validToken = 'jf-session-token-9f8e7d6c';
  const apiKey = 'jf-admin-api-key-123456';
  const userId = 'u-jellyfin-001';
  const username = 'alex';
  const password = 'super-secret-password';

  const videoPayload = Buffer.from(
    '00000018667479706d703432-JELLYFIN-REAL-MP4-WIRE-PAYLOAD-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    'utf8',
  );
  const audioPayload = Buffer.from(
    'ID3-JELLYFIN-REAL-AUDIO-WIRE-PAYLOAD-9876543210ZYXWVUTSRQPONMLKJIHGFEDCBA',
    'utf8',
  );

  const views = [
    { Id: 'lib-movies', Name: 'Movies', CollectionType: 'movies', ChildCount: 2 },
    { Id: 'lib-shows', Name: 'TV Shows', CollectionType: 'tvshows', ChildCount: 2 },
    { Id: 'lib-music', Name: 'Music', CollectionType: 'music', ChildCount: 1 },
  ];

  const items: TestJellyfinItem[] = [
    {
      Id: 'movie-arrival',
      Name: 'Arrival',
      Type: 'Movie',
      ParentId: 'lib-movies',
      ProductionYear: 2016,
      Overview: 'A linguist works with the military to communicate with alien lifeforms.',
      Genres: ['Sci-Fi', 'Drama'],
      CommunityRating: 8.1,
      OfficialRating: 'PG-13',
      RunTimeTicks: 69_600_000_000, // 116 min
      Chapters: [
        { StartPositionTicks: 0, Name: 'Prologue' },
        { StartPositionTicks: 18_000_000_000, Name: 'First Contact' },
        { StartPositionTicks: 48_000_000_000, Name: 'The Weapon' },
      ],
      MediaSources: [{ Id: 'ms-arrival', Container: 'mp4', SupportsDirectStream: true }],
      ImageTags: { Primary: 'tag-arrival-primary' },
      UserData: {
        PlaybackPositionTicks: 24_000_000_000, // 40 min
        PlayCount: 0,
        IsFavorite: true,
        Played: false,
        PlayedPercentage: 34.5,
        LastPlayedDate: '2026-12-18T21:10:00Z',
      },
    },
    {
      Id: 'movie-blade-runner',
      Name: 'Blade Runner 2049',
      Type: 'Movie',
      ParentId: 'lib-movies',
      ProductionYear: 2017,
      Overview: 'Young Blade Runner K uncovers a long-buried secret.',
      Genres: ['Sci-Fi', 'Mystery'],
      CommunityRating: 8.0,
      OfficialRating: 'R',
      RunTimeTicks: 98_400_000_000, // 164 min
      MediaSources: [{ Id: 'ms-br2049', Container: 'mp4', SupportsDirectStream: true }],
      ImageTags: { Primary: 'tag-br2049-primary' },
      UserData: {
        PlaybackPositionTicks: 0,
        PlayCount: 0,
        IsFavorite: false,
        Played: false,
      },
    },
    {
      Id: 'ep-expanse-s01e01',
      Name: 'Dulcinea',
      Type: 'Episode',
      ParentId: 'lib-shows',
      SeriesId: 'series-expanse',
      SeriesName: 'The Expanse',
      ParentIndexNumber: 1,
      IndexNumber: 1,
      ProductionYear: 2015,
      Overview: 'Detective Miller investigates a missing heiress on Ceres Station.',
      Genres: ['Sci-Fi', 'Thriller'],
      CommunityRating: 8.3,
      RunTimeTicks: 27_600_000_000, // 46 min
      MediaSources: [{ Id: 'ms-expanse-1', Container: 'mp4', SupportsDirectStream: true }],
      ImageTags: { Primary: 'tag-expanse-1' },
      UserData: {
        PlaybackPositionTicks: 0,
        PlayCount: 1,
        IsFavorite: false,
        Played: true,
        PlayedPercentage: 100,
      },
    },
    {
      Id: 'ep-expanse-s01e02',
      Name: 'The Big Empty',
      Type: 'Episode',
      ParentId: 'lib-shows',
      SeriesId: 'series-expanse',
      SeriesName: 'The Expanse',
      ParentIndexNumber: 1,
      IndexNumber: 2,
      ProductionYear: 2015,
      Overview: 'Holden and the Knight crew fight to survive in a damaged shuttle.',
      Genres: ['Sci-Fi', 'Thriller'],
      CommunityRating: 8.4,
      RunTimeTicks: 26_400_000_000, // 44 min
      MediaSources: [{ Id: 'ms-expanse-2', Container: 'mp4', SupportsDirectStream: true }],
      ImageTags: { Primary: 'tag-expanse-2' },
      UserData: {
        PlaybackPositionTicks: 12_000_000_000, // 20 min
        PlayCount: 0,
        IsFavorite: false,
        Played: false,
        PlayedPercentage: 45.5,
        LastPlayedDate: '2026-12-19T02:00:00Z',
      },
    },
    {
      Id: 'audio-time',
      Name: 'Time (Live in Prague)',
      Type: 'Audio',
      ParentId: 'lib-music',
      ProductionYear: 2017,
      Overview: 'Live orchestral performance of Time.',
      Genres: ['Soundtrack'],
      RunTimeTicks: 2_820_000_000, // 4m 42s
      MediaSources: [{ Id: 'ms-audio-time', Container: 'mp3', SupportsDirectStream: true }],
      UserData: {
        PlaybackPositionTicks: 0,
        PlayCount: 2,
        IsFavorite: true,
        Played: true,
      },
    },
  ];

  const recordedAuthHeaders: string[] = [];
  const recordedProgressReports: Array<Record<string, unknown>> = [];
  const recordedStreamRequests: Array<{
    readonly url: string;
    readonly range?: string;
    readonly authorization?: string;
    readonly embyToken?: string;
  }> = [];
  let totalRequests = 0;

  function isAuthorized(req: http.IncomingMessage): boolean {
    const auth = req.headers.authorization || '';
    const token = (req.headers['x-emby-token'] || req.headers['x-mediabrowser-token'] || '') as string;
    if (token === validToken || token === apiKey) return true;
    if (auth.includes(`Token="${validToken}"`) || auth.includes(`Token="${apiKey}"`)) return true;
    return false;
  }

  function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8').trim();
          resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    totalRequests += 1;
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/System/Info/Public') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          Id: 'srv-home-nas-01',
          ServerName: 'Home NAS Cinema',
          Version: '10.10.6',
          ProductName: 'Jellyfin Server',
          StartupWizardCompleted: true,
        }),
      );
      return;
    }

    if (req.method === 'POST' && pathname === '/Users/AuthenticateByName') {
      const authHeader = req.headers.authorization || '';
      recordedAuthHeaders.push(authHeader);
      const body = await readJsonBody(req);
      if (
        !authHeader.startsWith('MediaBrowser ')
        || !authHeader.includes('Client="Nimi Jellyfin Companion"')
        || body.Username !== username
        || body.Pw !== password
      ) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Invalid username or password' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': 'jf_session_should_be_stripped=1; HttpOnly',
      });
      res.end(
        JSON.stringify({
          AccessToken: validToken,
          ServerId: 'srv-home-nas-01',
          User: {
            Id: userId,
            Name: username,
            ServerId: 'srv-home-nas-01',
          },
        }),
      );
      return;
    }

    if (req.method === 'GET' && pathname === '/Users') {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          { Id: userId, Name: username, ServerId: 'srv-home-nas-01' },
        ]),
      );
      return;
    }

    if (req.method === 'GET' && pathname === `/Users/${userId}/Views`) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items: views, TotalRecordCount: views.length }));
      return;
    }

    if (req.method === 'GET' && pathname === `/Users/${userId}/Items`) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      let filtered = [...items];
      const parentId = reqUrl.searchParams.get('ParentId');
      const filters = reqUrl.searchParams.get('Filters');
      const searchTerm = reqUrl.searchParams.get('SearchTerm');
      const includeTypes = reqUrl.searchParams.get('IncludeItemTypes');
      const limit = Number(reqUrl.searchParams.get('Limit') || '50');

      if (parentId) {
        filtered = filtered.filter((item) => item.ParentId === parentId || item.SeriesId === parentId);
      }
      if (filters && filters.split(',').includes('IsResumable')) {
        filtered = filtered.filter(
          (item) => !item.UserData.Played && item.UserData.PlaybackPositionTicks > 0,
        );
      }
      if (includeTypes) {
        const set = new Set(includeTypes.split(','));
        filtered = filtered.filter((item) => set.has(item.Type));
      }
      if (searchTerm) {
        const needle = searchTerm.toLowerCase();
        filtered = filtered.filter(
          (item) =>
            item.Name.toLowerCase().includes(needle)
            || (item.SeriesName?.toLowerCase().includes(needle) ?? false)
            || (item.Overview?.toLowerCase().includes(needle) ?? false)
            || (item.Genres?.some((g) => g.toLowerCase().includes(needle)) ?? false),
        );
      }

      const sliced = filtered.slice(0, Number.isFinite(limit) && limit > 0 ? limit : 50);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Items: sliced, TotalRecordCount: filtered.length }));
      return;
    }

    const itemDetailMatch = /^\/Users\/([^/]+)\/Items\/([^/]+)$/u.exec(pathname);
    if (req.method === 'GET' && itemDetailMatch && itemDetailMatch[1] === userId) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      const target = items.find((entry) => entry.Id === itemDetailMatch[2]);
      if (!target) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(target));
      return;
    }

    const imageMatch = /^\/Items\/([^/]+)\/Images\/Primary$/u.exec(pathname);
    if (req.method === 'GET' && imageMatch) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': String(ONE_PIXEL_PNG.length),
      });
      res.end(ONE_PIXEL_PNG);
      return;
    }

    const streamMatch = /^\/(Videos|Audio)\/([^/]+)\/stream$/u.exec(pathname);
    if (req.method === 'GET' && streamMatch) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      const isVideo = streamMatch[1] === 'Videos';
      const payload = isVideo ? videoPayload : audioPayload;
      const contentType = isVideo ? 'video/mp4' : 'audio/mpeg';
      const rangeHeader = req.headers.range;
      recordedStreamRequests.push({
        url: req.url || '',
        range: rangeHeader,
        authorization: req.headers.authorization,
        embyToken: req.headers['x-emby-token'] as string | undefined,
      });

      const rangeMatch = rangeHeader?.match(/^bytes=(\d+)-(\d*)$/u);
      if (rangeMatch) {
        const start = Number(rangeMatch[1]);
        const end = rangeMatch[2] ? Math.min(Number(rangeMatch[2]), payload.length - 1) : payload.length - 1;
        const slice = payload.subarray(start, end + 1);
        res.writeHead(206, {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(slice.length),
          'Content-Range': `bytes ${start}-${end}/${payload.length}`,
          'Content-Type': contentType,
        });
        res.end(slice);
        return;
      }
      res.writeHead(200, {
        'Accept-Ranges': 'bytes',
        'Content-Length': String(payload.length),
        'Content-Type': contentType,
      });
      res.end(payload);
      return;
    }

    if (req.method === 'POST' && pathname === '/Sessions/Playing/Progress') {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      const body = await readJsonBody(req);
      recordedProgressReports.push(body);
      const item = items.find((entry) => entry.Id === body.ItemId);
      if (item && typeof body.PositionTicks === 'number') {
        item.UserData.PlaybackPositionTicks = body.PositionTicks;
        if (item.RunTimeTicks && item.RunTimeTicks > 0) {
          item.UserData.PlayedPercentage = Number(
            ((body.PositionTicks / item.RunTimeTicks) * 100).toFixed(1),
          );
        }
      }
      res.writeHead(204);
      res.end();
      return;
    }

    const playedMatch = /^\/Users\/([^/]+)\/PlayedItems\/([^/]+)$/u.exec(pathname);
    if ((req.method === 'POST' || req.method === 'DELETE') && playedMatch && playedMatch[1] === userId) {
      if (!isAuthorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Message: 'Unauthorized' }));
        return;
      }
      const item = items.find((entry) => entry.Id === playedMatch[2]);
      if (!item) {
        res.writeHead(404);
        res.end();
        return;
      }
      const nextPlayed = req.method === 'POST';
      item.UserData.Played = nextPlayed;
      item.UserData.PlaybackPositionTicks = nextPlayed ? 0 : item.UserData.PlaybackPositionTicks;
      item.UserData.PlayedPercentage = nextPlayed ? 100 : 0;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(item.UserData));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ Message: `Unhandled route: ${req.method} ${pathname}` }));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    origin: `http://127.0.0.1:${port}`,
    validToken,
    apiKey,
    userId,
    username,
    password,
    videoPayload,
    audioPayload,
    imagePayload: ONE_PIXEL_PNG,
    recordedAuthHeaders,
    recordedProgressReports,
    recordedStreamRequests,
    requestCount: () => totalRequests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
