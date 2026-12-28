import { ChevronRight, Sparkle, TrendingUp, Wrench } from 'lucide-react';

import { GoLink } from '@/components/shortcuts/page-change';
import type { Release } from '@/config/whats-new';
import { cn } from '@/lib/utils';

/**
 * The kinds of change, the most important first. None is lime, green, red or
 * periwinkle: in the app these mean main button, income, expense, investment.
 */
const GROUPS = [
  {
    key: 'added',
    label: 'Nuevo',
    icon: Sparkle,
    color: 'text-amber-700 dark:text-amber-400',
  },
  {
    key: 'improved',
    label: 'Mejoras',
    icon: TrendingUp,
    color: 'text-blue-700 dark:text-blue-400',
  },
  {
    key: 'fixed',
    label: 'Arreglos',
    icon: Wrench,
    color: 'text-violet-700 dark:text-violet-400',
  },
] as const;

/** "27 dic". */
function dayText(date: string): string {
  return new Date(date).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/** The releases as a timeline: the date on the left, on a phone on top. */
export function WhatsNew({ releases }: { releases: Release[] }) {
  return (
    <ol>
      {releases.map((release, index) => (
        <ReleaseItem
          key={`${release.date} ${release.title}`}
          release={release}
          isLatest={index === 0}
          isNewDay={index === 0 || release.date !== releases[index - 1].date}
        />
      ))}
    </ol>
  );
}

function ReleaseItem({
  release,
  isLatest,
  isNewDay,
}: {
  release: Release;
  isLatest: boolean;
  isNewDay: boolean;
}) {
  const { date, title, href } = release;
  const groups = GROUPS.filter(({ key }) => release[key]);
  return (
    <li className="relative pb-7 pl-7 last:pb-0 sm:pl-[116px]">
      <span
        aria-hidden
        className="absolute -bottom-1 left-2 top-[19px] w-px bg-hairline-strong sm:left-[95px]"
      />
      <span
        aria-hidden
        className={cn(
          'absolute left-[3px] top-1.5 h-[11px] w-[11px] rounded-full border-2 border-current sm:left-[90px]',
          groups[0]?.color,
          isLatest && 'bg-current ring-4 ring-current/25',
        )}
      />

      <time
        dateTime={date}
        className={
          isNewDay
            ? 'num block text-[13px] leading-[23px] text-subtle sm:absolute sm:left-0 sm:top-0 sm:w-[76px] sm:text-right sm:text-[15px] sm:font-medium sm:text-foreground'
            : 'sr-only'
        }
      >
        {dayText(date)}{' '}
        <span className="sm:block sm:text-[13px] sm:font-normal sm:leading-4 sm:text-subtle">
          {date.slice(0, 4)}
        </span>
      </time>

      <div className="flex flex-wrap items-center gap-x-2.5">
        <h2 className="text-[17px] font-semibold leading-[23px] tracking-[-0.02em]">
          {href ? (
            <GoLink
              href={href}
              tabIndex={0} // Safari skips a link without it.
              className="group -mx-1 rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {title}
              <ChevronRight
                aria-hidden
                className="ml-0.5 inline h-4 w-4 text-faint transition-colors group-hover:text-foreground"
              />
            </GoLink>
          ) : (
            title
          )}
        </h2>
        {isLatest && (
          <span className="rounded-full bg-surface-3 px-2.5 py-0.5 text-[12px] font-medium">
            Última
          </span>
        )}
      </div>

      {groups.map(({ key, label, icon: Icon, color }) => (
        <div key={key} className="mt-2.5">
          <h3
            className={cn(
              'flex items-center gap-1.5 text-[13px] font-semibold',
              color,
            )}
          >
            <Icon aria-hidden className="h-3.5 w-3.5" />
            {label}
          </h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[15px] text-foreground/80 marker:text-faint">
            {release[key]?.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ))}
    </li>
  );
}
