/**
 * The backend's configuration. Everything comes from environment variables (plan, section 4,
 * "Backend": configuration by environment variables), read once at start-up and refused with a
 * message that names the variable when it is wrong. Nothing in the repository holds a secret.
 *
 * The address the backend is reached at is Cloudflare's and the cluster's business. The login needs
 * the API's own origin and the game's origin, as configuration (`AuthConfig`): no address is
 * written into the code.
 */
export interface Config {
  /** TCP port to listen on. */
  port: number;
  /** Interface to listen on. The container needs every interface. */
  host: string;
  /** Path of the one SQLite file, or `:memory:` for a database that lives only for the process. */
  databasePath: string;
  /**
   * The login, or null when it is not configured: then every address under `/auth/`, `/me/` and
   * `/moderation/` answers 503 and the public reads go on as they are. Previews and a development
   * start have no login (decision 69).
   */
  auth: AuthConfig | null;
  /**
   * `SOAPTANK_BEHIND_CLOUDFLARE` as set, also without a login (decision 197): a preview has no
   * login but sits behind the tunnel, so its feedback limit may count by `CF-Connecting-IP`. Left
   * out when the variable is not set. With a login it equals `auth.behindCloudflare`, and the login
   * routes keep reading their own copy.
   */
  behindCloudflare?: boolean;
  /**
   * Where failures are posted to, when the maintainer has set up a receiver (`monitoring.ts`). Left
   * out (the default): nothing is posted; failures are only in the log. UNCONFIRMED: the variable
   * names `SOAPTANK_ERROR_REPORT_URL` and `SOAPTANK_ERROR_REPORT_TOKEN`.
   */
  errorReport?: { url: string; token?: string };
  /**
   * The Cloudflare zone and the API token that may purge its cache (`cloudflare-purge.ts`), or left
   * out: then nothing is purged and the short cache time is the only fallback. Both variables are
   * set together or none is, and they need the login's `SOAPTANK_API_ORIGIN` (the purge names full
   * addresses). The token is a secret. UNCONFIRMED: the variable names `SOAPTANK_CLOUDFLARE_ZONE_ID`
   * and `SOAPTANK_CLOUDFLARE_PURGE_TOKEN`.
   */
  cachePurge?: { zoneId: string; token: string };
  /**
   * The feedback route's settings (`routes/feedback.ts`), left out unless all four variables are set
   * (decisions 87 and 119): the server then still starts and `POST /api/feedback` answers 503. Three
   * are secrets, the fourth is the repository the reports go to. UNCONFIRMED: the variable names
   * `SOAPTANK_FEEDBACK_GITHUB_TOKEN`, `SOAPTANK_TURNSTILE_SECRET`, `SOAPTANK_FEEDBACK_HASH_SECRET`
   * and `SOAPTANK_FEEDBACK_REPOSITORY`.
   */
  feedback?: FeedbackConfig;
}

/** The three secrets and the repository of the feedback route. */
export interface FeedbackConfig {
  /**
   * The GitHub repository the issues are filed in and the attachments are committed to, as
   * `owner/name` (decision 119). Not a secret.
   */
  repository: string;
  /** A fine-grained GitHub token that may create issues in `soaptank-feedback` (decision 2). */
  githubToken: string;
  /** Cloudflare Turnstile's secret key. */
  turnstileSecret: string;
  /** The key of the HMAC that turns an address into the hash the rate limit counts (decision 86). */
  hashSecret: string;
}

/** The optional variables of the feedback route. */
export const FEEDBACK_VARIABLES = {
  githubToken: 'SOAPTANK_FEEDBACK_GITHUB_TOKEN',
  turnstileSecret: 'SOAPTANK_TURNSTILE_SECRET',
  hashSecret: 'SOAPTANK_FEEDBACK_HASH_SECRET',
  repository: 'SOAPTANK_FEEDBACK_REPOSITORY',
} as const;

/** GitHub's own form: an owner of letters, digits and hyphens, a name of those, dots and underscores. */
const REPOSITORY_FORM = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

/**
 * All three secrets and the repository, or `undefined` when any is missing. A missing one is never
 * an error: the server starts anyway. A repository that is set but is not `owner/name` stops the
 * start, as every other wrong value does, and names the variable.
 */
