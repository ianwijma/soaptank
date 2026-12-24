'use client';
import { useState } from 'react';
import { BROWSE_PLACE, type WorkshopPlace } from '@/game/core/workshop-address';
import type { WorkshopTank } from '@/game/core/workshop-api';
import { failureText } from '@/game/core/workshop-browse';
import { usesText, DELETED_USER } from '@/game/core/workshop-card';
import { NO_FILTERS } from '@/game/core/workshop-address';
import { tankPageFacts } from '@/game/core/workshop-tank';
import {
  dateText,
  olderVersionText,
  remixLineOfWorkshop,
  tankActions,
  tankLink,
  tankOwnership,
  versionRows,
  type PlayNowAnswer,
  type TankActionId,
} from '@/game/core/workshop-tank-page';
import { TankPreview } from '../tank-preview';
import { Panel, Pill } from '../kit/kit';
import { Icon } from '../ui';
import { usePhoneUpright } from '../editor/use-phone-upright';
import { PlayNowDialog, ReportDialog, UnsubscribeDialog } from './tank-dialogs';
import { ShareLinkPanel } from '../share-panel';
import { useCardDesign } from './use-card-design';
import { useIsPublisher } from './use-workshop-publisher';
import { useWorkshopTank } from './use-workshop-tank';
import { WorkshopNotice } from './workshop-notice';

/** The square the live drawing is made in, in pixels. */
const DRAWING_SIZE = 300;
const DRAWING_SIZE_PHONE = 240;

/** What the page can do with a tank besides look at it; the game's shell does it. */
export interface TankPageHandlers {
  /** The player holds a subscription to this tank. */
  isSubscribed: (id: string) => boolean;
  /**
   * The local library holds a published link for this tank, so it is the player's own even when
   * logged out or offline (decision 178).
   */
  isOwnPublished?: (id: string) => boolean;
  /** Each answers a sentence for the page to say: what happened, or why not. */
  onSubscribe: (tank: WorkshopTank) => string;
  onUnsubscribe: (id: string) => string;
  onCopy: (tank: WorkshopTank) => string;
  /**
   * "Open in editor" (decision 179): the version shown opens in the editor as an unsaved copy. It
   * answers a sentence only when it cannot (the tank cannot be read), as the others do.
   */
  onEdit: (tank: WorkshopTank) => string;
  /** Opens the test arena on the tank (driven, or fought when it is an enemy's). */
  onUse: (tank: WorkshopTank, as: 'try' | 'fight') => void;
  /**
   * "Play now": subscribes to the tank and starts a run. With a saved run it answers `replace`
   * unless `replace` is true, so the page can ask before the saved run is lost. `own`: the tank is
   * the player's own (decision 187): no subscription, the run starts with the own library copy.
   */
  onPlayNow: (tank: WorkshopTank, replace: boolean, own: boolean) => Promise<PlayNowAnswer>;
  /** A call met 401 (the session ended): the game's login state asks again, so its pill is true. */
  onLoginEnded?: () => void;
}

/**
 * The tank page (mockup `tank.png` variant B "docks", decisions 92, 101 to 105, 132): three
 * docks round a live drawing. Left: the publisher and the actions, each with a line of what it
 * does, Report at the foot. Middle: the tank drawn from its code in the page, how much it is used,
 * and its numbers (the game's own formulas) along the bottom. Right: the versions with their change
 * notes, each with an address of its own.
 */
export function TankPage({
  id,
  version,
  handlers,
  onPlace,
}: {
  id: string;
  version: number | null;
  handlers: TankPageHandlers;
  onPlace: (place: WorkshopPlace) => void;
}) {
  const { load, retry } = useWorkshopTank(id, version);
  if (load.status === 'loading')
    return (
      <p className="wk-more" role="status">
        Loading the tank…
      </p>
    );
  if (load.status === 'gone')
    return (
      <WorkshopNotice
        testId="workshop-gone"
        title="This tank was removed"
        action="Go to the Workshop"
        onAction={() => onPlace(BROWSE_PLACE)}
      >
        A moderator or its publisher took it out of the workshop. Copies already in a library stay
        there.
      </WorkshopNotice>
    );
  if (load.status === 'failed')
    return (
      <WorkshopNotice
        testId="workshop-failed"
        title={failureText(load.failure).title}
        action="Try again"
        onAction={retry}
      >
        {failureText(load.failure).body}
      </WorkshopNotice>
    );
  return <TankDocks tank={load.tank} shown={version} handlers={handlers} onPlace={onPlace} />;
}

