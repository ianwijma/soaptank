import type { Context } from 'hono';

/**
 * The per-address request counters (docs/backend-security.md, section 6, decision 80). They live in
 * the memory of this one process and nowhere else: never in the database, a file, a log or an
 * error report, and gone on a restart (Cloudflare's rule at the edge, the per-account and
 * per-device limits and the body caps do not depend on them). The memory holds the counters and
 * nothing else about the person; an address is only ever a key of a counter here.
 *
 * These are the counters of the login and use-report limits only. The feedback route is the one
 * exception to "in memory only": its limit is kept in the database as a keyed hash of the address
 * (`feedback_hits`, decision 86), and the address is also passed to Cloudflare Turnstile as
 * `remoteip` (`routes/feedback.ts`). Neither puts an address in a log, a file or an error report.
 */

/**
 * The starting numbers of the two per-address limits. UNCONFIRMED: the maintainer left them to the
 * work (decision 89). Many people share one address (a school, a household, a mobile network), so
 * both are generous and only slow a script down:
 * - login starts: 20 an hour per address;
 * - use reports: 300 an hour per address (five times the 60 an hour of one device, for a few
 *   devices behind one address). The use-count route that counts against it comes in a later step.
 */
export const ADDRESS_LIMITS = {
  loginStart: { limit: 20, windowMs: 60 * 60 * 1000 },
  useReport: { limit: 300, windowMs: 60 * 60 * 1000 },
} as const;
export type AddressLimitName = keyof typeof ADDRESS_LIMITS;

/**
 * The most counters held at once. UNCONFIRMED starting value. A flood from very many addresses
 * cannot grow the memory without end: past this the oldest counter is forgotten first.
 */
export const MAX_COUNTERS = 100_000;

interface Counter {
  count: number;
  /** When this window ends, in milliseconds. */
  until: number;
}

export interface AddressVerdict {
  allowed: boolean;
  /** When refused: whole seconds until the window ends, for `Retry-After`. */
  retryAfterSeconds: number;
}

export class AddressCounters {
  private readonly counters = new Map<string, Counter>();

  /** Counts one request of `address` against the limit `name`, and says whether it may go on. */
  hit(name: AddressLimitName, address: string, now: number): AddressVerdict {
    const { limit, windowMs } = ADDRESS_LIMITS[name];
    const key = `${name}\u0000${addressKey(address)}`;
    let counter = this.counters.get(key);
    if (!counter || counter.until <= now) {
      this.sweep(now);
      counter = { count: 0, until: now + windowMs };
      this.counters.delete(key);
      this.counters.set(key, counter);
    }
    if (counter.count >= limit)
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((counter.until - now) / 1000)),
      };
    counter.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** How many counters are held (for the memory bound, and for tests). */
  get size(): number {
    return this.counters.size;
  }

  /**
   * Makes room when the memory is full: the oldest counter goes, and with it every ended window
   * behind it. The map keeps the order in which windows began, so this stops at the first live
   * one and costs only what it removes (a full map is not walked on every request).
   */
  private sweep(now: number): void {
    if (this.counters.size < MAX_COUNTERS) return;
    for (const [key, counter] of this.counters) {
      if (this.counters.size < MAX_COUNTERS && counter.until > now) break;
      this.counters.delete(key);
    }
  }
}

/**
 * The key an address is counted under. An IPv4 address is counted as it is. An IPv6 address is
 * counted by its /64, the part one network (one home, one phone) is handed: a single machine owns
 * 2^64 addresses of its own, so counting each one would limit nothing. An IPv4-mapped IPv6 address
 * is the IPv4 address inside it. Anything that does not parse is counted as written.
 */
export function addressKey(address: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped) return mapped[1]!;
  if (!address.includes(':')) return address;
  const [head, tail = null] = address.split('::');
  const parts = (text: string | null) => (text ? text.split(':') : []);
  const first = parts(head!);
  const last = parts(tail);
  const groups =
    tail === null
      ? first
      : [...first, ...Array(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return address;
  return `${groups
    .slice(0, 4)
    .map((g) => g.toLowerCase().padStart(4, '0'))
    .join(':')}::/64`;
}

/**
 * The address a request came from, only to be used as a key of a counter. Behind Cloudflare's
 * tunnel it is the `CF-Connecting-IP` header (every request reaches the API that way, so the
 * header is Cloudflare's); otherwise the address of the connection itself, which Bun gives the
 * handler as its second argument (`server.requestIP`). Unknown: one shared key.
 */
export function addressOf(c: Context, behindCloudflare: boolean): string {
  if (behindCloudflare) {
    const header = c.req.header('CF-Connecting-IP')?.trim();
    if (header) return header;
  }
  const env = c.env as {
    requestIP?: (request: Request) => { address: string } | null;
    server?: { requestIP?: (request: Request) => { address: string } | null };
  } | null;
  const lookup = env?.server?.requestIP ?? env?.requestIP;
  return lookup?.call(env?.server ?? env, c.req.raw)?.address ?? 'unknown';
}
