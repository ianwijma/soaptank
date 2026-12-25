'use client';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Subscription } from '@/game/core/subscriptions';
import type { TankDesign } from '@/game/core/types';
import { PICKER_ROWS, pickerBanner, pickerCells, pickerColumns } from '@/game/core/version-picker';
import type { WorkshopTank } from '@/game/core/workshop-api';
import { loadPickerVersions } from '@/game/services/version-picker-data';
import { subscriptionDesign } from '@/game/services/workshop-library';
import { Pill } from './kit/kit';
import { TankPreview, usePictureHold } from './tank-preview';
import { Dialog, Icon } from './ui';
import './version-picker.css';

/** The square a version's tank is drawn in: smaller on a short window (a phone held sideways). */
const PICTURE_SIZE = 84;
const SHORT_PICTURE_SIZE = 62;

/** Whether the window is short, as a phone held sideways is (the same break as the CSS). */
function useShortWindow(): boolean {
  const [short, setShort] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-height: 500px)');
    const update = () => setShort(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return short;
}

function designOfCode(code: string | undefined, subscription: Subscription): TankDesign | null {
  return code ? subscriptionDesign({ ...subscription, code }) : null;
}

/**
 * The version picker (plan, workstream G, "Library"; mockup `version-picker.png`; decisions 102,
 * 103, 118, 127 to 129): a pop-up over a subscribed tank in My tanks. One column per version, the
 * newest on the left, the picture on top with the version in it, the publisher's note under it and
 * the facts below, so every version compares in one view. A click on a picture switches the tank
 * to that version at once (UNCONFIRMED: the mockup also draws a "Use" button, which a switch at
 * once leaves no job). Opening the picker counts the versions its list shows as seen (decision
 * 128), which is what turns the library's "Upgrade" back to "Pick a version"; with no list (the
 * workshop cannot be reached) nothing counts, and a version the list does not hold stays unseen.
 *
 * The workshop is asked when the picker opens, and only then. With no connection the picker shows
 * the version the player holds and says so.
 */