function TankDocks({
  tank,
  shown,
  handlers,
  onPlace,
}: {
  tank: WorkshopTank;
  /** The version the address names, or null for the latest. */
  shown: number | null;
  handlers: TankPageHandlers;
  onPlace: (place: WorkshopPlace) => void;
}) {
  const design = useCardDesign(tank.version.code);
  const phone = usePhoneUpright();
  const [dialog, setDialog] = useState<'report' | 'share' | 'unsubscribe' | 'play' | null>(null);
  const [said, setSaid] = useState('');
  // A press of Play now waits for the answer of the save: one at a time.
  const [starting, setStarting] = useState(false);
  const shownVersion = tank.version.version;
  const facts = design ? tankPageFacts(design, tank.version) : null;
  const subscribed = handlers.isSubscribed(tank.id);
  const { own, waiting } = tankOwnership(
    useIsPublisher(tank.publisher.id),
    handlers.isOwnPublished?.(tank.id) ?? false,
  );
  const actions = tankActions(tank.version, subscribed, own, waiting);
  const publisher = tank.publisher.handle ?? DELETED_USER;
  const older = olderVersionText(shownVersion, tank.latestVersion);
  // The Workshop's own mark: a link to the exact version unless the original was removed.
  const remix = remixLineOfWorkshop(tank.remixOf);
  const goVersion = (n: number) =>
    onPlace({
      page: 'tank',
      id: tank.id,
      // The latest version has the plain address.
      version: n === tank.latestVersion ? null : n,
    });
  const run = (action: TankActionId) => {
    setSaid('');
    if (action === 'subscribe')
      return subscribed ? setDialog('unsubscribe') : setSaid(handlers.onSubscribe(tank));
    if (action === 'copy') return setSaid(handlers.onCopy(tank));
    if (action === 'edit') return setSaid(handlers.onEdit(tank));
    if (action === 'try' || action === 'fight') return handlers.onUse(tank, action);
    if (action === 'play') return play(false);
    setDialog('share');
  };
  const play = (replace: boolean) => {
    // While the account lookup is pending it is not known whether the tank is the player's own.
    if (starting || waiting) return;
    setStarting(true);
    handlers.onPlayNow(tank, replace, own).then(
      (answer) => {
        setStarting(false);
        if (answer.status === 'replace') setDialog('play');
        else if (answer.status === 'said') setSaid(answer.text);
      },
      () => {
        // A save that cannot be read leaves the button usable, and says so.
        setStarting(false);
        setSaid('Could not start a run. Try again.');
      },
    );
  };
  return (
    <div className="wk-tank" data-testid="workshop-tank" data-phone={phone ? '' : undefined}>
      <header className="wk-tank-head">
        <Panel className="wk-head-panel">
          <h2 className="wk-tank-name">{tank.name}</h2>
          <span className="editor-version">
            v{shownVersion}
            {shownVersion === tank.latestVersion ? ' · latest' : ''}
          </span>
          {remix ? (
            <span className="wk-tank-remix" data-testid="tank-remix">
              <Icon name="remix" size={13} />
              {remix.link ? (
                <>
                  {'Remix of '}
                  <button
                    type="button"
                    className="wk-card-publisher"
                    onClick={() =>
                      remix.link &&
                      onPlace({ page: 'tank', id: remix.link.id, version: remix.link.version })
                    }
                  >
                    {remix.text.slice('Remix of '.length)}
                  </button>
                </>
              ) : (
                remix.text
              )}
            </span>
          ) : null}
          <span className="wk-tank-by">
            by{' '}
            {tank.publisher.id ? (
              <button
                type="button"
                className="wk-card-publisher"
                onClick={() =>
                  onPlace({
                    page: 'publisher',
                    id: tank.publisher.id!,
                    name: tank.publisher.handle,
                    filters: NO_FILTERS,
                  })
                }
              >
                {publisher}
              </button>
            ) : (
              publisher
            )}
          </span>
        </Panel>
      </header>
      {older ? (
        <p className="wk-banner" role="status" data-testid="workshop-older">
          {older}{' '}
          <button
            type="button"
            className="wk-link-button"
            onClick={() => goVersion(tank.latestVersion)}
          >
            Go to the latest
          </button>
        </p>
      ) : null}
      <aside className="wk-left" aria-label="Actions">
        <Panel className="wk-dock">
          <div className="kit-scroll wk-dock-body">
            <div className="wk-publisher">
              <span className="wk-emblem" aria-hidden="true">
                {publisher.slice(0, 1).toUpperCase()}
              </span>
              <span>
                <b>{publisher}</b>
                <small>Published {dateText(tank.createdAt)}</small>
              </span>
            </div>
            <span className="editor-eyebrow">Actions</span>
            <ul className="wk-actions">
              {actions.map((action) => (
                <li key={action.id}>
                  <Pill
                    className="wk-action"
                    tone={action.id === 'play' ? 'sun' : 'water'}
                    data-action={action.id}
                    aria-pressed={action.id === 'subscribe' ? subscribed : undefined}
                    // Play now waits for the account lookup (own tank or not), and says so.
                    disabled={action.id === 'play' && waiting}
                    aria-busy={action.id === 'play' && waiting ? true : undefined}
                    onClick={() => run(action.id)}
                  >
                    <b>{action.label}</b>
                    <small>{action.hint}</small>
                  </Pill>
                </li>
              ))}
            </ul>
            <p className="wk-said" role="status" data-testid="workshop-said">
              {said}
            </p>
            <Pill className="wk-report" onClick={() => setDialog('report')}>
              Report
            </Pill>
          </div>
        </Panel>
      </aside>
      <section className="wk-middle" aria-label="The tank">
        <Panel className="wk-stage">
          <div className="wk-drawing">
            <span className="wk-live">Live</span>
            <span className="wk-drawing-tags">
              <span className="wk-pill">Tier {tank.version.tier}</span>
              {tank.version.usableByPlayer ? <span className="wk-pill">Player</span> : null}
              {tank.version.usableAsEnemy ? (
                <span className="wk-pill wk-pill-enemy">Enemy</span>
              ) : null}
            </span>
            {design ? (
              <TankPreview
                tank={design}
                size={phone ? DRAWING_SIZE_PHONE : DRAWING_SIZE}
                tapPlays={false}
                autoplay
              />
            ) : (
              <span className="wk-card-blank">{design === null ? '?' : ''}</span>
            )}
          </div>
          <div className="wk-uses">
            <span>
              <b data-testid="tank-uses-total">{usesText(tank.uses.total)}</b> uses overall
            </span>
            <span>
              <b data-testid="tank-uses-recent">{usesText(tank.uses.recent)}</b> last 30 days
            </span>
          </div>
        </Panel>
      </section>
      <aside className="wk-right" aria-label="Versions">
        <Panel className="wk-dock">
          <span className="editor-eyebrow">Versions</span>
          <div className="kit-scroll wk-dock-body">
            <ul className="wk-versions">
              {versionRows(tank.versions, tank.latestVersion, shownVersion).map((row) => (
                <li key={row.version}>
                  <button
                    type="button"
                    className="wk-version"
                    aria-current={row.shown ? 'true' : undefined}
                    data-version={row.version}
                    onClick={() => goVersion(row.version)}
                  >
                    <span className="wk-version-top">
                      <b>{row.label}</b>
                      {row.latest ? <span className="wk-pill">Latest</span> : null}
                      <small>{row.date}</small>
                    </span>
                    <span className={row.hasNote ? 'wk-note' : 'wk-note wk-note-none'}>
                      {row.note}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </aside>
      <section className="wk-facts" aria-label="Numbers">
        <Panel>
          {facts ? (
            <>
              <dl className="wk-weapons">
                {facts.weapons.map((line) => (
                  <div key={line.label}>
                    <dt>{line.label}</dt>
                    <dd>{line.text}</dd>
                  </div>
                ))}
              </dl>
              <dl className="wk-numbers" data-testid="tank-facts">
                <Fact label="Parts" value={facts.parts} />
                <Fact label="GP" value={facts.gp} />
                <Fact label="BP" value={facts.bp} />
                <Fact label="Tier" value={facts.tier} />
                <Fact label="Health" value={facts.health} />
                <Fact label="Speed" value={facts.speed} />
                <Fact label="Turn rate" value={facts.turnRate} />
                <Fact label="Reward" value={facts.reward} />
                <Fact label="Usable from level" value={facts.usableFrom ?? '—'} />
              </dl>
            </>
          ) : (
            <p className="wk-said">
              {design === null ? 'This tank cannot be read by this version of the game.' : ''}
            </p>
          )}
        </Panel>
      </section>
      {dialog === 'report' ? (
        <ReportDialog
          tankId={tank.id}
          version={shown}
          tankName={tank.name}
          onLoginEnded={handlers.onLoginEnded}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'share' ? (
        <ShareLinkPanel
          kind="tank"
          dialogTitle="Share this tank"
          title={tank.name}
          explanation={`Anyone with this link sees ${tank.name} in the workshop.`}
          link={tankLink(location.origin, tank.id, shown)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'play' ? (
        <PlayNowDialog
          tankName={tank.name}
          own={own}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            play(true);
          }}
        />
      ) : null}
      {dialog === 'unsubscribe' ? (
        <UnsubscribeDialog
          tankName={tank.name}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            setSaid(handlers.onUnsubscribe(tank.id));
          }}
        />
      ) : null}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
