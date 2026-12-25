'use client';
import { useMemo, useState, type ReactNode } from 'react';
import type { TankDesign } from '@/game/core/types';
import { exportDesign, importDesign } from '@/game/services/profile';
import { viewerTankIdentity } from '@/game/core/viewer-storage';
import { libraryOrder, visibleLibrary } from '@/game/core/library-order';
import { inTier, libraryCardOf, SUBSCRIBED_MARK } from '@/game/core/library-card';
import { editedLink, ownShare, type PublishedLink } from '@/game/core/published';
import type { Subscription } from '@/game/core/subscriptions';
import { remixLineOfOwn, tankLink } from '@/game/core/workshop-tank-page';
import { OWN_TANKS_MAX } from '@/game/core/profile-validation';
import type { WorkshopReference } from '@/game/core/workshop-reference';
import { versionButtonLabel } from '@/game/core/version-picker';
import { subscriptionDesign, type CopyResult } from '@/game/services/workshop-library';
import { Pill } from './kit/kit';
import { SharePanel, ShareLinkPanel } from './share-panel';
import { RemixPicker } from './remix-picker';
import { TankCodeDialog } from './tank-code-dialog';
import { useRemixReachable } from './workshop/use-remix-reachable';
import { TierRow } from './workshop/filter-band';
import { WorkshopTankCard } from './workshop/tank-card';
import { Icon } from './ui';
import './editor/editor.css';
import './workshop/workshop.css';
import './tank-library.css';

const COPY_NOTICE: Record<CopyResult['status'], (name: string) => string> = {
  copied: (name) => `${name} is now one of your own tanks, and you can edit it.`,
  full: () => 'Your library is full. Delete a tank to make room.',
  unreadable: () => 'This tank cannot be read, so it cannot be copied.',
};

/**
 * My tanks (decisions 119, 130, 140; mockup `library.png`): a gallery of the workshop's one card,
 * the tank last changed or added first, the player's own and the subscribed tanks mixed. An own tank
 * has the links it always had (Edit, JSON, Share, Delete); a subscribed tank is read-only, with the
 * version button ("Pick a version", or "Upgrade" while a newer version is unseen) and Unsubscribe.
 * The screen fills the window beside the stage, like the workshop, so its sizes are real pixels.
 */
