/** Opens a record to edit it. `query` is the search of the list, as in the address. */
export function editHref(id: string, query: string): string {
  return query
    ? `/edit/${id}?volver=${encodeURIComponent(query)}`
    : `/edit/${id}`;
}

/**
 * Where to go after the edit. Only a search or a month of Recurrentes can be
 * given, not a path, so the address cannot send anyone somewhere else.
 */
export function listAfterEdit(volver: string | string[] | undefined): string {
  if (volver === 'capturas') return '/records/captures';
  if (typeof volver !== 'string') return '/records';
  if (/^mes:\d{4}-(0[1-9]|1[0-2])$/.test(volver)) {
    return `/recurring?mes=${volver.slice(4)}`;
  }
  return volver.startsWith('?') ? `/records${volver}` : '/records';
}