function readFeedback(env: Env): FeedbackConfig | undefined {
  const githubToken = read(env, FEEDBACK_VARIABLES.githubToken);
  const turnstileSecret = read(env, FEEDBACK_VARIABLES.turnstileSecret);
  const hashSecret = read(env, FEEDBACK_VARIABLES.hashSecret);
  const repository = read(env, FEEDBACK_VARIABLES.repository);
  if (
    repository !== undefined &&
    (!REPOSITORY_FORM.test(repository) || /^\.{1,2}$/.test(repository.split('/')[1]!))
  )
    throw new Error(
      `${FEEDBACK_VARIABLES.repository} must be a GitHub repository as owner/name, got "${repository}".`,
    );
  if (
    githubToken === undefined ||
    turnstileSecret === undefined ||
    hashSecret === undefined ||
    repository === undefined
  )
    return undefined;
  return { repository, githubToken, turnstileSecret, hashSecret };
}

/** The optional variables of the Cloudflare purge. */
export const CLOUDFLARE_ZONE_VARIABLE = 'SOAPTANK_CLOUDFLARE_ZONE_ID';
export const CLOUDFLARE_TOKEN_VARIABLE = 'SOAPTANK_CLOUDFLARE_PURGE_TOKEN';

/**
 * The one way to start without a login in a production container (`NODE_ENV=production`, which the
 * image sets): a forgotten secret must stop the start, not quietly leave the accounts off.
 * UNCONFIRMED: the variable name `SOAPTANK_NO_LOGIN`.
 */
export const NO_LOGIN_VARIABLE = 'SOAPTANK_NO_LOGIN';

/** The optional variables of the error-report hook. */
export const ERROR_REPORT_URL_VARIABLE = 'SOAPTANK_ERROR_REPORT_URL';
export const ERROR_REPORT_TOKEN_VARIABLE = 'SOAPTANK_ERROR_REPORT_TOKEN';

/**
 * What the login and the accounts need (docs/backend-security.md, sections 1, 3 and 8). All six
 * variables are set together or none is. The secret (the Discord client secret) is a Kubernetes Secret in the cluster and
 * never in the repository, the image or a log.
 */
export interface AuthConfig {
  /** The game's origin, exactly (`https://soaptank.wijma.cloud`): the one origin CORS allows. */
  gameOrigin: string;
  /** The API's own origin: the redirect address registered at Discord is `<this>/auth/discord/callback`. */
  apiOrigin: string;
  discordClientId: string;
  /** Secret. */
  discordClientSecret: string;
  /** The Discord user id of the one owner: the owner is this account, never a database row. */
  ownerDiscordId: string;
  /**
   * Whether every request reaches the API through Cloudflare's tunnel, so `CF-Connecting-IP` can be
   * trusted for the per-address counters. False: the address of the connection is used (a direct
   * start, development).
   * UNCONFIRMED: the security document leaves where the address is read from to the build.
   */
  behindCloudflare: boolean;
  /**
   * Where a banned player is sent to appeal: the invite to the Soap Tank Discord server (decision
   * 15: an appeal is a link, nothing more). Not part of the all-or-none rule: `SOAPTANK_APPEAL_URL`
   * replaces the default `DEFAULT_APPEAL_URL` (decision 162). UNCONFIRMED: the variable name.
   */
  appealUrl?: string;
}

/** The optional variable that holds the appeal link. */
export const APPEAL_VARIABLE = 'SOAPTANK_APPEAL_URL';

/** The Soap Tank Discord server, given by the maintainer (decision 162). Public, so it may sit here. */
export const DEFAULT_APPEAL_URL = 'https://discord.gg/TVqJdFJNE9';

