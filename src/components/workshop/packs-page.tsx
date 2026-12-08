'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { WorkshopPack, WorkshopPackTank } from '@/game/core/workshop-api';
import type { WorkshopPlace } from '@/game/core/workshop-address';
import { failureText } from '@/game/core/workshop-browse';
import {
  PACKS_EMPTY,
  PACK_MISSING,
  columnsOf,
  isEarlierWeek,
  longDate,
  packFacts,
  packPath,
  ribbonOf,
  weekTitle,
  type PosterColumn,
} from '@/game/core/workshop-packs';
import { newerWeek } from '@/game/core/pack-install';
import { DELETED_USER } from '@/game/core/workshop-card';
import { shareLink, type ShareResult } from '@/game/services/share-link';
import { Icon } from '../ui';
import { TankPreview } from '../tank-preview';
import { useCardDesign } from './use-card-design';
import { PackInstall, type PackHandlers } from './pack-install';
import { usePacks, type Load, type PackList } from './use-packs';
import { WorkshopNotice } from './workshop-notice';

/** The square a tank of the poster is drawn in, in pixels. */
const ROW_ART_SIZE = 34;

/**
 * The weekly packs page (mockup `mockups/v6/packs.png`; decisions 94, 111, 115, 116, 139): this
 * week's pack directly under the header, a poster of one column per tier, a ribbon of every earlier
 * week that scrolls, a "Back to this week" button while an earlier week is open, and Share. `week`
 * is the pack in the address (`/workshop/packs/2026-12-04`), or none for this week's. Next to Share
 * are the pack's own buttons (subscribe, switch, leave: decisions 113, 114), and a notice says when
 * a newer week than the subscribed one is out.
 */
export function PacksPage({
  week: asked,
  onPlace,
  packList,
  handlers,
}: {
  week: string | null;
  onPlace: (place: WorkshopPlace) => void;
  packList: PackList;
  handlers: PackHandlers;
}) {
  const { list } = packList;
  const { week, pack, retry } = usePacks(asked, packList);
  const packs = list.status === 'ready' ? list.value : [];
  const newer = newerWeek(packs, handlers.installedWeek);
  const goTo = (to: string | null) => onPlace({ page: 'packs', week: to });

  if (list.status === 'failed' && asked === null)
    return <Failed failure={list.failure} retry={retry} />;
  if (list.status === 'ready' && packs.length === 0 && asked === null)
    return (
      <div className="wk-packs" data-testid="packs-page" data-status="empty">
        <WorkshopNotice testId="packs-empty" title={PACKS_EMPTY.title}>
          {PACKS_EMPTY.body}
        </WorkshopNotice>
      </div>
    );

  const earlier = isEarlierWeek(packs, week);
  return (
    <div
      className="wk-packs"
      data-testid="packs-page"
      data-status={pack.status}
      data-week={week ?? undefined}
    >
      <section className="wk-pack-panel" aria-label="Weekly pack">
        {packs.length > 0 ? (
          <Ribbon
            weeks={ribbonOf(packs, week)}
            earlier={earlier}
            onWeek={(chip) => goTo(chip.latest ? null : chip.week)}
            onLatest={() => goTo(null)}
          />
        ) : null}
        {newer !== null && handlers.installedWeek !== null ? (
          <NewWeek
            week={newer}
            installed={handlers.installedWeek}
            shown={week === newer}
            onSee={() => goTo(null)}
          />
        ) : null}
        {pack.status === 'ready' ? (
          <PackHead
            pack={pack.value}
            earlier={earlier}
            actions={<PackInstall key={pack.value.week} pack={pack.value} handlers={handlers} />}
          />
        ) : (
          <p className="wk-pack-wait" role="status">
            {pack.status === 'loading' ? 'Loading the pack…' : ''}
          </p>
        )}
      </section>
      {pack.status === 'ready' ? (
        <Poster key={pack.value.week} pack={pack.value} onPlace={onPlace} />
      ) : pack.status === 'failed' ? (
        <PackFailed load={pack} retry={retry} />
      ) : null}
    </div>
  );
}

/**
 * The new-week notice (decision 114): a pack newer than the one the player is subscribed to is out.
 * It says so and leads to the new pack; nothing changes until the player switches.
 */
function NewWeek({
  week,
  installed,
  shown,
  onSee,
}: {
  week: string;
  installed: string;
  shown: boolean;
  onSee: () => void;
}) {
  return (
    <div className="wk-newweek" role="status" data-testid="new-week">
      <span className="wk-pill wk-pill-new">New</span>
      <span>
        <b>{weekTitle(week)}</b> is out. You are subscribed to {weekTitle(installed)}.
      </span>
      {shown ? null : (
        <button type="button" className="editor-pill" onClick={onSee}>
          See the new pack
        </button>
      )}
    </div>
  );
}

