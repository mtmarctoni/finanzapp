'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

import { QuickAddSheet } from './quick-add-sheet';

type QuickAddContextValue = {
  open: () => void;
  close: () => void;
  isOpen: boolean;
};

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

/**
 * Owns the one quick-add sheet in the app, so the tab bar button, the sidebar
 * button and any page CTA all open the same instance.
 */
export function QuickAddProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  // The back button leaves the page the window was opened on. A page that was
  // asked for before the window opened only arrives late: closing for it would
  // throw away what is typed.
  useEffect(() => {
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [close]);

  return (
    <QuickAddContext.Provider value={{ open, close, isOpen }}>
      {children}
      <QuickAddSheet open={isOpen} onClose={close} />
    </QuickAddContext.Provider>
  );
}

export function useQuickAdd() {
  const ctx = useContext(QuickAddContext);
  if (!ctx) throw new Error('useQuickAdd must be used inside QuickAddProvider');
  return ctx;
}
