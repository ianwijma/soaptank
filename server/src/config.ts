/**
 * The backend's configuration. Everything comes from environment variables (plan, section 4,
 * "Backend": configuration by environment variables), read once at start-up and refused with a
 * message that names the variable when it is wrong. Nothing in the repository holds a secret.
 *
 * The address the backend is reached at (`soaptank-api.wijma.cloud` now, `api.soaptank.net` at
 * launch, decision 10) is not read here: Cloudflare and the cluster decide it, so changing it
 * changes no code. A later row that needs the address or the game's origin adds its variable.
 */
export interface Config {
  /** TCP port to listen on. */
  port: number;
  /** Interface to listen on. The container needs every interface. */
  host: string;
  /** Path of the one SQLite file, or `:memory:` for a database that lives only for the process. */
  databasePath: string;
}

export const DEFAULT_PORT = 8080;
export const DEFAULT_HOST = '0.0.0.0';
export const DEFAULT_DATABASE_PATH = './data/soaptank.sqlite';

type Env = Readonly<Record<string, string | undefined>>;

/** An unset or empty variable is the same as not set. */
function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

export function readConfig(env: Env = process.env): Config {
  const rawPort = read(env, 'PORT');
  let port = DEFAULT_PORT;
  if (rawPort !== undefined) {
    port = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : Number.NaN;
    if (!(port >= 1 && port <= 65535))
      throw new Error(`PORT must be a whole number from 1 to 65535, got "${rawPort}".`);
  }
  return {
    port,
    host: read(env, 'HOST') ?? DEFAULT_HOST,
    databasePath: read(env, 'DATABASE_PATH') ?? DEFAULT_DATABASE_PATH,
  };
}