export function VersionPicker({
  subscription,
  onLatest,
  onPick,
  onClose,
}: {
  subscription: Subscription;
  /**
   * The workshop's newest version (the newest its list shows, which then counts as seen), and the
   * tank's uses, found on opening.
   */
  onLatest: (latestVersion: number, uses: number) => void;
  /** The player picked a version: the tank at that version. */
  onPick: (tank: WorkshopTank) => void;
  onClose: () => void;
}) {
  // What the player had seen when the picker opened: the "new" marks and the banner go by it.
  const seenBefore = useRef(subscription.seenVersion);
  // Each version's code and, once it came from the workshop, the tank at that version.
  const [codes, setCodes] = useState<Record<number, string>>({
    [subscription.version]: subscription.code,
  });
  const [tanks, setTanks] = useState<Record<number, WorkshopTank>>({});
  const [summaries, setSummaries] = useState<WorkshopTank['versions']>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const art = useShortWindow() ? SHORT_PICTURE_SIZE : PICTURE_SIZE;
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const callbacks = useRef({ onLatest });
  callbacks.current = { onLatest };
  const id = subscription.id;
  // The versions' pictures come with the workshop's answer: the maker is there before.
  usePictureHold();
  useEffect(() => {
    let open = true;
    void loadPickerVersions(id, {
      cancelled: () => !open,
      onTank: (tank) => {
        setSummaries(tank.versions);
        callbacks.current.onLatest(tank.latestVersion, tank.uses.total);
      },
      onVersion: (tank) => {
        setCodes((all) => ({ ...all, [tank.version.version]: tank.version.code }));
        setTanks((all) => ({ ...all, [tank.version.version]: tank }));
      },
    }).then((message) => {
      if (!open) return;
      setProblem(message);
      setLoading(false);
    });
    return () => {
      open = false;
    };
  }, [id]);
  const columns = useMemo(
    () => pickerColumns({ ...subscription, seenVersion: seenBefore.current }, summaries),
    [subscription, summaries],
  );
  const banner = pickerBanner(subscription, seenBefore.current, columns);
  const designs = useMemo(
    () =>
      Object.fromEntries(
        columns.map((c) => [c.version, designOfCode(codes[c.version], subscription)]),
      ) as Record<number, TankDesign | null>,
    [columns, codes, subscription],
  );
  const cells = useMemo(
    () =>
      Object.fromEntries(columns.map((c) => [c.version, pickerCells(designs[c.version] ?? null)])),
    [columns, designs],
  );
  const measure = () => {
    const node = scroller.current;
    if (!node) return;
    setEdges({
      left: node.scrollLeft > 4,
      right: node.scrollLeft + node.clientWidth < node.scrollWidth - 4,
    });
  };
  useEffect(measure, [columns.length]);
  // A turn of the phone or another picture size moves the edges with no scroll: look again.
  useEffect(() => {
    const node = scroller.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => measure());
    watch.observe(node);
    const table = node.firstElementChild;
    if (table) watch.observe(table);
    return () => watch.disconnect();
  }, [art]);
  const scrollBy = (direction: 1 | -1) =>
    scroller.current?.scrollBy({
      left: direction * Math.max(160, scroller.current.clientWidth * 0.6),
      behavior: 'smooth',
    });
  return (
    <Dialog title={subscription.name} onClose={onClose} className="version-picker" split>
      <p className="vp-sub">
        by {subscription.handle ?? 'deleted user'} · subscribed · read-only · {columns.length}{' '}
        {columns.length === 1 ? 'version' : 'versions'}
      </p>
      {banner ? (
        <p className="vp-banner" role="status">
          {banner}
        </p>
      ) : null}
      <div className="vp-body">
        {edges.left ? (
          <Pill
            className="vp-arrow vp-arrow-left"
            data-round
            aria-label="Scroll to newer versions"
            onClick={() => scrollBy(-1)}
          >
            <Icon name="back" size={18} />
          </Pill>
        ) : null}
        <div className="vp-scroll" ref={scroller} onScroll={measure}>
          <table className="vp-table">
            <thead>
              <tr>
                <th scope="col" className="vp-label">
                  <span>Versions</span>
                  <small>newest on the left</small>
                </th>
                {columns.map((column) => {
                  const design = designs[column.version];
                  const canPick = !column.yours && !!tanks[column.version];
                  return (
                    <th
                      scope="col"
                      key={column.version}
                      className="vp-col"
                      data-version={column.version}
                      data-yours={column.yours || undefined}
                      data-new={column.isNew || undefined}
                    >
                      <button
                        className="vp-picture"
                        aria-label={
                          column.yours
                            ? `${column.label}, the version you have`
                            : `Switch to ${column.label}`
                        }
                        aria-pressed={column.yours}
                        disabled={!canPick && !column.yours}
                        onClick={() => {
                          const tank = tanks[column.version];
                          if (canPick && tank) onPick(tank);
                        }}
                      >
                        <span className="vp-version">
                          <b>{column.label}</b>
                          <small>{column.date}</small>
                        </span>
                        <span className="vp-marks">
                          {column.isNew ? <span className="vp-mark vp-new">NEW</span> : null}
                          {column.yours ? <span className="vp-mark vp-yours">YOURS</span> : null}
                        </span>
                        {design ? (
                          <TankPreview tank={design} size={art} />
                        ) : (
                          <span
                            className="vp-blank"
                            aria-hidden
                            style={{ '--vp-art': `${art}px` } as CSSProperties}
                          >
                            {codes[column.version] === undefined && loading ? '…' : '?'}
                          </span>
                        )}
                        <span className="vp-hint">
                          {column.yours ? '✓ Picked' : canPick ? 'Click to pick' : ' '}
                        </span>
                      </button>
                      <span className="vp-note">{column.changeNote ?? ' '}</span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {PICKER_ROWS.map((row) => (
                <tr key={row.key} data-main={row.main || undefined}>
                  <th scope="row" className="vp-label">
                    {row.label}
                  </th>
                  {columns.map((column) => (
                    <td
                      key={column.version}
                      data-yours={column.yours || undefined}
                      data-row={row.key}
                    >
                      {cells[column.version][row.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {edges.right ? (
          <Pill
            className="vp-arrow vp-arrow-right"
            data-round
            aria-label="Scroll to older versions"
            onClick={() => scrollBy(1)}
          >
            <Icon name="back" size={18} />
          </Pill>
        ) : null}
      </div>
      {problem ? (
        <p className="vp-problem" role="status">
          {problem}
        </p>
      ) : null}
      <div className="vp-foot">
        <span>
          Click a picture to switch to that version. Nothing changes until you do.
          {loading ? ' Loading versions…' : ''}
        </span>
        <Pill className="vp-pill" onClick={onClose}>
          Close
        </Pill>
      </div>
    </Dialog>
  );
}
