'use client';
import { useMemo, useState, type ReactNode } from 'react';
import type { TankDesign } from '@/game/core/types';
import { exportDesign, importDesign } from '@/game/services/profile';
import { viewerTankIdentity } from '@/game/core/viewer-storage';
import type { Subscription } from '@/game/core/subscriptions';
import { versionButtonLabel } from '@/game/core/version-picker';
import { subscriptionDesign, type CopyResult } from '@/game/services/workshop-library';
import { SharePanel } from './share-panel';
import { TankCodeDialog } from './tank-code-dialog';
import { TankPreview } from './tank-preview';
import { Icon } from './ui';

const COPY_NOTICE: Record<CopyResult['status'], (name: string) => string> = {
  copied: (name) => `${name} is now one of your own tanks, and you can edit it.`,
  full: () => 'Your library is full. Delete a tank to make room.',
  unreadable: () => 'This tank cannot be read, so it cannot be copied.',
};

export function TankLibrary({
  tanks,
  subscriptions = [],
  onCopy,
  onUnsubscribe,
  onOpenVersions,
  onEdit,
  onImport,
  onTry,
  onDelete,
  onBack,
  accountSection,
}: {
  /** The account's own library, shown only while logged in (`AccountLibrarySection`). */
  accountSection?: ReactNode;
  tanks: TankDesign[];
  /** Workshop tanks the player subscribed to: read-only, each at one fixed version. */
  subscriptions?: Subscription[];
  /** Copy a subscribed tank to the library as an editable tank of the player's own. */
  onCopy?: (subscription: Subscription) => CopyResult['status'];
  onUnsubscribe?: (subscription: Subscription) => void;
  /**
   * The player pressed "Pick a version" or "Upgrade" on a subscribed tank. The picker is a
   * window-sized pop-up (real pixels), so the shell shows it beside the stage, like the editor.
   */
  onOpenVersions?: (id: string) => void;
  onEdit: (t: TankDesign) => void;
  onImport: (t: TankDesign) => void;
  /** Drive a tank from a code in the arena, without adding it to the library. */
  onTry: (t: TankDesign) => void;
  onDelete: (tank: TankDesign) => void;
  onBack: () => void;
}) {
  const [error, setError] = useState(''),
    [deleting, setDeleting] = useState<TankDesign | null>(null),
    [pasting, setPasting] = useState(false),
    [sharing, setSharing] = useState<TankDesign | null>(null),
    [leaving, setLeaving] = useState<string | null>(null),
    [notice, setNotice] = useState('');
  // A subscribed tank is drawn from its code; one that cannot be read keeps a card to unsubscribe.
  const subscribed = useMemo(
    () =>
      subscriptions.map((subscription) => ({
        subscription,
        design: subscriptionDesign(subscription),
      })),
    [subscriptions],
  );
  return (
    <div className="tank-library stage-background">
      <div className="library-top">
        <button className="icon-button" aria-label="Back to main menu" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>MY TANKS</h2>
        <button className="game-button" onClick={() => setPasting(true)}>
          ENTER TANK CODE
        </button>
        <label className="game-button">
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
      </div>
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
      {tanks.length || subscribed.length || accountSection ? (
        <div className="saved-tanks">
          {tanks.map((t) => (
            <article key={`${t.id}:${t.avatar}:${viewerTankIdentity(t)}`}>
              <button className="saved-tank-image" onClick={() => onEdit(t)}>
                <TankPreview tank={t} size={110} />
                <strong>{t.name}</strong>
                <span>
                  {t.avatar ? 'Avatar' : 'Enemy'} · Class {t.classId}
                </span>
              </button>
              <div>
                <button onClick={() => onEdit(t)}>Edit</button>
                <button onClick={() => exportDesign(t)}>JSON</button>
                <button onClick={() => setSharing(t)}>Share</button>
                {deleting === t ? (
                  <button
                    onClick={() => {
                      onDelete(t);
                      setDeleting(null);
                    }}
                  >
                    Confirm delete
                  </button>
                ) : (
                  <button onClick={() => setDeleting(t)}>Delete</button>
                )}
              </div>
            </article>
          ))}
          {subscribed.length ? <h3 className="saved-heading">SUBSCRIBED</h3> : null}
          {subscribed.map(({ subscription, design }) => (
            <article key={subscription.id} className="subscribed-tank" data-tank={subscription.id}>
              <div className="saved-tank-image">
                {design ? <TankPreview tank={design} size={110} /> : null}
                <strong>{subscription.name}</strong>
                <span>
                  by {subscription.handle ?? 'deleted user'} · Subscribed · v{subscription.version}
                </span>
              </div>
              <div className="subscribed-actions">
                <button
                  className="library-pill"
                  data-upgrade={versionButtonLabel(subscription) === 'Upgrade' || undefined}
                  onClick={() => onOpenVersions?.(subscription.id)}
                >
                  {versionButtonLabel(subscription)}
                </button>
                {design?.avatar ? (
                  <button className="library-pill" onClick={() => onTry(design)}>
                    Try
                  </button>
                ) : null}
                {design && onCopy ? (
                  <button
                    className="library-pill"
                    onClick={() => setNotice(COPY_NOTICE[onCopy(subscription)](subscription.name))}
                  >
                    Copy to library
                  </button>
                ) : null}
                {onUnsubscribe ? (
                  leaving === subscription.id ? (
                    <button
                      className="library-pill"
                      onClick={() => {
                        onUnsubscribe(subscription);
                        setLeaving(null);
                      }}
                    >
                      Confirm unsubscribe
                    </button>
                  ) : (
                    <button className="library-pill" onClick={() => setLeaving(subscription.id)}>
                      Unsubscribe
                    </button>
                  )
                ) : null}
              </div>
            </article>
          ))}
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
          <button className="game-button" onClick={onBack}>
            BACK TO MENU
          </button>
        </div>
      )}
      {pasting ? (
        <TankCodeDialog onImport={onImport} onTry={onTry} onClose={() => setPasting(false)} />
      ) : null}
      {sharing ? <SharePanel tank={sharing} onClose={() => setSharing(null)} /> : null}
    </div>
  );
}
