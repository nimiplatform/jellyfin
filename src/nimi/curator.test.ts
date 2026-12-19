import { describe, expect, it, vi } from 'vitest';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE } from '@nimiplatform/app-shell';
import { createSeedJellyfinState } from '@/core/seed';
import {
  buildCatalogItemFromCuratedPlan,
  CINEMA_CURATOR_MAX_TOKENS,
  CINEMA_CURATOR_SLOT_ID,
  parseFilmCuratorResponse,
  runFilmCurator,
} from './curator';
import type { RequireRuntimeFn } from './runtime';

const VALID_CURATOR_JSON = JSON.stringify({
  collectionTitle: 'Rain & Neon Double-Feature',
  moodTag: 'Atmospheric Neo-Noir',
  curatorialNote:
    'A meditative 4K Dolby Vision pairing exploring memory and nocturnal cityscapes.',
  featuredFilm: {
    title: 'Neon Meridian',
    year: 2025,
    kind: 'movie',
    runtimeMin: 124,
    genres: ['Neo-Noir', 'Sci-Fi'],
    director: 'Hana Mori',
    overview:
      'A nocturnal sound designer reconstructs a vanished subway line from magnetic tape recordings.',
    videoCodec: '4K DV',
    audioCodec: 'Dolby Atmos',
    contentRating: 'PG-13',
    rating: 8.8,
  },
  doubleFeatureTitle: 'Nocturne in Kowloon',
  pairingReason:
    'Both films juxtapose rain-soaked cyan lighting with tactile analog media restoration.',
  watchOrderNotes: [
    'Listen for the subterranean train hum motif entering at the 25-minute mark.',
    'Compare how both cinematographers frame reflections on wet glass.',
  ],
});

describe('AI Film Curator parsing, gating, and catalog builder', () => {
  it('parses direct and markdown-fenced JSON cleanly and rejects malformed output', () => {
    const direct = parseFilmCuratorResponse(VALID_CURATOR_JSON);
    expect(direct).not.toBeNull();
    expect(direct!.featuredFilm.title).toBe('Neon Meridian');
    expect(direct!.featuredFilm.videoCodec).toBe('4K DV');
    expect(direct!.watchOrderNotes).toHaveLength(2);

    const fenced = parseFilmCuratorResponse(
      `Here is your curation:\n\`\`\`json\n${VALID_CURATOR_JSON}\n\`\`\``,
    );
    expect(fenced?.collectionTitle).toBe('Rain & Neon Double-Feature');

    expect(parseFilmCuratorResponse('')).toBeNull();
    expect(parseFilmCuratorResponse('Just plain text without JSON')).toBeNull();
    expect(
      parseFilmCuratorResponse(JSON.stringify({ collectionTitle: 'Missing film' })),
    ).toBeNull();
  });

  it('builds a full MediaItem with chapters, WebVTT intro, and curator notes', () => {
    const plan = parseFilmCuratorResponse(VALID_CURATOR_JSON)!;
    const item = buildCatalogItemFromCuratedPlan(plan);

    expect(item.title).toBe('Neon Meridian');
    expect(item.runtimeSec).toBe(124 * 60);
    expect(item.collectionTag).toBe('Rain & Neon Double-Feature');
    expect(item.source).toBe('ai-curator');
    expect(item.chapters.length).toBeGreaterThanOrEqual(3);
    expect(item.subtitlesVtt).toContain('WEBVTT');
    expect(item.notes.length).toBe(3); // double-feature note + 2 watch order notes
  });

  it('gates via requireNimiRuntime without action and returns connection-required when blocked', async () => {
    const state = createSeedJellyfinState();
    const requireRuntimeFn = vi.fn<RequireRuntimeFn>().mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    });

    const outcome = await runFilmCurator({
      prompt: 'Recommend a late-night sci-fi double feature.',
      libraryItems: state.items,
      requireRuntimeFn,
    });

    expect(outcome.status).toBe('connection-required');
    expect(requireRuntimeFn).toHaveBeenCalledTimes(1);
    const callArg = requireRuntimeFn.mock.calls[0]?.[0];
    expect(callArg?.feature).toBe('AI Film Curator');
    expect(callArg?.slotId).toBe(CINEMA_CURATOR_SLOT_ID);
    expect('action' in (callArg ?? {})).toBe(false);
  });

  it('streams text.generate with maxTokens 2048 and fails honestly on invalid JSON', async () => {
    const state = createSeedJellyfinState();
    const receivedInputs: unknown[] = [];

    const makeMockRequire = (chunks: string[]): RequireRuntimeFn =>
      vi.fn<RequireRuntimeFn>().mockResolvedValue({
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: {
            ai: {
              text: {
                streamTurn: async (input: unknown) => {
                  receivedInputs.push(input);
                  return {
                    cancel: async () => undefined,
                    async *[Symbol.asyncIterator]() {
                      for (const text of chunks) {
                        yield { type: 'delta', text };
                      }
                      yield { type: 'completed' };
                    },
                  };
                },
              },
            },
          },
        } as never,
      });

    const okOutcome = await runFilmCurator({
      prompt: 'Neo-noir sci-fi pairing',
      libraryItems: state.items,
      requireRuntimeFn: makeMockRequire([
        VALID_CURATOR_JSON.slice(0, 120),
        VALID_CURATOR_JSON.slice(120),
      ]),
    });

    expect(okOutcome.status).toBe('completed');
    if (okOutcome.status === 'completed') {
      expect(okOutcome.plan.featuredFilm.title).toBe('Neon Meridian');
    }
    expect(receivedInputs[0]).toMatchObject({
      selection: { slotId: CINEMA_CURATOR_SLOT_ID },
      maxTokens: CINEMA_CURATOR_MAX_TOKENS,
    });

    const badOutcome = await runFilmCurator({
      prompt: 'Neo-noir sci-fi pairing',
      libraryItems: state.items,
      requireRuntimeFn: makeMockRequire(['Sorry, I cannot output JSON today.']),
    });
    expect(badOutcome.status).toBe('failed');
  });

  it('rejects empty prompts before calling runtime', async () => {
    const requireRuntimeFn = vi.fn<RequireRuntimeFn>();
    const outcome = await runFilmCurator({
      prompt: '   ',
      libraryItems: [],
      requireRuntimeFn,
    });
    expect(outcome.status).toBe('failed');
    expect(requireRuntimeFn).not.toHaveBeenCalled();
  });
});
