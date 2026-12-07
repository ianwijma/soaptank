'use client';
import { useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { exportDesign, importDesign } from '@/game/services/profile';
import { viewerTankIdentity } from '@/game/core/viewer-storage';
import { SharePanel } from './share-panel';
import { TankCodeDialog } from './tank-code-dialog';
import { TankPreview } from './tank-preview';
import { Icon } from './ui';
export function TankLibrary({
  tanks,
  onEdit,
  onImport,
  onTry,
  onDelete,
  onBack,
  onWorkshop,
}: {
  tanks: TankDesign[];
  onEdit: (t: TankDesign) => void;
  onImport: (t: TankDesign) => void;
  /** Drive a tank from a code in the arena, without adding it to the library. */
  onTry: (t: TankDesign) => void;
  onDelete: (tank: TankDesign) => void;
  onBack: () => void;
  /** Opens the workshop (decision 150), to find tanks by others for this library. */
  onWorkshop: () => void;
}) {
  const [error, setError] = useState(''),
    [deleting, setDeleting] = useState<TankDesign | null>(null),
    [pasting, setPasting] = useState(false),
    [sharing, setSharing] = useState<TankDesign | null>(null);
  return (
    <div className="tank-library stage-background">
      <div className="library-top">
        <button className="icon-button" aria-label="Back to main menu" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2>MY TANKS</h2>
        <button type="button" className="library-pill" onClick={onWorkshop}>
          <Icon name="workshop" size={14} />
          Browse workshop
        </button>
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
      {tanks.length ? (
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
