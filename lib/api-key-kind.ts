/** The start of a key is its type. Every key for an agent starts with this. */
export const AGENT_KEY_PREFIX = 'fa_agent_';

export function isAgentKey(key: string): boolean {
  return key.startsWith(AGENT_KEY_PREFIX);
}

/** The keys a request carries, in the order they are tried: X-API-Key, then Bearer. No empty ones. */
export function sentKeys(request: Request): string[] {
  const authorization = request.headers.get('authorization') ?? '';
  const bearer = authorization.toLowerCase().startsWith('bearer ')
    ? authorization.slice(7).trim()
    : '';
  return [request.headers.get('x-api-key') ?? '', bearer].filter(
    (key) => key !== '',
  );
}
