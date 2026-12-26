/**
 * Is this the database on this computer? Shared by next.config.mjs, the app
 * (lib/db-local.ts) and the tests. Plain ESM, so next.config.mjs can import it.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * With these parameters the address names one host and the driver connects to
 * another one.
 */
const OTHER_HOST = new Set(['host', 'hostaddr']);

/**
 * True when the connection string targets a database on this machine.
 *
 * @param {string} connectionString
 * @returns {boolean}
 */
export function isLocalConnectionString(connectionString) {
  const scheme = /^postgres(ql)?:\/\//i;
  if (!scheme.test(connectionString)) return false;
  let url;
  try {
    // The parser leaves the host of an unknown scheme as it is, so take http.
    url = new URL(connectionString.replace(scheme, 'http://'));
  } catch {
    return false;
  }
  for (const key of url.searchParams.keys()) {
    if (OTHER_HOST.has(key.toLowerCase())) return false;
  }
  return LOCAL_HOSTS.has(url.hostname);
}
