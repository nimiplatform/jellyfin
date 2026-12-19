export interface JellyfinPublicSystemInfo {
  readonly Id: string;
  readonly ServerName: string;
  readonly Version: string;
  readonly ProductName?: string;
  readonly LocalAddress?: string;
  readonly StartupWizardCompleted?: boolean;
}

export interface JellyfinUserDto {
  readonly Id: string;
  readonly Name: string;
  readonly ServerId?: string;
  readonly Policy?: {
    readonly IsAdministrator?: boolean;
  };
}

export interface JellyfinAuthResponse {
  readonly User: JellyfinUserDto;
  readonly AccessToken: string;
  readonly ServerId: string;
}

export interface JellyfinLibraryView {
  readonly Id: string;
  readonly Name: string;
  readonly CollectionType?: string;
  readonly ChildCount?: number;
  readonly ImageTags?: {
    readonly Primary?: string;
  };
}

export interface JellyfinChapter {
  readonly StartPositionTicks: number;
  readonly Name?: string;
}

export interface JellyfinMediaStream {
  readonly Type: string;
  readonly Codec?: string;
  readonly DisplayTitle?: string;
  readonly Language?: string;
  readonly Width?: number;
  readonly Height?: number;
  readonly Channels?: number;
}

export interface JellyfinMediaSource {
  readonly Id: string;
  readonly Container?: string;
  readonly Bitrate?: number;
  readonly RunTimeTicks?: number;
  readonly SupportsDirectPlay?: boolean;
  readonly SupportsDirectStream?: boolean;
  readonly MediaStreams?: readonly JellyfinMediaStream[];
}

export interface JellyfinUserItemData {
  readonly PlaybackPositionTicks?: number;
  readonly PlayCount?: number;
  readonly IsFavorite?: boolean;
  readonly Played?: boolean;
  readonly PlayedPercentage?: number;
  readonly LastPlayedDate?: string;
}

export interface JellyfinPerson {
  readonly Name: string;
  readonly Role?: string;
  readonly Type?: string;
}

export interface JellyfinBaseItem {
  readonly Id: string;
  readonly Name: string;
  readonly Type: string;
  readonly ProductionYear?: number;
  readonly Overview?: string;
  readonly Genres?: readonly string[];
  readonly CommunityRating?: number;
  readonly OfficialRating?: string;
  readonly RunTimeTicks?: number;
  readonly SeriesId?: string;
  readonly SeriesName?: string;
  readonly SeasonId?: string;
  readonly SeasonName?: string;
  readonly ParentIndexNumber?: number;
  readonly IndexNumber?: number;
  readonly Album?: string;
  readonly AlbumArtist?: string;
  readonly Artists?: readonly string[];
  readonly ChildCount?: number;
  readonly Chapters?: readonly JellyfinChapter[];
  readonly People?: readonly JellyfinPerson[];
  readonly MediaSources?: readonly JellyfinMediaSource[];
  readonly UserData?: JellyfinUserItemData;
  readonly ImageTags?: {
    readonly Primary?: string;
    readonly Thumb?: string;
  };
  readonly BackdropImageTags?: readonly string[];
}

export interface JellyfinItemsResponse {
  readonly Items: readonly JellyfinBaseItem[];
  readonly TotalRecordCount: number;
  readonly StartIndex?: number;
}

export interface JellyfinViewsResponse {
  readonly Items: readonly JellyfinLibraryView[];
  readonly TotalRecordCount: number;
}

export interface ConnectedJellyfinSession {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly proxyBaseUrl: string;
  readonly serverName: string;
  readonly serverId: string;
  readonly serverVersion: string;
  readonly authMode: 'credentials' | 'api-key';
  readonly userId: string;
  readonly username: string;
  readonly deviceId: string;
  readonly connectedAt: string;
}

export interface SaveJellyfinConnectionPayload {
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

export interface PreparedServerOriginResult {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly proxyBaseUrl: string;
}

export interface JellyfinNimiHostBridge {
  readonly getConnection: () => Promise<ConnectedJellyfinSession | null>;
  readonly prepareServerOrigin: (serverUrl: string) => Promise<PreparedServerOriginResult>;
  readonly saveConnection: (
    profile: SaveJellyfinConnectionPayload,
  ) => Promise<ConnectedJellyfinSession>;
  readonly disconnect: () => Promise<{ readonly ok: true }>;
}
