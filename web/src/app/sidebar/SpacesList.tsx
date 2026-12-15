import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { Home, Layers, Plus } from 'lucide-react';
import { api } from '../api';
import { isStarred, useStars } from '../stars';
import { RowIconBox, kindIconProps } from './PageGlyph';
import { CreateSpaceDialog } from './CreateSpaceDialog';

export interface SpacesListProps {
  current: string;
  onNavigate?: () => void;
}

/**
 * Flat list of all Spaces inside the Vault, rendered directly in the sidebar
 * for 1-click switching (Home first, then starred, then remaining spaces)
 * with a quick `+` button to create a new Vault-backed Space.
 */
export function SpacesList({ current, onNavigate }: SpacesListProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [creating, setCreating] = useState(false);

  const { data } = useQuery({
    queryKey: ['spaces'],
    queryFn: api.listSpaces,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  const { data: stars } = useStars();

  const orderedSpaces = useMemo(() => {
    const spaces = data?.spaces ?? [];
    const home = spaces.filter((s) => s.slug === 'home');
    const rest = spaces.filter((s) => s.slug !== 'home');
    const pinned = rest.filter((s) => isStarred(stars, 'space', s.slug));
    const others = rest.filter((s) => !isStarred(stars, 'space', s.slug));
    return [...home, ...pinned, ...others];
  }, [data, stars]);

  const onJournal = location.pathname === `/s/${encodeURIComponent(current)}/journal` || location.pathname === `/s/${current}/journal`;

  return (
    <div className="mb-4">
      <div className="mb-1 flex items-center justify-between px-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
          Spaces
        </span>
        <button
          type="button"
          onClick={() => setCreating(true)}
          title="New space in vault"
          aria-label="New space"
          className="rounded p-0.5 text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-neutral-800 dark:text-neutral-500 dark:hover:bg-white/[0.08] dark:hover:text-neutral-100"
        >
          <Plus size={13} />
        </button>
      </div>

      <div className="flex flex-col gap-px">
        {orderedSpaces.map((s) => {
          const active = !onJournal && s.slug === current;
          const Icon = s.slug === 'home' ? Home : Layers;
          return (
            <button
              key={s.slug}
              type="button"
              onClick={() => {
                navigate(`/s/${encodeURIComponent(s.slug)}`);
                onNavigate?.();
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-2 rounded-md py-2 pl-1 pr-2 text-left text-[13px] leading-5 md:py-[3px] ${
                active
                  ? 'bg-white font-medium text-neutral-950 shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-neutral-200/90 dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:ring-white/10'
                  : 'text-neutral-800 hover:bg-neutral-200/60 dark:text-neutral-200 dark:hover:bg-white/[0.06]'
              }`}
            >
              <RowIconBox>
                <Icon {...kindIconProps} />
              </RowIconBox>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="shrink-0 text-[11px] text-neutral-400 dark:text-neutral-500">{s.pageCount}</span>
            </button>
          );
        })}
      </div>

      {creating && <CreateSpaceDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