function Failed({ failure, retry }: { failure: string; retry: () => void }) {
  const text = failureText(failure);
  return (
    <div className="wk-packs" data-testid="packs-page" data-status="failed">
      <WorkshopNotice testId="packs-failed" title={text.title} action="Try again" onAction={retry}>
        {text.body}
      </WorkshopNotice>
    </div>
  );
}

function PackFailed({ load, retry }: { load: Load<WorkshopPack>; retry: () => void }) {
  if (load.status !== 'failed') return null;
  if (load.failure === 'not-found')
    return (
      <WorkshopNotice testId="packs-missing" title={PACK_MISSING.title}>
        {PACK_MISSING.body}
      </WorkshopNotice>
    );
  const text = failureText(load.failure);
  return (
    <WorkshopNotice testId="packs-failed" title={text.title} action="Try again" onAction={retry}>
      {text.body}
    </WorkshopNotice>
  );
}

// ---- The ribbon -----------------------------------------------------------------------------

function Ribbon({
  weeks,
  earlier,
  onWeek,
  onLatest,
}: {
  weeks: ReturnType<typeof ribbonOf>;
  earlier: boolean;
  onWeek: (chip: ReturnType<typeof ribbonOf>[number]) => void;
  onLatest: () => void;
}) {
  const track = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ older: false, newer: false });
  const shown = weeks.find((chip) => chip.shown)?.week;
  const measure = () => {
    const node = track.current;
    if (!node) return;
    setEdges({
      older: node.scrollLeft > 2,
      newer: node.scrollLeft + node.clientWidth < node.scrollWidth - 2,
    });
  };
  // The chip of the shown week is brought into view when the ribbon appears or the week changes.
  useEffect(() => {
    const node = track.current;
    const chip = node?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (node && chip) {
      // Measured against the track on screen, not the chip's offset parent, which is not the track.
      const inside = chip.getBoundingClientRect().left - node.getBoundingClientRect().left;
      node.scrollLeft = Math.max(
        0,
        node.scrollLeft + inside - (node.clientWidth - chip.offsetWidth) / 2,
      );
    }
    measure();
  }, [shown, weeks.length]);
  // A turned phone or a resized window changes how much of the ribbon fits.
  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const step = (direction: -1 | 1) =>
    track.current?.scrollBy({
      left: direction * track.current.clientWidth * 0.8,
      behavior: 'smooth',
    });
  return (
    <div className="wk-ribbon">
      <span className="editor-eyebrow">Weeks</span>
      <button
        type="button"
        className="editor-orb wk-ribbon-arrow"
        aria-label="Older weeks"
        disabled={!edges.older}
        onClick={() => step(-1)}
      >
        <Icon name="back" size={18} />
      </button>
      <ul className="wk-ribbon-track" ref={track} onScroll={measure} aria-label="Weeks">
        {weeks.map((chip) => (
          <li key={chip.week}>
            <button
              type="button"
              className="editor-chip wk-week"
              aria-pressed={chip.shown}
              data-week={chip.week}
              onClick={() => onWeek(chip)}
            >
              <span>{chip.title}</span>
              <small>{chip.note}</small>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="editor-orb wk-ribbon-arrow wk-ribbon-newer"
        aria-label="Newer weeks"
        disabled={!edges.newer}
        onClick={() => step(1)}
      >
        <Icon name="back" size={18} />
      </button>
      {earlier ? (
        <button type="button" className="editor-pill wk-latest" onClick={onLatest}>
          Back to this week
        </button>
      ) : null}
    </div>
  );
}

// ---- The pack's head --------------------------------------------------------------------------

function PackHead({
  pack,
  earlier,
  actions,
}: {
  pack: WorkshopPack;
  earlier: boolean;
  actions: ReactNode;
}) {
  return (
    <header className="wk-pack-head">
      <div className="wk-pack-title">
        <p className="editor-eyebrow">
          {earlier ? 'An earlier week' : "This week's pack"}
          {earlier ? <span className="wk-pill wk-pill-note">Not the current pack</span> : null}
        </p>
        <h2 data-testid="pack-title">{weekTitle(pack.week)}</h2>
        <p className="wk-pack-facts" data-testid="pack-facts">
          <b>{longDate(pack.week)}</b>. {packFacts(pack)}
        </p>
      </div>
      <div className="wk-pack-actions">
        {actions}
        <ShareButton key={pack.week} week={pack.week} title={weekTitle(pack.week)} />
      </div>
    </header>
  );
}

const SHARE_WORDS: Record<ShareResult, string> = {
  shared: 'Shared',
  copied: 'Link copied',
  cancelled: '',
  failed: 'Could not copy. Copy this link:',
};

/** Share (decision 115): the pack's link, to the share sheet or the clipboard. */
function ShareButton({ week, title }: { week: string; title: string }) {
  const [result, setResult] = useState<ShareResult | null>(null);
  const link = () => `${window.location.origin}${packPath(week)}`;
  return (
    <span className="wk-share">
      <button
        type="button"
        className="editor-pill"
        onClick={async () => setResult(await shareLink(link(), `Soap Tank ${title}`))}
      >
        <Icon name="share" size={18} />
        Share
      </button>
      <span className="wk-share-note" role="status" data-testid="share-note">
        {result ? SHARE_WORDS[result] : ''}
        {result === 'failed' ? <code>{link()}</code> : null}
      </span>
    </span>
  );
}

// ---- The poster ---------------------------------------------------------------------------------

function Poster({
  pack,
  onPlace,
}: {
  pack: WorkshopPack;
  onPlace: (place: WorkshopPlace) => void;
}) {
  const columns = columnsOf(pack);
  const firstFilled = columns.find((column) => column.tanks.length > 0)?.tier ?? 1;
  // On a phone one tier shows at a time; on a wide screen every column does.
  const [chosen, setChosen] = useState<number | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const tier = chosen ?? firstFilled;
  return (
    <>
      <div className="wk-tier-pick" role="group" aria-label="Tier">
        <span className="editor-eyebrow">Tier</span>
        {columns.map((column) => (
          <button
            key={column.tier}
            type="button"
            className="editor-chip wk-tier"
            aria-pressed={tier === column.tier}
            aria-label={`Tier ${column.tier}`}
            onClick={() => setChosen(column.tier)}
          >
            {column.tier}
          </button>
        ))}
      </div>
      <div className="wk-poster" data-testid="pack-poster">
        {columns.map((column) => (
          <Column
            key={column.tier}
            column={column}
            picked={column.tier === tier}
            open={opened.has(column.tier)}
            onMore={() => setOpened((now) => new Set([...now, column.tier]))}
            onOpen={(tank) => onPlace({ page: 'tank', id: tank.id, version: tank.version })}
          />
        ))}
      </div>
    </>
  );
}

function Column({
  column,
  picked,
  open,
  onMore,
  onOpen,
}: {
  column: PosterColumn;
  picked: boolean;
  open: boolean;
  onMore: () => void;
  onOpen: (tank: WorkshopPackTank) => void;
}) {
  const tanks = open ? column.tanks : column.first;
  return (
    <section
      className="wk-col"
      aria-label={`Tier ${column.tier}`}
      data-tier={column.tier}
      data-picked={picked || undefined}
      data-thin={column.thin || undefined}
    >
      <header>
        <b>Tier {column.tier}</b>
        <small data-testid="col-count">{column.count}</small>
      </header>
      {tanks.length === 0 ? (
        <p className="wk-col-empty">Nothing in this tier this week.</p>
      ) : (
        <ol className="wk-rows">
          {tanks.map((tank) => (
            <li key={tank.id}>
              <PackRow tank={tank} onOpen={onOpen} />
            </li>
          ))}
        </ol>
      )}
      {!open && column.more > 0 ? (
        <button type="button" className="wk-col-more" onClick={onMore}>
          + {column.more} more
        </button>
      ) : null}
    </section>
  );
}

/**
 * One tank of a column, as the pack froze it: its place, a small picture, its name and who made it.
 * Pressing it opens the tank at the version the pack holds.
 */
function PackRow({
  tank,
  onOpen,
}: {
  tank: WorkshopPackTank;
  onOpen: (tank: WorkshopPackTank) => void;
}) {
  const design = useCardDesign(tank.code);
  return (
    <button
      type="button"
      className="wk-row"
      data-testid="pack-row"
      data-tank-id={tank.id}
      data-rank={tank.rank}
      onClick={() => onOpen(tank)}
    >
      <span className="wk-rank" data-first={tank.rank === 1 || undefined}>
        {tank.rank}
      </span>
      <span className="wk-row-art">
        {design ? <TankPreview tank={design} size={ROW_ART_SIZE} tapPlays={false} /> : null}
      </span>
      <span className="wk-row-text">
        <b>{tank.name}</b>
        <small>
          {tank.publisher.handle ?? DELETED_USER} · v{tank.version}
        </small>
      </span>
    </button>
  );
}
