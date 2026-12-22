import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Film,
  ListVideo,
  Loader2,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  runCinemaCopilotStream,
  type CinemaCopilotContext,
  type CinemaCopilotMode,
} from '@/nimi/cinema-copilot';

interface CinemaCopilotDrawerProps {
  readonly open: boolean;
  readonly initialMode: CinemaCopilotMode;
  readonly context: CinemaCopilotContext;
  readonly resetNonce?: number;
  readonly sessionEpochRef?: React.RefObject<number>;
  readonly onClose: () => void;
}

const MODE_META: Record<
  CinemaCopilotMode,
  {
    readonly label: string;
    readonly icon: React.ReactNode;
    readonly placeholder: string;
    readonly presets: readonly string[];
  }
> = {
  'tonights-pick': {
    label: "Tonight's Pick",
    icon: <Film className="h-3.5 w-3.5" />,
    placeholder:
      'Describe your mood, available time (e.g. under 110 min), or who is watching tonight...',
    presets: [
      'Something atmospheric under 2 hours from my library',
      'Pick a high-rated unwatched movie for tonight',
      'Light, smart comfort watch after a long day',
    ],
  },
  'episode-recap': {
    label: 'Previously On...',
    icon: <BookOpen className="h-3.5 w-3.5" />,
    placeholder:
      'Ask for a spoiler-free recap up to your current Jellyfin episode or watch position...',
    presets: [
      'Spoiler-free recap up to where I left off',
      'Remind me of the key plot threads before I press Play',
      'Summarize my in-progress shows without spoiling upcoming episodes',
    ],
  },
  'watch-queue': {
    label: 'Watch Queue',
    icon: <ListVideo className="h-3.5 w-3.5" />,
    placeholder:
      'Ask for a double-feature, mini-marathon, or weekend queue from your connected server...',
    presets: [
      'Build a 2-title double feature from my Jellyfin shelves',
      'Order my Continue Watching list into a weekend catch-up plan',
      'Create a themed 3-item Friday evening lineup',
    ],
  },
};

