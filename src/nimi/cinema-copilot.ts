import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import {
  formatClockTime,
  formatDuration,
  formatEpisodeCode,
  getItemProgressPercent,
  ticksToSeconds,
} from '@/core/jellyfin-api';
import type { JellyfinBaseItem, JellyfinLibraryView } from '@/core/jellyfin-types';
import {
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type RequireRuntimeFn,
} from './runtime';

export const CURATOR_SLOT_ID = 'curator';
export const CURATOR_MAX_TOKENS = 1600;

export type CinemaCopilotMode = 'tonights-pick' | 'episode-recap' | 'watch-queue';

export interface CinemaCopilotContext {
  readonly serverName: string;
  readonly serverVersion?: string;
  readonly libraries: readonly JellyfinLibraryView[];
  readonly continueWatching: readonly JellyfinBaseItem[];
  readonly libraryItems: readonly JellyfinBaseItem[];
  readonly focusedItem?: JellyfinBaseItem | null;
  readonly relatedEpisodes?: readonly JellyfinBaseItem[];
}

export type CinemaCopilotOutcome =
  | {
      readonly status: 'completed';
      readonly text: string;
    }
  | {
      readonly status: 'cancelled';
      readonly partialText: string;
    }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly partialText: string;
    };

function formatLibraryItemLine(item: JellyfinBaseItem): string {
  const episodeCode = formatEpisodeCode(item);
  const titlePrefix = item.SeriesName
    ? `${item.SeriesName}${episodeCode ? ` ${episodeCode}` : ''} — "${item.Name}"`
    : `"${item.Name}"`;
  const yearPart = item.ProductionYear ? `${item.ProductionYear}` : 'n/a';
  const runtimeSec = ticksToSeconds(item.RunTimeTicks);
  const resumeSec = ticksToSeconds(item.UserData?.PlaybackPositionTicks);
  const progress = getItemProgressPercent(item);
  const genres = item.Genres && item.Genres.length > 0 ? item.Genres.slice(0, 3).join('/') : 'Uncategorized';
  const rating = typeof item.CommunityRating === 'number' ? `★${item.CommunityRating.toFixed(1)}` : null;
  const watchState =
    resumeSec > 0
      ? `in-progress at ${formatClockTime(resumeSec)} (${progress}%)`
      : item.UserData?.Played
        ? 'watched'
        : 'unwatched';

  const parts = [
    `${titlePrefix} [${item.Type}, ${yearPart}]`,
    runtimeSec > 0 ? formatDuration(runtimeSec) : null,
    genres,
    rating,
    watchState,
  ].filter(Boolean);

  const overview = item.Overview?.trim() ? ` — ${item.Overview.trim().slice(0, 160)}` : '';
  return `- ${parts.join(' | ')}${overview}`;
}

