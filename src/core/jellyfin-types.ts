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

export interface ConnectedJellyfinSession {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly proxyBaseUrl: string;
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

export interface TestedJellyfinServerResult {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly info: JellyfinPublicSystemInfo;
}

export interface ConnectJellyfinPayload {
  readonly serverUrl: string;
  readonly authMode: JellyfinAuthMode;
  readonly username?: string;
  readonly password?: string;
  readonly apiKey?: string;
  readonly preferredUsername?: string;
}

export interface JellyfinNimiHostBridge {
  readonly getConnection: () => Promise<ConnectedJellyfinSession | null>;
  readonly getReconnectHint?: () => Promise<JellyfinReconnectHint | null>;
  readonly testServer: (serverUrl: string) => Promise<TestedJellyfinServerResult>;
  readonly connect: (payload: ConnectJellyfinPayload) => Promise<ConnectedJellyfinSession>;
  readonly disconnect: () => Promise<{ readonly ok: true }>;
}
