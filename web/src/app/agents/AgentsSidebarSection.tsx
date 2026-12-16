import { Link, useMatch, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bot, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { api } from '../api';
import { useLocalStorage } from '../hooks';
import { RowIconBox, kindIconProps } from '../sidebar/PageGlyph';

const ROW_BASE = 'flex w-full items-center gap-2 rounded-md py-2 pl-1 pr-2 text-left text-[13px] leading-5 md:py-[3px]';
const ROW_ACTIVE =
  'bg-white font-medium text-neutral-950 shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-neutral-200/90 dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:ring-white/10';
const ROW_IDLE = 'text-neutral-800 hover:bg-neutral-200/60 dark:text-neutral-200 dark:hover:bg-white/[0.06]';

export interface AgentsSidebarSectionProps {
  space: string;
  onNavigate?: () => void;
}

/**
 * Unified Agents sidebar section directly under Journal and Desk.
 * Expands inline to list all agents (with scope/runtime indicators) and
 * provides a quick "+" button to create a new agent.
 */
export function AgentsSidebarSection({ space, onNavigate }: AgentsSidebarSectionProps) {
  const navigate = useNavigate();
  const match = useMatch('/s/:space/agents/:agentId');
  const activeAgentId = match?.params.agentId ?? null;
  const [expanded, setExpanded] = useLocalStorage('folio:sidebar-agents-open', true);

  const agentsQuery = useQuery({
    queryKey: ['agents'],
    queryFn: () => api.listAgents(),
    staleTime: 30_000,
  });

  const agents = agentsQuery.data?.items ?? [];

  return (
    <div className="flex flex-col">
      <div className="group flex items-center">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={`${ROW_BASE} ${ROW_IDLE} flex-1`}
        >
          <RowIconBox>
            <Bot {...kindIconProps} />
          </RowIconBox>
          <span className="min-w-0 flex-1 truncate text-left">Agents</span>
          {agents.length > 0 && (
            <span className="text-[11px] tabular-nums text-neutral-400 dark:text-neutral-500">
              {agents.length}
            </span>
          )}
          {expanded ? (
            <ChevronDown size={13} className="shrink-0 text-neutral-400" aria-hidden="true" />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-neutral-400" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setExpanded(true);
            navigate(`/s/${encodeURIComponent(space)}/agents/new`);
            onNavigate?.();
          }}
          title="New agent"
          aria-label="New agent"
          className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-800 dark:hover:bg-white/10 dark:hover:text-neutral-100"
        >
          <Plus size={13} />
        </button>
      </div>

      {expanded && (
        <ul className="mt-0.5 flex flex-col gap-px pl-4">
          {agents.map((agent) => {
            const isActive = activeAgentId === agent.id;
            const inSpace = agent.scope === 'global' || agent.spaces.includes(space);
            return (
              <li key={agent.id}>
                <Link
                  to={`/s/${encodeURIComponent(space)}/agents/${encodeURIComponent(agent.id)}`}
                  onClick={onNavigate}
                  aria-current={isActive ? 'page' : undefined}
                  title={`${agent.name} — ${agent.role}`}
                  className={`${ROW_BASE} ${isActive ? ROW_ACTIVE : ROW_IDLE} ${inSpace ? '' : 'opacity-55'}`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: agent.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                  {agent.runtime === 'external' && (
                    <span className="shrink-0 rounded bg-neutral-200/80 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                      EXT
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
