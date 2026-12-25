'use client';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { actionProblem, failureNotice } from '@/game/core/moderation-text';
import {
  discordIdProblem,
  settingLabel,
  settingValue,
  type ModeratorRow,
  type ServerSetting,
} from '@/game/core/moderation-owner';
import { stamp, timeAgo } from '@/game/core/moderation-queue';
import { ModerationError } from '@/game/services/moderation-client';
import { ownerCalls } from '@/game/services/moderation-calls';
import { Field, Panel, Pill } from '../kit/kit';
import { useModeration } from './moderation-context';
import { UserPage } from './user-page';
import { OpenUserContext, UserPill } from './user-pill';

type Load<T> =
  | { status: 'loading'; data: T | null }
  | { status: 'ready'; data: T }
  | { status: 'failed'; data: T | null; failure: string };

/**
 * Reads something once and again on `again()`. The newest ask wins; a loss of access is the shell's
 * to handle (it takes the page away), so it is not shown here.
 */
function useLoad<T>(read: () => Promise<T>): [Load<T>, () => void] {
  const { lost } = useModeration();
  const [state, setState] = useState<Load<T>>({ status: 'loading', data: null });
  const asked = useRef(0);
  const reading = useRef(read);
  reading.current = read;
  const again = useCallback(() => {
    const mine = ++asked.current;
    setState((s) => ({ status: 'loading', data: s.data }));
    reading.current().then(
      (data) => {
        if (mine === asked.current) setState({ status: 'ready', data });
      },
      (error: unknown) => {
        if (mine !== asked.current || lost(error)) return;
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setState((s) => ({ status: 'failed', data: s.data, failure: failureNotice(kind).title }));
      },
    );
  }, [lost]);
  useEffect(() => again(), [again]);
  return [state, again];
}

/**
 * The Owner tab (decisions 74, 112, 125, 152): the moderators, finding an account by its Discord id
 * (to appoint, to look at, to erase when the person asked through Discord), and the server
 * settings. An account's own page is the place where it is appointed, erased or has its tanks
 * restored, so finding one opens that page. The server refuses all of this to anyone but the owner.
 */
export function OwnerTab() {
  const [userId, setUserId] = useState<string | null>(null);
  const openUser = useCallback((id: string) => setUserId(id), []);
  return (
    <OpenUserContext.Provider value={openUser}>
      {userId ? (
        <div className="mod-owner" data-testid="owner-user">
          <UserPage
            key={userId}
            userId={userId}
            owner
            onBack={() => setUserId(null)}
            onChanged={() => undefined}
          />
        </div>
      ) : (
        <div className="mod-owner" data-testid="owner-overview">
          <ModeratorsSection />
          <FindSection onFound={setUserId} />
          <SettingsSection />
        </div>
      )}
    </OpenUserContext.Provider>
  );
}

function Failed({ failure, again }: { failure: string; again: () => void }) {
  return (
    <p className="mod-problem" role="alert" data-testid="owner-failed">
      {failure}.{' '}
      <button type="button" className="mod-link" onClick={again}>
        Try again
      </button>
    </p>
  );
}

/** One part of the tab: a named section on its own panel. */
function Block(props: ComponentProps<'section'>) {
  return (
    <Panel className="mod-block-panel">
      <section {...props} className="mod-block" />
    </Panel>
  );
}

// ---- The moderators ----------------------------------------------------------------------------

function ModeratorsSection() {
  const { client, lost } = useModeration();
  const calls = useMemo(() => ownerCalls(client), [client]);
  const [state, again] = useLoad(() => calls.moderators());
  const [working, setWorking] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove(row: ModeratorRow) {
    setWorking(row.id);
    setNote(null);
    setProblem(null);
    try {
      await calls.removeModerator(row.id);
      setNote(`${row.handle ?? 'The account'} is not a moderator any more.`);
    } catch (error) {
      if (!lost(error)) {
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setProblem(actionProblem(kind, error instanceof ModerationError ? error.code : null));
      }
    }
    setWorking(null);
    again();
  }

  const rows = state.data ?? [];
  return (
    <Block aria-labelledby="owner-moderators" data-testid="owner-moderators">
      <h2 className="mod-eyebrow" id="owner-moderators">
        Moderators · {rows.length}
      </h2>
      {state.status === 'failed' ? <Failed failure={state.failure} again={again} /> : null}
      {note ? (
        <p className="mod-flash" role="status" data-testid="owner-note">
          {note}
        </p>
      ) : null}
      {problem ? (
        <p className="mod-problem" role="alert" data-testid="owner-problem">
          {problem}
        </p>
      ) : null}
      {state.status === 'ready' && rows.length === 0 ? (
        <p className="mod-quiet" data-testid="owner-moderators-empty">
          There are no moderators. Find an account by its Discord id to appoint one.
        </p>
      ) : null}
      <ul className="mod-reports">
        {rows.map((row) => (
          <li key={row.id} className="mod-report" data-testid="owner-moderator">
            <span className="mod-report-who">
              <UserPill person={row} />
            </span>
            <span className="mod-quiet">
              {row.appointedAt === null
                ? 'Appointed earlier'
                : `Appointed ${stamp(row.appointedAt)}`}
            </span>
            <Pill
              className="mod-small mod-push"
              data-testid="owner-remove-moderator"
              disabled={working !== null}
              onClick={() => remove(row)}
            >
              Remove as moderator
            </Pill>
          </li>
        ))}
      </ul>
    </Block>
  );
}