export function TankLibrary({
  tanks,
  subscriptions = [],
  changed = {},
  published = [],
  onCopy,
  onUnsubscribe,
  onOpenVersions,
  onEdit,
  onEditCode,
  onImport,
  onRemix,
  onTry,
  onTryCode,
  onReference,
  onPublisher,
  onDelete,
  onBack,
  accountSection,
  onWorkshop,
}: {
  /** The account's own library, shown only while logged in (`AccountLibrarySection`). */
  accountSection?: ReactNode;
  tanks: TankDesign[];
  /** Workshop tanks the player subscribed to: read-only, each at one fixed version. */
  subscriptions?: Subscription[];
  /** When each entry was last changed or added (`Profile.libraryChanged`), for the order. */
  changed?: Record<string, number>;
  /** The player's own tanks that are published (`Profile.published`), for the version mark. */
  published?: readonly PublishedLink[];
  /** Copy a subscribed tank to the library as an editable tank of the player's own. */
  onCopy?: (subscription: Subscription) => CopyResult['status'];
  onUnsubscribe?: (subscription: Subscription) => void;
  /**
   * The player pressed "Pick a version" or "Upgrade" on a subscribed tank. The picker is a
   * window-sized pop-up (real pixels), so the shell shows it beside the stage, like the editor.
   */
  onOpenVersions?: (id: string) => void;
  onEdit: (t: TankDesign) => void;
  /**
   * "Open in editor" in the Enter tank code window: the pasted tank opens as an unsaved copy the
   * device holds as a draft. Without it the window opens it as a library tank is opened.
   */
  onEditCode?: (t: TankDesign) => void;
  onImport: (t: TankDesign) => void;
  /**
   * "Remix a built-in" (decision 69): the draft of the copy the editor opens on. Without it the
   * screen offers no Remix.
   */
  onRemix?: (draft: TankDesign) => void;
  /** Drive a tank from a code in the arena, without adding it to the library. */
  onTry: (t: TankDesign) => void;
  /** The same for a tank from a pasted code (which the device holds as a draft); else `onTry`. */
  onTryCode?: (t: TankDesign) => void;
  /** A workshop link pasted into the code window: the workshop opens on that tank's page. */
  onReference: (reference: WorkshopReference) => void;
  /**
   * The author's name on a subscribed card (decision 119): the workshop opens on that publisher's
   * page. A subscription with no publisher id kept, and a deleted user, have no page: plain text.
   */
  onPublisher?: (publisher: { id: string; handle: string | null }) => void;
  onDelete: (tank: TankDesign) => void;
  onBack: () => void;
  /** Opens the workshop (decision 150), to find tanks by others for this library. */
  onWorkshop: () => void;
}) {
  const [error, setError] = useState(''),
    [deleting, setDeleting] = useState<TankDesign | null>(null),
    [pasting, setPasting] = useState(false),
    [remixing, setRemixing] = useState(false),
    [sharing, setSharing] = useState<TankDesign | null>(null),
    // A subscribed tank's Share (plan, "Share button": library entries): the workshop link of the
    // version held, the one the card shows.
    [sharingSubscription, setSharingSubscription] = useState<Subscription | null>(null),
    [leaving, setLeaving] = useState<string | null>(null),
    [notice, setNotice] = useState(''),
    // The tier row (decision 130): "All" until the player picks a tier.
    [tier, setTier] = useState<number | 'all'>('all');
  // The list in its order; a subscribed tank is drawn from its code, and one that cannot be read
  // keeps a card to unsubscribe.
  const entries = useMemo(
    () =>
      visibleLibrary(libraryOrder({ tanks, subscriptions, libraryChanged: changed })).map(
        (entry) => {
          const design = entry.kind === 'own' ? entry.tank : subscriptionDesign(entry.subscription);
          return { entry, design, shown: libraryCardOf(entry, design, published) };
        },
      ),
    [tanks, subscriptions, changed, published],
  );
  const visible = entries.filter(({ shown }) => inTier(shown, tier));
  // A link to a Workshop original waits until that version is known to be there (decision 80).
  const reachable = useRemixReachable(entries.map(({ shown }) => shown.remixOf));
  // A published tank still as it was published gives its link; any other, its code. Worked out
  // when Share is pressed, not at every draw (it hashes the tank's parts).
  const give = useMemo(
    () => (sharing ? ownShare(editedLink({ published }, { ownTank: sharing.id }), sharing) : null),
    [sharing, published],
  );
  return (
    <div className="workshop-screen library-screen" data-testid="library-screen">
      <header className="wk-top library-top">
        <button
          type="button"
          className="editor-pill"
          aria-label="Back to main menu"
          onClick={onBack}
        >
          <Icon name="back" size={20} />
        </button>
        <h2 className="library-title">MY TANKS</h2>
        {onRemix ? (
          <button
            type="button"
            className="editor-pill library-top-first"
            data-testid="remix-open"
            onClick={() => setRemixing(true)}
          >
            <Icon name="remix" size={16} />
            REMIX A BUILT-IN
          </button>
        ) : null}
        <button
          type="button"
          className={onRemix ? 'editor-pill' : 'editor-pill library-top-first'}
          onClick={onWorkshop}
        >
          <Icon name="workshop" size={16} />
          BROWSE WORKSHOP
        </button>
        <button type="button" className="editor-pill" onClick={() => setPasting(true)}>
          ENTER TANK CODE
        </button>
        <label className="editor-pill">
          IMPORT FILE
          <input
            type="file"
            accept=".json"
            aria-label="Import tank design"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                if (file.size > 200000) throw new Error('Choose a tank file under 200 KB.');
                onImport(importDesign(await file.text()));
                setError('');
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Cannot import tank.');
              }
              e.target.value = '';
            }}
          />
        </label>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="library-notice" role="status">
          {notice}
        </p>
      ) : null}
      {entries.length ? (
        <section className="wk-band library-band" aria-label="Filters">
          <div className="wk-band-row">
            <TierRow tier={tier} onTier={setTier} />
          </div>
        </section>
      ) : null}
      {entries.length || accountSection ? (
        <div className="saved-tanks wk-list">
          {/* Always in the page, so a screen reader hears the words when they appear. */}
          <p className="library-none" role="status">
            {entries.length > 0 && visible.length === 0
              ? `No tank of tier ${tier} in your library.`
              : ''}
          </p>
          <ul className="wk-grid">
            {visible.map(({ entry, design, shown }) => (
              <li
                key={
                  entry.kind === 'own'
                    ? `${entry.tank.id}:${entry.tank.avatar}:${viewerTankIdentity(entry.tank)}`
                    : entry.subscription.id
                }
              >
                {entry.kind === 'own' ? (
                  <WorkshopTankCard
                    card={shown.card}
                    facts={shown.facts}
                    tank={design}
                    mark=""
                    remix={remixLineOfOwn(shown.remixOf, reachable(shown.remixOf))}
                    onRemixOpen={(link) => onReference({ id: link.id, version: link.version })}
                  >
                    <button type="button" className="wk-link" onClick={() => onEdit(entry.tank)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="wk-link"
                      onClick={() => exportDesign(entry.tank)}
                    >
                      JSON
                    </button>
                    <button
                      type="button"
                      className="wk-link"
                      onClick={() => setSharing(entry.tank)}
                    >
                      Share
                    </button>
                    {deleting === entry.tank ? (
                      <button
                        type="button"
                        className="wk-link"
                        onClick={() => {
                          onDelete(entry.tank);
                          setDeleting(null);
                        }}
                      >
                        Confirm delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="wk-link"
                        onClick={() => setDeleting(entry.tank)}
                      >
                        Delete
                      </button>
                    )}
                  </WorkshopTankCard>
                ) : (
                  <WorkshopTankCard
                    card={shown.card}
                    facts={shown.facts}
                    tank={design}
                    mark={SUBSCRIBED_MARK}
                    className="subscribed-tank"
                    onPublisher={
                      onPublisher
                        ? (card) =>
                            card.publisher.id === null
                              ? undefined
                              : onPublisher({
                                  id: card.publisher.id,
                                  handle: card.publisher.handle,
                                })
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      className="library-pill"
                      data-upgrade={
                        versionButtonLabel(entry.subscription) === 'Upgrade' || undefined
                      }
                      onClick={() => onOpenVersions?.(entry.subscription.id)}
                    >
                      {versionButtonLabel(entry.subscription)}
                    </button>
                    {design?.avatar ? (
                      <button type="button" className="wk-link" onClick={() => onTry(design)}>
                        Try
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="wk-link"
                      onClick={() => setSharingSubscription(entry.subscription)}
                    >
                      Share
                    </button>
                    {design && onCopy ? (
                      <button
                        type="button"
                        className="wk-link"
                        onClick={() =>
                          setNotice(
                            COPY_NOTICE[onCopy(entry.subscription)](entry.subscription.name),
                          )
                        }
                      >
                        Copy to library
                      </button>
                    ) : null}
                    {onUnsubscribe ? (
                      leaving === entry.subscription.id ? (
                        <button
                          type="button"
                          className="wk-link wk-link-end"
                          onClick={() => {
                            onUnsubscribe(entry.subscription);
                            setLeaving(null);
                          }}
                        >
                          Confirm unsubscribe
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="wk-link wk-link-end"
                          onClick={() => setLeaving(entry.subscription.id)}
                        >
                          Unsubscribe
                        </button>
                      )
                    ) : null}
                  </WorkshopTankCard>
                )}
              </li>
            ))}
          </ul>
          {accountSection}
        </div>
      ) : (
        <div className="empty-library">
          <Icon name="library" size={52} />
          <h3>A world of your own.</h3>
          <p>
            Create an enemy tank from the main menu,
            <br />
            or save your own avatar as you grow.
          </p>
          <Pill tone="sun" onClick={onBack}>
            BACK TO MENU
          </Pill>
        </div>
      )}
      {remixing && onRemix ? (
        <RemixPicker
          full={tanks.length >= OWN_TANKS_MAX}
          onRemix={(design) => {
            setRemixing(false);
            onRemix(design);
          }}
          onClose={() => setRemixing(false)}
        />
      ) : null}
      {pasting ? (
        <TankCodeDialog
          onImport={onImport}
          onTry={onTryCode ?? onTry}
          onEdit={onEditCode ?? onEdit}
          onReference={onReference}
          onClose={() => setPasting(false)}
        />
      ) : null}
      {sharingSubscription ? (
        <ShareLinkPanel
          kind="tank"
          dialogTitle="Share tank"
          title={sharingSubscription.name}
          explanation="Anyone with this link sees the tank in the workshop."
          link={tankLink(location.origin, sharingSubscription.id, sharingSubscription.version)}
          onClose={() => setSharingSubscription(null)}
        />
      ) : null}
      {sharing && give ? (
        <SharePanel
          tank={sharing}
          link={give.kind === 'link' ? tankLink(location.origin, give.id, null) : undefined}
          reason={give.kind === 'code' ? give.reason : undefined}
          onClose={() => setSharing(null)}
        />
      ) : null}
    </div>
  );
}
