import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import type { RequireRuntimeFn } from './nimi/runtime';

const MOCK_CURATED_JSON = JSON.stringify({
  collectionTitle: 'Midnight Cyberpunk Pairing',
  moodTag: 'Rain-Drenched Sci-Fi',
  curatorialNote:
    'A visually hypnotic 4K Dolby Vision double-feature crafted for late-night projection.',
  featuredFilm: {
    title: 'Glass Rain 2099',
    year: 2025,
    kind: 'movie',
    runtimeMin: 118,
    genres: ['Sci-Fi', 'Neo-Noir'],
    director: 'Ren Sato',
    overview:
      'In a flooded arcology, an archival projectionist discovers an uncataloged reel predicting tomorrow.',
    videoCodec: '4K DV',
    audioCodec: 'Dolby Atmos',
    contentRating: 'PG-13',
    rating: 8.9,
  },
  doubleFeatureTitle: 'Nocturne in Kowloon',
  pairingReason: 'Shared nocturnal rain cinematography and analog archival themes.',
  watchOrderNotes: [
    'Watch the cyan reflections during the opening monorail tracking shot.',
    'Discuss how archival cinema preserves collective memory.',
  ],
});

function createMockRuntime(responseText: string): RequireRuntimeFn {
  return vi.fn<RequireRuntimeFn>().mockResolvedValue({
    ok: true,
    scope: {
      signal: new AbortController().signal,
      client: {
        ai: {
          text: {
            streamTurn: async () => ({
              cancel: async () => undefined,
              async *[Symbol.asyncIterator]() {
                yield { type: 'delta', text: responseText };
                yield { type: 'completed' };
              },
            }),
          },
        },
      },
    } as never,
  });
}

describe('Jellyfin Personal Home Cinema App', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders Library shelves offline with Continue Watching rail, filters, and item count', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByTestId('jf-item-count')).toHaveTextContent('8 titles');
    expect(screen.getByText('Continue Watching')).toBeInTheDocument();
    expect(screen.getAllByText('Solaris Meridian').length).toBeGreaterThanOrEqual(1);

    // Filter by Music & Concerts
    await user.click(screen.getByRole('button', { name: /Music & Concerts/i }));
    expect(screen.getByText('Kyoto Acoustic Sessions (Live)')).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 8')).toBeInTheDocument();
  });

  it('switches to Theater, renders synchronized WebVTT subtitle at resume timestamp, and stamps notes', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('jf-nav-theater'));

    // Solaris Meridian resumes at 38:20 (2300s), which falls inside cue 3 (38:18..38:25)
    expect(screen.getByTestId('jf-subtitle-overlay')).toHaveTextContent(
      /channel four/i,
    );

    // Change playback speed
    await user.click(screen.getByRole('button', { name: '1.5×' }));

    // Stamp a Watch Party note at current playback timestamp
    const noteInput = screen.getByLabelText('Film study note text');
    await user.type(noteInput, 'Stunning Dolby Atmos height cue during orbital sweep.');
    await user.click(screen.getByRole('button', { name: /Stamp Note at/i }));
    expect(
      screen.getByText('Stunning Dolby Atmos height cue during orbital sweep.'),
    ).toBeInTheDocument();

    // Navigate back to Library
    await user.click(screen.getByTestId('jf-nav-library'));
    expect(screen.getByText('Continue Watching')).toBeInTheDocument();
  });

  it('opens AI Film Curator drawer on demand, generates curated plan, and adds to library incrementing count', async () => {
    const user = userEvent.setup();
    const mockRuntime = createMockRuntime(MOCK_CURATED_JSON);
    render(<App requireRuntimeFn={mockRuntime} />);

    expect(screen.queryByTestId('jf-ai-drawer')).not.toBeInTheDocument();
    expect(screen.getByTestId('jf-item-count')).toHaveTextContent('8 titles');

    await user.click(screen.getByTestId('jf-open-ai-btn'));
    const drawer = screen.getByTestId('jf-ai-drawer');
    expect(drawer).toBeInTheDocument();
    expect(drawer.querySelector('nimi-model-pill[slot-id="cinema_curator"]')).not.toBeNull();

    // Clicking Generate with empty input displays jf-ai-error
    await user.click(screen.getByTestId('jf-ai-generate-btn'));
    expect(screen.getByTestId('jf-ai-error')).toBeInTheDocument();

    // Use sample prompt and generate
    await user.click(screen.getByTestId('jf-ai-sample-btn'));
    expect((screen.getByTestId('jf-ai-input') as HTMLTextAreaElement).value).toMatch(
      /cyberpunk neo-noir/i,
    );

    await user.click(screen.getByTestId('jf-ai-generate-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('jf-ai-save-btn')).toBeInTheDocument();
    });
    expect(screen.getByText('Glass Rain 2099')).toBeInTheDocument();

    // Save curated film into library and confirm jf-item-count increments 8 -> 9
    await user.click(screen.getByTestId('jf-ai-save-btn'));
    expect(screen.getByTestId('jf-item-count')).toHaveTextContent('9 titles');
  });

  it('adds a local media item via modal and surfaces jf-ai-error honestly on malformed AI output', async () => {
    const user = userEvent.setup();
    const malformedRuntime = createMockRuntime('Not JSON at all');
    render(<App requireRuntimeFn={malformedRuntime} />);

    // Add Local Media item via modal
    await user.click(screen.getByRole('button', { name: /Add Local Media/i }));
    await user.type(
      screen.getByPlaceholderText(/Blade Runner 2049/i),
      'Silent Orbit',
    );
    await user.click(screen.getByRole('button', { name: 'Add to Library' }));
    expect(screen.getByTestId('jf-item-count')).toHaveTextContent('9 titles');
    expect(screen.getByText('Silent Orbit')).toBeInTheDocument();

    // Malformed AI output must surface jf-ai-error and never show jf-ai-save-btn
    await user.click(screen.getByTestId('jf-open-ai-btn'));
    await user.click(screen.getByTestId('jf-ai-sample-btn'));
    await user.click(screen.getByTestId('jf-ai-generate-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('jf-ai-error')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('jf-ai-save-btn')).not.toBeInTheDocument();
  });
});
