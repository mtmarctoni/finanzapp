/** Opens a record to edit it. `query` is the search of the list, as in the address. */
export function editHref(id: string, query: string): string {
  return query
    ? `/edit/${id}?volver=${encodeURIComponent(query)}`
    : `/edit/${id}`;
}

/**
 * Where to go after the edit. Only a search can be given, not a path, so the
 * address cannot send anyone somewhere else.
 */
export function listAfterEdit(volver: string | string[] | undefined): string {
  if (volver === 'capturas') return '/records/captures';
  return typeof volver === 'string' && volver.startsWith('?')
    ? `/records${volver}`
    : '/records';
}
