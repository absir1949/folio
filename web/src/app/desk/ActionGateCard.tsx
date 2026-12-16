import { useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, Sparkles } from 'lucide-react';
import type { ActionGate, ActionGateButton } from '@shared/contracts';
import { AssistantMessageContent } from '../assistant/AssistantMessageContent';

export interface ActionGateCardProps {
  gate: ActionGate;
  resolving?: boolean;
  onResolve: (gateId: string, action: ActionGateButton, note: string) => void;
  onOpenPage?: (pageId: string) => void;
}

function buttonClasses(style: ActionGateButton['style']): string {
  if (style === 'primary') {
    return 'bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200';
  }
  if (style === 'danger') {
    return 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70';
  }
  return 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-white/15 dark:bg-white/5 dark:text-neutral-200 dark:hover:bg-white/10';
}

/**
 * Generic "Needs You" decision card rendered inside a Desk Discussion/Session.
 * Displays an agent-defined headline, Markdown summary, optional linked doc or
 * interactive Artifact preview trigger, and custom action buttons.
 */
export function ActionGateCard({ gate, resolving = false, onResolve, onOpenPage }: ActionGateCardProps) {
  const [note, setNote] = useState('');
  const isResolved = gate.status === 'resolved';
  const chosen = gate.actions.find((a) => a.id === gate.chosenActionId);

  return (
    <div
      className={`my-5 rounded-2xl border p-4 transition-colors ${
        isResolved
          ? 'border-neutral-200/80 bg-neutral-50/60 dark:border-white/10 dark:bg-white/[0.03]'
          : 'border-amber-300/80 bg-amber-50/40 shadow-xs dark:border-amber-500/30 dark:bg-amber-950/15'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isResolved ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              Decided: {chosen?.label ?? gate.chosenActionId}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <Sparkles className="h-3 w-3" />
              Needs You
            </span>
          )}
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{gate.title}</h3>
        </div>

        {gate.pageId && onOpenPage && (
          <button
            type="button"
            onClick={() => onOpenPage(gate.pageId!)}
            className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/15 dark:bg-white/5 dark:text-neutral-200 dark:hover:bg-white/10"
          >
            <ExternalLink className="h-3 w-3" />
            <span>Open preview</span>
          </button>
        )}
      </div>

      {gate.summary && (
        <div className="mt-2.5 text-[13.5px] leading-relaxed text-neutral-700 dark:text-neutral-300">
          <AssistantMessageContent text={gate.summary} />
        </div>
      )}

      {!isResolved ? (
        <div className="mt-3.5 flex flex-col gap-2.5">
          <input
            type="text"
            value={note}
            disabled={resolving}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional note or adjustment..."
            aria-label="Decision note"
            className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs text-neutral-800 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none disabled:opacity-50 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-200"
          />
          <div className="flex flex-wrap items-center gap-2">
            {gate.actions.map((action) => (
              <button
                key={action.id}
                type="button"
                disabled={resolving}
                onClick={() => onResolve(gate.id, action, note.trim())}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors disabled:opacity-50 ${buttonClasses(action.style)}`}
              >
                {resolving && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-col gap-1 text-xs text-neutral-500 dark:text-neutral-400">
          {gate.resolutionNote && <p>Note: {gate.resolutionNote}</p>}
          {gate.webhookResult && (
            <p className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
              Executor: {gate.webhookResult}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
