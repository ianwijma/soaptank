import { eq } from 'drizzle-orm';
import { writeTransaction, type Connection } from './db';
import { logAction } from './moderation-actions';
import { settings } from './schema';

/**
 * The server settings (decisions 112 and 125): whole numbers the owner can change while the server
 * runs. Each has a default in the code, a smallest and a largest value, and an address name. A
 * setting nobody changed has no row, so a new database needs no seeding and a value that was never
 * written cannot be wrong. Every read goes to the database, so a change holds at the next request
 * and with more than one process.
 */
export interface SettingDefinition {
  /** What the setting is, for the owner. */
  description: string;
  default: number;
  min: number;
  max: number;
}

/**
 * The settings, by the name the owner's address uses (`/moderation/settings/<name>`). The defaults
 * are decided (10 publishes a day, decision 125); the largest values are UNCONFIRMED guesses that
 * only keep a typing mistake from making a setting absurd.
 */
export const SETTINGS = {
  'publishes-per-day': {
    description: 'How many times one account may publish a tank or a new version in a UTC day.',
    default: 10,
    min: 1,
    max: 1000,
  },
  'tanks-per-tier': {
    description:
      'How many tanks of each tier the weekly pack takes (decision 112). Read when a pack is built.',
    default: 10,
    min: 1,
    max: 50,
  },
} as const satisfies Record<string, SettingDefinition>;

export type SettingName = keyof typeof SETTINGS;

export const isSettingName = (name: string): name is SettingName => Object.hasOwn(SETTINGS, name);

/** The value of a setting now: what the owner set, or the default. */
export function getSetting(connection: Pick<Connection, 'db'>, name: SettingName): number {
  const row = connection.db.select().from(settings).where(eq(settings.key, name)).get();
  return row ? row.value : SETTINGS[name].default;
}

/** Whether a value is one this setting takes: a whole number between its smallest and largest. */
export function validSettingValue(name: SettingName, value: unknown): value is number {
  const { min, max } = SETTINGS[name];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/**
 * Sets a setting and writes the change to the moderation log, in one transaction, so there is never
 * a change without its entry. The caller has checked the value (`validSettingValue`) and who may.
 * The entry's target is the setting (by name) and its note says from what to what. UNCONFIRMED: an
 * entry is written for every change, also one that sets the value it already has.
 */
export function setSetting(
  connection: Pick<Connection, 'db'>,
  name: SettingName,
  value: number,
  actorId: string,
  now: number,
): void {
  writeTransaction(connection, (tx) => {
    const was = tx.select().from(settings).where(eq(settings.key, name)).get()?.value;
    tx.insert(settings)
      .values({ key: name, value, updatedAt: now, updatedBy: actorId })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value, updatedAt: now, updatedBy: actorId },
      })
      .run();
    logAction(tx, {
      actorId,
      action: 'setting_changed',
      targetType: 'setting',
      targetId: name,
      note: `from ${was ?? SETTINGS[name].default} to ${value}`,
      createdAt: now,
    });
  });
}