/** An https link, no more (a banned player is sent there as it is written). */
function readLink(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an https link, got "${value}".`);
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '')
    throw new Error(`${name} must be an https link, got "${value}".`);
  // The game only shows a link on this host (`safeAppealUrl`): a setting it would drop is refused
  // here, at start, rather than found out when a banned player sees the default instead.
  if (url.hostname !== 'discord.gg' || url.port !== '')
    throw new Error(`${name} must be a link on discord.gg, got "${value}".`);
  return url.href;
}

/** Names of the six variables of the login, in the order they are explained above. */
const AUTH_VARIABLES = {
  gameOrigin: 'SOAPTANK_GAME_ORIGIN',
  apiOrigin: 'SOAPTANK_API_ORIGIN',
  discordClientId: 'SOAPTANK_DISCORD_CLIENT_ID',
  discordClientSecret: 'SOAPTANK_DISCORD_CLIENT_SECRET',
  ownerDiscordId: 'SOAPTANK_OWNER_DISCORD_ID',
  // Required, not defaulted: a forgotten `true` would put every player behind the tunnel's one
  // address into one shared counter, and a forgotten `false` would trust a header anyone could send.
  behindCloudflare: 'SOAPTANK_BEHIND_CLOUDFLARE',
} as const;

export const DEFAULT_PORT = 8080;
export const DEFAULT_HOST = '0.0.0.0';
export const DEFAULT_DATABASE_PATH = './data/soaptank.sqlite';

type Env = Readonly<Record<string, string | undefined>>;

/** An unset or empty variable is the same as not set. */
function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

/**
 * An origin exactly as a browser sends it in `Origin`: scheme, host and port, nothing else.
 * Plain `http` is only for a machine of your own (`localhost`, `127.0.0.1`), for development.
 */
function readOrigin(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an origin such as https://example.com, got "${value}".`);
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  const schemeOk = url.protocol === 'https:' || (url.protocol === 'http:' && local);
  // Never a pattern: a host is letters, digits, dots and hyphens.
  const hostOk = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(url.hostname);
  if (!schemeOk || !hostOk || url.origin !== value)
    throw new Error(
      `${name} must be an https origin with no path, such as https://example.com, got "${value}".`,
    );
  return value;
}

/** `SOAPTANK_BEHIND_CLOUDFLARE` on its own: undefined when unset, else `true` or `false`. */
function readBehindCloudflare(env: Env): boolean | undefined {
  const behind = read(env, AUTH_VARIABLES.behindCloudflare);
  if (behind === undefined) return undefined;
  if (behind !== 'true' && behind !== 'false')
    throw new Error(`${AUTH_VARIABLES.behindCloudflare} must be true or false, got "${behind}".`);
  return behind === 'true';
}

function readAuth(env: Env): AuthConfig | null {
  const values = Object.fromEntries(
    Object.entries(AUTH_VARIABLES).map(([key, name]) => [key, read(env, name)]),
  ) as Record<keyof typeof AUTH_VARIABLES, string | undefined>;
  const missing = Object.entries(AUTH_VARIABLES)
    .filter(([key]) => values[key as keyof typeof AUTH_VARIABLES] === undefined)
    .map(([, name]) => name);
  // None of the login's variables: no login. The flag alone is not a start of one (decision 197).
  const others = Object.keys(AUTH_VARIABLES).length - 1;
  if (
    missing.length === Object.keys(AUTH_VARIABLES).length ||
    (values.behindCloudflare !== undefined &&
      missing.length === others &&
      !missing.includes(AUTH_VARIABLES.behindCloudflare))
  )
    return null;
  if (missing.length > 0)
    throw new Error(
      `The login needs all of its variables or none: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing.`,
    );
  if (!/^\d{1,32}$/.test(values.ownerDiscordId!))
    throw new Error(`${AUTH_VARIABLES.ownerDiscordId} must be a Discord user id (digits only).`);
  const appeal = read(env, APPEAL_VARIABLE);
  const behind = values.behindCloudflare!;
  if (behind !== 'true' && behind !== 'false')
    throw new Error(`${AUTH_VARIABLES.behindCloudflare} must be true or false, got "${behind}".`);
  return {
    gameOrigin: readOrigin(AUTH_VARIABLES.gameOrigin, values.gameOrigin!),
    apiOrigin: readOrigin(AUTH_VARIABLES.apiOrigin, values.apiOrigin!),
    discordClientId: values.discordClientId!,
    discordClientSecret: values.discordClientSecret!,
    ownerDiscordId: values.ownerDiscordId!,
    behindCloudflare: behind === 'true',
    appealUrl: readLink(APPEAL_VARIABLE, appeal ?? DEFAULT_APPEAL_URL),
  };
}

/**
 * `serving: false` is for a run that does not serve: a job (`weekly-pack`, `rollup`) or `backup` /
 * `restore`. It only touches the data file, so it must work in a production container without the
 * login's secrets (a restore after a disaster, a job that has no use for them). Every value that
 * is set is still checked.
 */
