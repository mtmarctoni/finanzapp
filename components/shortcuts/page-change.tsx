'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useTransition,
} from 'react';

/** Runs a page change. Outside the provider nothing marks the page. */
const StartChange = createContext((change: () => void) => change());

/**
 * The old page stays on screen, and listens to the keys, until the next one is
 * there. Meanwhile it is marked as busy, so that no key acts on it. The mark is
 * kept here: a link can disappear at once, with the window it is in.
 */
export function PageChangeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [changing, startChange] = useTransition();

  useLayoutEffect(() => {
    if (!changing) return;
    const main = document.querySelector('main');
    main?.setAttribute('aria-busy', 'true');
    return () => main?.removeAttribute('aria-busy');
  }, [changing]);

  return <StartChange value={startChange}>{children}</StartChange>;
}

/** Opens an address, also the same list with another search, page or order. */
export function useGoTo(): (href: string) => void {
  const startChange = useContext(StartChange);
  const router = useRouter();
  return useCallback(
    (href) => startChange(() => router.push(href)),
    [startChange, router],
  );
}

/** A link that opens its address with `useGoTo`. */
export function GoLink({
  href,
  ...props
}: Omit<React.ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {
  href: string;
}) {
  const goTo = useGoTo();
  return (
    <Link
      {...props}
      href={href}
      onNavigate={(event) => {
        event.preventDefault();
        goTo(href);
      }}
    />
  );
}
