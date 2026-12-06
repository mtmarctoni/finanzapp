/**
 * Next.js runs `register` once when a server instance starts.
 *
 * It points the Neon driver at the local proxy when POSTGRES_URL names
 * localhost (see lib/db-local.ts). With a Neon connection string, as in
 * production, it changes nothing.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { configureLocalDatabase } = await import('@/lib/db-local');
  configureLocalDatabase();
}