export function readConfig(env: Env = process.env, options: { serving?: boolean } = {}): Config {
  const serving = options.serving ?? true;
  const rawPort = read(env, 'PORT');
  let port = DEFAULT_PORT;
  if (rawPort !== undefined) {
    port = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : Number.NaN;
    if (!(port >= 1 && port <= 65535))
      throw new Error(`PORT must be a whole number from 1 to 65535, got "${rawPort}".`);
  }
  const reportUrl = read(env, ERROR_REPORT_URL_VARIABLE);
  const reportToken = read(env, ERROR_REPORT_TOKEN_VARIABLE);
  if (reportUrl === undefined && reportToken !== undefined)
    throw new Error(
      `${ERROR_REPORT_TOKEN_VARIABLE} is set but ${ERROR_REPORT_URL_VARIABLE} is not.`,
    );
  // A header value: visible ASCII only. Anything else makes `fetch` refuse the request and name the
  // value in its message; the value itself is never put in this one.
  if (reportToken !== undefined && !/^[\x21-\x7e]+$/.test(reportToken))
    throw new Error(
      `${ERROR_REPORT_TOKEN_VARIABLE} must be visible ASCII characters with no spaces.`,
    );
  const auth = readAuth(env);
  const behindCloudflare = readBehindCloudflare(env);
  const noLogin = read(env, NO_LOGIN_VARIABLE);
  if (noLogin !== undefined && noLogin !== 'true' && noLogin !== 'false')
    throw new Error(`${NO_LOGIN_VARIABLE} must be true or false, got "${noLogin}".`);
  if (serving && auth === null && read(env, 'NODE_ENV') === 'production' && noLogin !== 'true')
    throw new Error(
      `A production start needs the login's variables (${Object.values(AUTH_VARIABLES).join(', ')}). ` +
        `Set ${NO_LOGIN_VARIABLE}=true to start without a login on purpose.`,
    );
  if (auth !== null && noLogin === 'true')
    throw new Error(`${NO_LOGIN_VARIABLE}=true contradicts the login's variables being set.`);
  const feedback = readFeedback(env);
  const zoneId = read(env, CLOUDFLARE_ZONE_VARIABLE);
  const purgeToken = read(env, CLOUDFLARE_TOKEN_VARIABLE);
  if ((zoneId === undefined) !== (purgeToken === undefined))
    throw new Error(
      `${CLOUDFLARE_ZONE_VARIABLE} and ${CLOUDFLARE_TOKEN_VARIABLE} are set together or not at all.`,
    );
  if (purgeToken !== undefined && !/^[\x21-\x7e]+$/.test(purgeToken))
    throw new Error(
      `${CLOUDFLARE_TOKEN_VARIABLE} must be visible ASCII characters with no spaces.`,
    );
  if (zoneId !== undefined && auth === null)
    throw new Error(
      `The Cloudflare purge needs ${AUTH_VARIABLES.apiOrigin}, which comes with the login's variables.`,
    );
  if (zoneId !== undefined && !/^[0-9a-f]{32}$/i.test(zoneId))
    throw new Error(`${CLOUDFLARE_ZONE_VARIABLE} must be a Cloudflare zone id (32 hex digits).`);
  return {
    port,
    host: read(env, 'HOST') ?? DEFAULT_HOST,
    databasePath: read(env, 'DATABASE_PATH') ?? DEFAULT_DATABASE_PATH,
    auth,
    ...(behindCloudflare === undefined ? {} : { behindCloudflare }),
    ...(feedback === undefined ? {} : { feedback }),
    ...(zoneId === undefined ? {} : { cachePurge: { zoneId, token: purgeToken! } }),
    ...(reportUrl === undefined
      ? {}
      : {
          errorReport: {
            url: readReportUrl(reportUrl),
            ...(reportToken === undefined ? {} : { token: reportToken }),
          },
        }),
  };
}

/**
 * An `http` or `https` address with no name or password in it (the token has its own variable).
 * `http` is allowed because a receiver inside the cluster is reached by its service name.
 */
function readReportUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${ERROR_REPORT_URL_VARIABLE} must be an http or https address.`);
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password)
    throw new Error(`${ERROR_REPORT_URL_VARIABLE} must be an http or https address.`);
  return url.href;
}
