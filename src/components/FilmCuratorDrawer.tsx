import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Film,
  PlusCircle,
  Sparkles,
  Square,
  Star,
  X,
} from 'lucide-react';
import type { CuratedFilmPlan, MediaItem } from '@/core/types';
import {
  CINEMA_CURATOR_SLOT_ID,
  runFilmCurator,
} from '@/nimi/curator';
import type { RequireRuntimeFn } from '@/nimi/runtime';

interface FilmCuratorDrawerProps {
  readonly open: boolean;
  readonly libraryItems: readonly MediaItem[];
  readonly onClose: () => void;
  readonly onSaveCuratedPlan: (plan: CuratedFilmPlan) => MediaItem;
  readonly onOpenInTheater?: (itemId: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export const SAMPLE_CURATOR_PROMPT =
  'Curate a rain-drenched late-night cyberpunk neo-noir feature in 4K Dolby Vision with a meditative sci-fi double-feature pairing and two film-study discussion prompts for our Friday watch party.';

export const FilmCuratorDrawer: React.FC<FilmCuratorDrawerProps> = ({
  open,
  libraryItems,
  onClose,
  onSaveCuratedPlan,
  onOpenInTheater,
  requireRuntimeFn,
}) => {
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [streamedText, setStreamedText] = useState('');
  const [plan, setPlan] = useState<CuratedFilmPlan | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedItem, setSavedItem] = useState<MediaItem | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const handleApplySample = () => {
    setPrompt(SAMPLE_CURATOR_PROMPT);
    setErrorMessage(null);
  };

  const handleGenerate = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunning(true);
    setErrorMessage(null);
    setSavedItem(null);
    setStreamedText('');
    setPlan(null);

    const outcome = await runFilmCurator({
      prompt,
      libraryItems,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        setStreamedText(accumulated);
      },
      requireRuntimeFn,
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setRunning(false);

    if (outcome.status === 'completed') {
      setPlan(outcome.plan);
      setStreamedText(outcome.rawText);
      setErrorMessage(null);
    } else if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      if (outcome.partialText) {
        setStreamedText(outcome.partialText);
      }
    } else if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        setStreamedText(outcome.partialText);
      }
    } else if (outcome.status === 'connection-required') {
      // `<nimi-shell>` slides out Nimi Center guidance cleanly; avoid redundant error banners.
      setErrorMessage(null);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const handleSaveToLibrary = () => {
    if (!plan) return;
    const added = onSaveCuratedPlan(plan);
    setSavedItem(added);
  };

  return (
    <div
      data-testid="jf-ai-drawer"
      role="dialog"
      aria-label="AI Film Curator & Watchlist Concierge"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-lg flex-col border-l shadow-2xl"
      style={{
        backgroundColor: 'var(--jf-surface)',
        borderColor: 'var(--jf-border-strong)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-3 border-b px-5 py-4"
        style={{
          backgroundColor: 'var(--jf-bg-elevated)',
          borderColor: 'var(--jf-border)',
        }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--jf-cyan)' }} />
            <h2 className="text-sm font-semibold">
              AI Film Curator &amp; Watchlist Concierge
            </h2>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--jf-text-muted)' }}>
            Curate tailored films, double-feature pairings, and watch-party study notes on demand.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <nimi-model-pill slot-id={CINEMA_CURATOR_SLOT_ID} />
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            handleStop();
            onClose();
          }}
          aria-label="Close AI Film Curator"
          className="rounded-lg p-1.5 transition-colors"
          style={{ color: 'var(--jf-text-muted)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="jf-ai-prompt-input" className="text-xs font-semibold">
              What cinema mood or double-feature are you curating?
            </label>
            <button
              type="button"
              data-testid="jf-ai-sample-btn"
              onClick={handleApplySample}
              className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors"
              style={{
                backgroundColor: 'var(--jf-accent-soft)',
                borderColor: 'var(--jf-accent-border)',
                color: 'var(--jf-cyan)',
              }}
            >
              Use sample prompt
            </button>
          </div>

          <textarea
            id="jf-ai-prompt-input"
            data-testid="jf-ai-input"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Pair a contemplative 4K sci-fi mystery with a companion neo-noir film and watch-party notes…"
            className="w-full resize-y rounded-xl border px-3 py-2.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--jf-surface-muted)',
              borderColor: 'var(--jf-border-strong)',
              color: 'var(--jf-text)',
            }}
          />

          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px]" style={{ color: 'var(--jf-text-muted)' }}>
              Library context: {libraryItems.length} cataloged title
              {libraryItems.length === 1 ? '' : 's'}
            </span>

            {running ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--jf-rose)' }}
              >
                <Square className="h-3.5 w-3.5" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                data-testid="jf-ai-generate-btn"
                onClick={() => void handleGenerate()}
                className="jf-gradient-bg inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Curate Feature
              </button>
            )}
          </div>
        </div>

        {/* Error Banner */}
        {errorMessage && (
          <div
            data-testid="jf-ai-error"
            role="alert"
            className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--jf-rose-soft)',
              borderColor: 'var(--jf-rose)',
              color: 'var(--jf-rose)',
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Live Streaming Preview */}
        {running && (
          <div
            className="rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: 'var(--jf-surface-muted)',
              borderColor: 'var(--jf-accent-border)',
            }}
          >
            <div
              className="flex items-center gap-2 font-medium"
              style={{ color: 'var(--jf-cyan)' }}
            >
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              Curating your home cinema double-feature program…
            </div>
            {streamedText && (
              <pre
                className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]"
                style={{ color: 'var(--jf-text-muted)' }}
              >
                {streamedText}
              </pre>
            )}
          </div>
        )}

        {/* Structured Curated Film Plan */}
        {plan && (
          <div
            className="space-y-3 rounded-2xl border p-4"
            style={{
              backgroundColor: 'var(--jf-surface-muted)',
              borderColor: 'var(--jf-accent-border)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Clapperboard
                    className="h-4 w-4"
                    style={{ color: 'var(--jf-cyan)' }}
                  />
                  <span>{plan.collectionTitle}</span>
                </div>
                <p
                  className="mt-1 text-xs leading-relaxed"
                  style={{ color: 'var(--jf-text-muted)' }}
                >
                  {plan.curatorialNote}
                </p>
              </div>
              <span
                className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: 'var(--jf-violet-soft)',
                  color: 'var(--jf-violet)',
                }}
              >
                {plan.moodTag}
              </span>
            </div>

            {/* Featured Film Card */}
            <div
              className="space-y-2 rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--jf-surface)',
                borderColor: 'var(--jf-border)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold">
                    <Film className="h-3.5 w-3.5" style={{ color: 'var(--jf-violet)' }} />
                    <span>{plan.featuredFilm.title}</span>
                  </div>
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--jf-text-muted)' }}>
                    {plan.featuredFilm.year} · {plan.featuredFilm.director} ·{' '}
                    {plan.featuredFilm.runtimeMin} min ·{' '}
                    {plan.featuredFilm.genres.join(', ')}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400">
                  <Star className="h-3 w-3 fill-current" />
                  {plan.featuredFilm.rating.toFixed(1)}
                </span>
              </div>
              <p className="text-xs leading-relaxed">{plan.featuredFilm.overview}</p>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
                <span
                  className="rounded px-1.5 py-0.5"
                  style={{
                    backgroundColor: 'var(--jf-accent-soft)',
                    color: 'var(--jf-cyan)',
                  }}
                >
                  {plan.featuredFilm.videoCodec}
                </span>
                <span
                  className="rounded px-1.5 py-0.5"
                  style={{
                    backgroundColor: 'var(--jf-violet-soft)',
                    color: 'var(--jf-violet)',
                  }}
                >
                  {plan.featuredFilm.audioCodec}
                </span>
              </div>
            </div>

            {/* Double-Feature Pairing */}
            <div
              className="rounded-xl border p-3 text-xs"
              style={{
                backgroundColor: 'var(--jf-surface)',
                borderColor: 'var(--jf-border)',
              }}
            >
              <div
                className="text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--jf-cyan)' }}
              >
                Double-Feature Companion
              </div>
              <div className="mt-0.5 font-semibold">{plan.doubleFeatureTitle}</div>
              <p className="mt-1 text-[11px]" style={{ color: 'var(--jf-text-muted)' }}>
                {plan.pairingReason}
              </p>
            </div>

            {/* Film Study Notes */}
            <div className="space-y-1">
              <div
                className="text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--jf-text-muted)' }}
              >
                Watch Party &amp; Study Prompts ({plan.watchOrderNotes.length})
              </div>
              <ul className="space-y-1 text-xs">
                {plan.watchOrderNotes.map((note, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border px-2.5 py-1.5"
                    style={{
                      backgroundColor: 'var(--jf-surface)',
                      borderColor: 'var(--jf-border)',
                    }}
                  >
                    {note}
                  </li>
                ))}
              </ul>
            </div>

            {/* 1-click Save to Library */}
            <button
              type="button"
              data-testid="jf-ai-save-btn"
              onClick={handleSaveToLibrary}
              className="jf-gradient-bg flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white"
            >
              <PlusCircle className="h-4 w-4" />
              <span>Add Curated Film &amp; Double-Feature to Library</span>
            </button>

            {savedItem && (
              <div
                className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--jf-emerald-soft)',
                  color: 'var(--jf-emerald)',
                }}
              >
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Added “{savedItem.title}” to your Jellyfin Library.</span>
                </div>
                {onOpenInTheater && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInTheater(savedItem.id);
                      onClose();
                    }}
                    className="shrink-0 underline"
                  >
                    Open Theater
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
