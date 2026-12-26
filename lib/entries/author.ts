import type { ChangeVia } from '@/types/entry-history';

/** An API key, the way a line keeps it. */
export interface KeyRef {
  id: string;
  name: string;
}

/** Who writes an entry, and how. Every function that writes one asks for it. */
export type Author =
  | { via: Exclude<ChangeVia, 'capture' | 'api' | 'agent'> }
  | { via: 'capture' | 'api'; key: KeyRef }
  /** `sent`: the text of the request, as it came. */
  | { via: 'agent'; key: KeyRef; sent: string };

export type AgentAuthor = Extract<Author, { via: 'agent' }>;