// ---- Finding an account ------------------------------------------------------------------------

function FindSection({ onFound }: { onFound: (userId: string) => void }) {
  const { client, lost } = useModeration();
  const calls = useMemo(() => ownerCalls(client), [client]);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useId();

  async function find(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const wrong = discordIdProblem(typed);
    if (wrong) {
      setProblem(wrong);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      onFound(await calls.findByDiscordId(typed));
      return;
    } catch (error) {
      if (!lost(error)) {
        if (error instanceof ModerationError && error.kind === 'not-found')
          setProblem(
            'No account has this Discord id. (An account that was erased cannot be found: its id is wiped.)',
          );
        else {
          const kind = error instanceof ModerationError ? error.kind : 'unreachable';
          setProblem(actionProblem(kind, error instanceof ModerationError ? error.code : null));
        }
      }
    }
    setBusy(false);
  }

  return (
    <Block aria-labelledby="owner-find" data-testid="owner-find">
      <h2 className="mod-eyebrow" id="owner-find">
        Find an account
      </h2>
      <p className="mod-quiet">
        By its Discord id (the person asks through Discord). Its page opens: there it can be
        appointed as a moderator, have a removed tank restored, or be erased.
      </p>
      <form className="mod-row" onSubmit={find} noValidate>
        <label className="mod-find" htmlFor={field}>
          <Field>
            <input
              id={field}
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              placeholder="Discord id, digits only"
              aria-label="Discord id"
              aria-invalid={problem !== null}
              disabled={busy}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem(null);
              }}
            />
          </Field>
        </label>
        <Pill tone="sun" type="submit" disabled={busy} data-testid="owner-find-go">
          {busy ? 'Looking…' : 'Find account'}
        </Pill>
      </form>
      {problem ? (
        <p className="mod-problem" role="alert" data-testid="owner-find-problem">
          {problem}
        </p>
      ) : null}
    </Block>
  );
}

// ---- The server settings -----------------------------------------------------------------------

function SettingsSection() {
  const { client } = useModeration();
  const calls = useMemo(() => ownerCalls(client), [client]);
  const [state, again] = useLoad(() => calls.settings());
  const rows = state.data ?? [];
  return (
    <Block aria-labelledby="owner-settings" data-testid="owner-settings">
      <h2 className="mod-eyebrow" id="owner-settings">
        Server settings
      </h2>
      {state.status === 'failed' ? <Failed failure={state.failure} again={again} /> : null}
      <ul className="mod-settings">
        {rows.map((setting) => (
          <SettingRow key={setting.name} setting={setting} onSaved={again} />
        ))}
      </ul>
    </Block>
  );
}

function SettingRow({ setting, onSaved }: { setting: ServerSetting; onSaved: () => void }) {
  const { client, lost } = useModeration();
  const calls = useMemo(() => ownerCalls(client), [client]);
  const [typed, setTyped] = useState(String(setting.value));
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useId();
  // What the server answered to the last save, until the list shows it too (a failed or slow read
  // again must not leave Save open on the number that was just saved).
  const [saved, setSaved] = useState<number | null>(null);
  // What the server has changes (a save, a read again): the field follows it.
  useEffect(() => {
    setTyped(String(setting.value));
    setSaved(null);
  }, [setting.value]);
  const current = saved ?? setting.value;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const read = settingValue(typed, setting);
    if ('problem' in read) {
      setProblem(read.problem);
      setNote(null);
      return;
    }
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      await calls.setSetting(setting.name, read.value);
      setSaved(read.value);
      setNote('Saved.');
      onSaved();
    } catch (error) {
      if (!lost(error)) {
        const kind = error instanceof ModerationError ? error.kind : 'unreachable';
        setProblem(
          kind === 'bad-request'
            ? `The server did not take that number. It is from ${setting.min} to ${setting.max}.`
            : actionProblem(kind, error instanceof ModerationError ? error.code : null),
        );
      }
    }
    setBusy(false);
  }

  return (
    <li className="mod-setting" data-testid="owner-setting" data-setting={setting.name}>
      <form className="mod-setting-form" onSubmit={save} noValidate>
        <label className="mod-setting-text" htmlFor={field}>
          <b>{settingLabel(setting.name)}</b>
          <small>{setting.description}</small>
          <small data-testid="setting-facts">
            Now {setting.value} · default {setting.default} · from {setting.min} to {setting.max}
            {setting.updatedAt === null
              ? ''
              : ` · changed ${timeAgo(Date.now(), setting.updatedAt)}`}
          </small>
        </label>
        <span className="mod-row">
          <Field className="mod-number">
            <input
              id={field}
              inputMode="numeric"
              autoComplete="off"
              value={typed}
              aria-label={settingLabel(setting.name)}
              aria-invalid={problem !== null}
              disabled={busy}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem(null);
                setNote(null);
              }}
            />
          </Field>
          <Pill
            type="submit"
            disabled={busy || typed.trim() === String(current)}
            data-testid="setting-save"
          >
            {busy ? 'Saving…' : 'Save'}
          </Pill>
        </span>
      </form>
      {problem ? (
        <p className="mod-problem" role="alert" data-testid="setting-problem">
          {problem}
        </p>
      ) : null}
      {note ? (
        <p className="mod-flash" role="status" data-testid="setting-note">
          {note}
        </p>
      ) : null}
    </li>
  );
}