export const CinemaCopilotDrawer: React.FC<CinemaCopilotDrawerProps> = ({
  open,
  initialMode,
  context,
  resetNonce = 0,
  sessionEpochRef,
  onClose,
}) => {
  const [mode, setMode] = useState<CinemaCopilotMode>(initialMode);
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<{ readonly text: string; readonly isError: boolean } | null>(
    null,
  );
  const abortRef = useRef<AbortController | null>(null);
  const requestEpochRef = useRef(0);
  const outputRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!open) {
      requestEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      setRunning(false);
    }
  }, [open]);

  useEffect(() => {
    if (resetNonce === 0) return;
    requestEpochRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setOutput('');
    setNotice(null);
  }, [resetNonce]);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output]);

  useEffect(() => {
    return () => {
      requestEpochRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  if (!open) {
    return null;
  }

  const activeMeta = MODE_META[mode];

  const handleGenerate = async () => {
    if (running || abortRef.current) return;
    setNotice(null);
    setOutput('');
    setRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const capturedSessionEpoch = sessionEpochRef?.current ?? 0;
    const capturedRequestEpoch = ++requestEpochRef.current;
    const isStale = () =>
      abortRef.current !== controller
      || requestEpochRef.current !== capturedRequestEpoch
      || (sessionEpochRef !== undefined && sessionEpochRef.current !== capturedSessionEpoch);

    try {
      const outcome = await runCinemaCopilotStream({
        mode,
        prompt,
        context,
        signal: controller.signal,
        onDelta: (_delta, accumulated) => {
          if (!isStale()) {
            setOutput(accumulated);
          }
        },
      });

      if (isStale()) {
        return;
      }

      if (outcome.status === 'completed') {
        setOutput(outcome.text);
      } else if (outcome.status === 'connection-required') {
        setNotice({
          text: 'Connect to Nimi Runtime and configure the Cinema Copilot (curator) model in Nimi Center to generate recommendations. Your Jellyfin server session remains unaffected.',
          isError: false,
        });
      } else if (outcome.status === 'cancelled') {
        setNotice({ text: 'Generation stopped.', isError: false });
      } else {
        setNotice({ text: outcome.message, isError: true });
      }
    } catch (error) {
      if (isStale()) {
        return;
      }
      setNotice({
        text: error instanceof Error ? error.message : 'Cinema Copilot request failed.',
        isError: true,
      });
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="jf-copilot-title"
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside className="flex h-full w-full max-w-lg flex-col border-l border-[var(--jf-border)] bg-[var(--jf-surface)] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--jf-border)] px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--jf-cyan)]" />
              <h2 id="jf-copilot-title" className="m-0 text-base font-bold text-[var(--jf-text)]">
                Cinema Copilot
              </h2>
              <kbd className="rounded border border-[var(--jf-border-strong)] bg-[var(--jf-surface-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--jf-text-muted)]">
                Alt+J
              </kbd>
            </div>
            <p className="mt-1 text-xs text-[var(--jf-text-muted)]">
              AI-generated guidance grounded in live metadata from{' '}
              <strong className="text-[var(--jf-text)]">{context.serverName}</strong> (
              {context.libraries.length} libraries, {context.continueWatching.length} resuming).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Cinema Copilot"
            className="rounded-lg p-1.5 text-[var(--jf-text-muted)] hover:bg-[var(--jf-surface-hover)] hover:text-[var(--jf-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--jf-surface-muted)] p-1">
            {(Object.keys(MODE_META) as CinemaCopilotMode[]).map((key) => {
              const entry = MODE_META[key];
              const active = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--jf-surface)] text-[var(--jf-text)] shadow-sm'
                      : 'text-[var(--jf-text-muted)] hover:text-[var(--jf-text)]'
                  }`}
                >
                  {entry.icon}
                  <span className="truncate">{entry.label}</span>
                </button>
              );
            })}
          </div>

          {context.focusedItem && (
            <div className="rounded-xl border border-[var(--jf-border)] bg-[var(--jf-bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--jf-text-muted)]">
              Context focus:{' '}
              <span className="font-semibold text-[var(--jf-text)]">
                {context.focusedItem.SeriesName
                  ? `${context.focusedItem.SeriesName} — ${context.focusedItem.Name}`
                  : context.focusedItem.Name}
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {activeMeta.presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setPrompt(preset)}
                className="rounded-full border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] px-2.5 py-1 text-left text-xs text-[var(--jf-text-muted)] hover:border-[var(--jf-cyan)] hover:text-[var(--jf-text)]"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="jf-copilot-prompt" className="sr-only">
              Cinema Copilot prompt
            </label>
            <textarea
              id="jf-copilot-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={activeMeta.placeholder}
              className="w-full resize-y rounded-xl border border-[var(--jf-border-strong)] bg-[var(--jf-bg-elevated)] p-3 text-sm text-[var(--jf-text)] placeholder:text-[var(--jf-text-muted)]/60 focus:border-[var(--jf-cyan)] focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={running}
                className="inline-flex items-center gap-1.5 rounded-xl jf-gradient-bg px-4 py-2 text-sm font-semibold text-white shadow hover:opacity-95 disabled:opacity-50"
              >
                {running ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {running ? 'Curating...' : `Run ${activeMeta.label}`}
              </button>
              {running && (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--jf-border-strong)] px-3 py-2 text-xs font-medium text-[var(--jf-text)] hover:bg-[var(--jf-surface-hover)]"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </button>
              )}
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                notice.isError
                  ? 'border-rose-500/35 bg-[var(--jf-rose-soft)] text-[var(--jf-rose)]'
                  : 'border-amber-500/35 bg-[var(--jf-amber-soft)] text-[var(--jf-amber)]'
              }`}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
          )}

          {(output || running) && (
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--jf-text-muted)]">
                AI Output · Grounded in {context.serverName}
              </div>
              <pre
                ref={outputRef}
                className="jf-copilot-output m-0 rounded-xl border border-[var(--jf-border)] bg-[var(--jf-bg-elevated)] p-3.5 font-sans text-sm leading-relaxed text-[var(--jf-text)]"
              >
                {output || 'Querying Nimi Runtime...'}
              </pre>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
