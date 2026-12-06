/**
 * Connection-string host checks shared by the app (lib/db-local.ts) and the
 * database scripts (scripts/db). Pure, so they can be unit tested without
 * loading a database driver.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Extract the host name from a Postgres connection string, or `null` when it
 * cannot be parsed. The scheme is swapped for `http` first because the WHATWG
 * URL parser leaves the host of unknown schemes such as `postgres:` opaque.
 */
export function hostFromConnectionString(
  connectionString: string,
): string | null {
  try {
    const url = new URL(
      connectionString.replace(/^postgres(ql)?:\/\//, 'http://'),
    );
    return url.hostname || null;
  } catch {
    return null;
  }
}

/** True when `host` is the loopback interface of this machine. */
export function isLocalHost(host: string | null | undefined): boolean {
  if (!host) return false;
  return LOCAL_HOSTS.has(host.toLowerCase());
}

/** True when the connection string targets a database on this machine. */
export function isLocalConnectionString(connectionString: string): boolean {
  return isLocalHost(hostFromConnectionString(connectionString));
}
