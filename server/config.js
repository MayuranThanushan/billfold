const { env } = process;

export const config = {
  port: Number(env.PORT) || 4000,
  databaseUrl: env.DATABASE_URL,
  dataDir: env.DATA_DIR || 'data/db',
  trustProxy: Number(env.TRUST_PROXY) || 0,
  allowSignup: env.ALLOW_SIGNUP !== 'false',
};

// Hosting platforms wipe local disks on each deploy, so silently falling back
// to a local database in production would lose a company's records.
if (env.NODE_ENV === 'production' && !env.DATABASE_URL && !env.DATA_DIR) {
  console.error('Set DATABASE_URL to a Postgres database (or DATA_DIR to a folder on a permanent disk).');
  process.exit(1);
}
