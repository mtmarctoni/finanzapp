/**
 * Connection-string host checks, shared by next.config.mjs, the app
 * (lib/db-local.ts) and the database scripts (scripts/db). Plain ESM with
 * JSDoc types so next.config.mjs can import it; pure, so it is unit tested
 * without a database driver.
 *
 * The scripts additionally compare the result with the host the Neon driver
 * itself resolves (scripts/db/target.ts), so this parser and the connection
 * can never disagree.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Query parameters that libpq, and the pg parser inside the Neon driver,
 * use to replace the host in the URL authority. A connection string carrying
 * them could pass a check on the authority while connecting elsewhere.
 */
const HOST_OVERRIDE_PARAMS = new Set(['host', 'hostaddr']);

/**
 * Read the host a Postgres connection string targets, or say why it cannot
 * be trusted.
 *
 * @param {string} connectionString
 * @returns {{ host: string, problem: null } | { host: null, problem: string }}
 */
export function parseConnectionHost(connectionString) {
  if (!/^postgres(ql)?:\/\//i.test(connectionString)) {
    return {
      host: null,
      problem: 'it does not start with postgres:// or postgresql://',
    };
  }
  let url;
  try {
    // The WHATWG parser leaves the host of unknown schemes opaque, so swap
    // the scheme for http before parsing.
    url = new URL(connectionString.replace(/^postgres(ql)?:\/\//i, 'http://'));
  } catch {
    return { host: null, problem: 'it is not a valid URL' };
  }
  for (const key of url.searchParams.keys()) {
    if (HOST_OVERRIDE_PARAMS.has(key.toLowerCase())) {
      return {
        host: null,
        problem: `it has a "${key}" parameter, which can redirect the connection to another host`,
      };
    }
  }
  if (!url.hostname) {
    return { host: null, problem: 'it names no host' };
  }
  return { host: url.hostname.toLowerCase(), problem: null };
}

/**
 * The host a connection string targets, or `null` when it cannot be trusted
 * (see parseConnectionHost).
 *
 * @param {string} connectionString
 * @returns {string | null}
 */
export function hostFromConnectionString(connectionString) {
  return parseConnectionHost(connectionString).host;
}

/**
 * True when `host` is the loopback interface of this machine.
 *
 * @param {string | null | undefined} host
 * @returns {boolean}
 */
export function isLocalHost(host) {
  if (!host) return false;
  return LOCAL_HOSTS.has(host.toLowerCase());
}

/**
 * True when the connection string targets a database on this machine.
 *
 * @param {string} connectionString
 * @returns {boolean}
 */
export function isLocalConnectionString(connectionString) {
  return isLocalHost(hostFromConnectionString(connectionString));
}

/**
 * True for a Neon pooled (PgBouncer) endpoint. Session state such as an
 * advisory lock does not survive between statements there.
 *
 * @param {string} host
 * @returns {boolean}
 */
export function isPoolerHost(host) {
  return /-pooler\./i.test(host);
}
