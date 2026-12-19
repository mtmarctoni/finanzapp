import type { TagMatch } from '@/lib/search-text';

// Re-export types from the centralized types folder
// This file is kept for backward compatibility
export * from '../types/finance';
export * from '../types/api';

export interface GetEntriesOptions {
  search?: string;
  accion?: string;
  from?: string;
  to?: string;
  /** Only entries carrying these exact tags. */
  tags?: string[];
  /** 'all' (default): every tag; 'any': at least one. */
  tagMatch?: TagMatch;
  page?: number;
  itemsPerPage?: number;
  sortBy?:
    | 'fecha'
    | 'accion'
    | 'que'
    | 'tipo'
    | 'plataforma_pago'
    | 'cantidad'
    | 'quien';
  sortOrder?: 'asc' | 'desc';
}