export function buildCinemaCopilotMessages(options: {
  readonly mode: CinemaCopilotMode;
  readonly prompt: string;
  readonly context: CinemaCopilotContext;
}): readonly NimiLocalAppTextMessage[] {
  const { mode, context } = options;

  const librariesLine =
    context.libraries.length > 0
      ? context.libraries
          .map((lib) => `${lib.Name} (${lib.CollectionType || 'mixed'})`)
          .join(', ')
      : '(none loaded)';

  const continueWatchingLines =
    context.continueWatching.length > 0
      ? context.continueWatching.slice(0, 10).map(formatLibraryItemLine).join('\n')
      : '- (no active resumable items)';

  const catalogLines =
    context.libraryItems.length > 0
      ? context.libraryItems.slice(0, 24).map(formatLibraryItemLine).join('\n')
      : '- (no items loaded in current view)';

  const focusedLines: string[] = [];
  if (context.focusedItem) {
    focusedLines.push('Currently Inspected / Selected Item:');
    focusedLines.push(formatLibraryItemLine(context.focusedItem));
    if (context.focusedItem.Overview?.trim()) {
      focusedLines.push(`Full Synopsis: ${context.focusedItem.Overview.trim().slice(0, 500)}`);
    }
    if (context.focusedItem.Chapters && context.focusedItem.Chapters.length > 0) {
      const chapters = context.focusedItem.Chapters.slice(0, 8)
        .map((c, idx) => `${c.Name || `Chapter ${idx + 1}`} (${formatClockTime(ticksToSeconds(c.StartPositionTicks))})`)
        .join(', ');
      focusedLines.push(`Chapters: ${chapters}`);
    }
  }

  if (context.relatedEpisodes && context.relatedEpisodes.length > 0) {
    focusedLines.push('Season / Series Episodes From Jellyfin Server:');
    for (const ep of context.relatedEpisodes.slice(0, 16)) {
      focusedLines.push(formatLibraryItemLine(ep));
    }
  }

  const modeInstructions: Record<CinemaCopilotMode, string> = {
    'tonights-pick': [
      'Mode: Tonight\'s Pick (Mood Recommendation).',
      'Recommend 2 to 3 standout titles strictly from the user\'s REAL connected Jellyfin library listed below.',
      'NEVER invent titles, directors, or seasons that are not listed in the connected library context.',
      'For each pick, explain why it fits the user\'s mood/time budget, note its runtime and current watch status, and highlight the top choice first.',
    ].join('\n'),
    'episode-recap': [
      'Mode: Spoiler-Free "Previously On..." Recap.',
      'Give a crisp, strictly SPOILER-FREE recap grounded ONLY in episodes/items the user has already watched or is currently resuming according to the Jellyfin progress data below.',
      'NEVER reveal plot twists or events from unwatched episodes or past the user\'s current playback timestamp.',
      'Highlight key setup threads to remember before pressing Play, and state clearly which episode/timestamp the recap stops at.',
    ].join('\n'),
    'watch-queue': [
      'Mode: Watch-Queue Curation.',
      'Build an ordered 3 to 5 item watch queue or double-feature evening strictly from the connected Jellyfin server items listed below.',
      'Include estimated total runtime, pacing flow (opener -> centerpiece -> wind-down), and whether each item resumes an in-progress title or starts fresh.',
    ].join('\n'),
  };

  const defaultPrompts: Record<CinemaCopilotMode, string> = {
    'tonights-pick': 'Pick the best movie or episode from my Jellyfin library for tonight based on what is available.',
    'episode-recap': 'Give me a spoiler-free "Previously On..." recap up to where I left off so I can resume right away.',
    'watch-queue': 'Curate a cohesive watch queue for tonight using my Continue Watching items and library.',
  };

  const systemText = [
    `You are Jellyfin Cinema Copilot connected to the user's real Jellyfin server "${context.serverName}"${context.serverVersion ? ` (v${context.serverVersion})` : ''}.`,
    'Respond in the same language as the user prompt. Keep formatting scannable with concise headings and bullet points.',
    modeInstructions[mode],
    '',
    `Connected Libraries: ${librariesLine}`,
    '',
    'Continue Watching (live Jellyfin resume state):',
    continueWatchingLines,
    '',
    'Connected Library Items:',
    catalogLines,
    ...(focusedLines.length > 0 ? ['', ...focusedLines] : []),
  ].join('\n');

  const userPrompt = options.prompt.trim().slice(0, 1600) || defaultPrompts[mode];

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: userPrompt },
  ];
}

export async function runCinemaCopilotStream(options: {
  readonly mode: CinemaCopilotMode;
  readonly prompt: string;
  readonly context: CinemaCopilotContext;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly signal?: AbortSignal;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<CinemaCopilotOutcome> {
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: 'Cinema Copilot',
    action: 'ai',
    slotId: CURATOR_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required', blocked: runtime };
  }

  const { scope } = runtime;
  if (scope.signal.aborted || options.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  const messages = buildCinemaCopilotMessages({
    mode: options.mode,
    prompt: options.prompt,
    context: options.context,
  });

  let cancelled = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  options.signal?.addEventListener('abort', triggerCancel, { once: true });
  scope.signal.addEventListener('abort', triggerCancel, { once: true });

  let accumulated = '';
  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: CURATOR_SLOT_ID },
      messages: [...messages],
      maxTokens: CURATOR_MAX_TOKENS,
      temperature: options.mode === 'episode-recap' ? 0.3 : 0.5,
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => stream.cancel();

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || options.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta' && event.text) {
        accumulated += event.text;
        options.onDelta?.(event.text, accumulated);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'Cinema Copilot request failed'}${hint}`,
          partialText: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }

    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }

    if (!accumulated.trim()) {
      return {
        status: 'failed',
        message: 'Cinema Copilot finished without returning any text.',
        partialText: accumulated,
      };
    }

    return {
      status: 'completed',
      text: accumulated.trim(),
    };
  } catch (error) {
    if (cancelled || scope.signal.aborted || options.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', triggerCancel);
    scope.signal?.removeEventListener('abort', triggerCancel);
  }
}
