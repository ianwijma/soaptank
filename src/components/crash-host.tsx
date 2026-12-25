'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { CRASH_REPORT_MESSAGE, markRepaired } from '@/game/core/crash-report';
import { crashStore, type CrashState } from '@/game/services/crash';
import { FeedbackDialog } from './feedback-dialog';
import { Dialog } from './ui';
import './crash.css';

const PREFILL = { message: CRASH_REPORT_MESSAGE, category: null };

const RUN_LINE = {
  saved: 'Your run is saved.',
  earlier: 'You can go on from your last save.',
  none: '',
} as const;

/** The game's own page part takes no focus and no presses under the pop-up. */
function useInertGame(covered: boolean) {
  useLayoutEffect(() => {
    if (!covered) return;
    const game = document.querySelector<HTMLElement>('.site-shell');
    if (!game) return;
    game.inert = true;
    return () => {
      game.inert = false;
    };
  }, [covered]);
}

/** After "Continue" the focus is back on the game, or on the panel that stands over it. */
const focusGame = () =>
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>('.site-shell [role="dialog"], .site-shell .game-canvas')
      ?.focus({ preventScroll: true }),
  );

function CrashPopup({ crash, onReport }: { crash: CrashState; onReport: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { recovered, sent, save } = crash;
  const title = recovered ? 'The game works again' : 'The game looks like it crashed';
  // A button that had the focus may be gone: the focus stays in the dialog.
  useLayoutEffect(() => {
    const dialog = box.current?.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
  }, [recovered]);
  return (
    <div ref={box} className="crash-popup">
      <Dialog title={title} describedBy="crash-text" className="crash-dialog">
        <div id="crash-text">
          {sent ? null : <p>Do you want to report it?</p>}
          {RUN_LINE[save] ? <p className="crash-run">{RUN_LINE[save]}</p> : null}
        </div>
        {/* Mounted from the start, so that the change is read out. */}
        <p className="sr-only" role="status">
          {recovered ? title : ''}
        </p>
        <div className="crash-actions">
          {recovered ? (
            <button
              key="continue"
              type="button"
              className="game-button primary"
              onClick={() => {
                crashStore.continue();
                focusGame();
              }}
            >
              Continue
            </button>
          ) : null}
          {sent ? null : (
            <button
              key="report"
              type="button"
              className={`game-button${recovered ? '' : ' primary'}`}
              onClick={onReport}
            >
              Report
            </button>
          )}
          {recovered ? null : (
            <button
              key="reload"
              type="button"
              className={`game-button${sent ? ' primary' : ''}`}
              onClick={() => location.reload()}
            >
              Reload the game
            </button>
          )}
        </div>
      </Dialog>
    </div>
  );
}

/** The game's last picture, behind a pop-up whose page part is gone. */
function LastPicture({ files }: { files: CrashState['files'] }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true,
      made = '';
    void files.then(({ files }) => {
      if (live && files.screenshot) setUrl((made = URL.createObjectURL(files.screenshot)));
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [files]);
  return url ? <img className="crash-picture" src={url} alt="" /> : null;
}

/**
 * The crash pop-up and its report form (photoreal-only spec, section 4b), beside `GameShell` and
 * outside its error boundary: they stay when the game's own page part is gone, and a repair never
 * touches a text being written.
 */
export function CrashHost() {
  const crash = useSyncExternalStore(crashStore.subscribe, crashStore.get, () => null);
  // The crash whose report form is open.
  const [form, setForm] = useState(0);
  const close = useCallback(() => setForm(0), []);
  const sent = useCallback(() => crashStore.sent(), []);
  useInertGame(!!crash);
  if (!crash) return null;
  return (
    <div className="crash-host">
      {crash.kind === 'page' ? <LastPicture files={crash.files} /> : null}
      {form === crash.id ? (
        <FeedbackDialog
          details={crash.details}
          files={crash.files}
          prefill={PREFILL}
          showEverything
          finish={crash.recovered ? markRepaired : undefined}
          onSent={sent}
          onClose={close}
        />
      ) : (
        <CrashPopup crash={crash} onReport={() => setForm(crash.id)} />
      )}
    </div>
  );
}
