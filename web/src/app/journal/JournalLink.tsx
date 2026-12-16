import { useLocation, useNavigate } from 'react-router';
import { CalendarDays } from 'lucide-react';
import { RowIconBox, kindIconProps } from '../sidebar/PageGlyph';

/** Sidebar entry that opens the space's Logseq-style daily Journal stream. */
export function JournalLink({ space, onNavigate }: { space: string; onNavigate?: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const href = `/s/${encodeURIComponent(space)}/journal`;
  const active = location.pathname === href || location.pathname === `/s/${space}/journal`;
  return (
    <button
      type="button"
      onClick={() => {
        navigate(href, { state: { jumpToToday: Date.now() } });
        onNavigate?.();
      }}
      aria-current={active ? 'page' : undefined}
      title="Daily journal (⌘J / Ctrl+J)"
      className={`flex w-full items-center gap-2 rounded-md py-2 pl-1 pr-2 text-left text-[13px] leading-5 md:py-[3px] ${
        active
          ? 'bg-white font-medium text-neutral-950 shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-neutral-200/90 dark:bg-white/[0.08] dark:text-white dark:shadow-none dark:ring-white/10'
          : 'text-neutral-800 hover:bg-neutral-200/60 dark:text-neutral-200 dark:hover:bg-white/[0.06]'
      }`}
    >
      <RowIconBox>
        <CalendarDays {...kindIconProps} />
      </RowIconBox>
      <span className="min-w-0 flex-1 truncate">Journal</span>
      {/* The shortcut hint rides on the right, as the Search row's ⌘K does
          (owner, 16.12); hidden on phones, where there is no keyboard. */}
      <kbd className="shrink-0 font-sans text-[11px] text-neutral-400 max-md:hidden">
        {/Mac|iPhone|iPad/.test(navigator.platform ?? navigator.userAgent) ? '⌘J' : 'Ctrl+J'}
      </kbd>
    </button>
  );
}
