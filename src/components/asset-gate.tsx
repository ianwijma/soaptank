'use client';
import { useState } from 'react';
import { AssetPack } from '@/game/assets/asset-pack';
import { BubbleText } from './ui';
import type { PlayChoice } from '@/game/services/profile-slots';
import { ProfileSelector } from './profile-selector';
/**
 * The start screen: the profile slots and Play. Play builds the artwork the first time; when the
 * artwork is already there (the player came back from the menu to pick another profile) it goes on
 * at once. The selector has already selected the slot when Play starts anything, and hands over
 * the slot it chose: `onReady` gets exactly that choice, whatever the shared selection says by then.
 * `onReady` answers with the reason when that slot can no longer be played; the selector shows again
 * (read afresh) with the reason.
 */
export function AssetGate({
  pack,
  onReady,
}: {
  pack: AssetPack | null;
  onReady: (pack: AssetPack, choice: PlayChoice) => string | null;
}) {
  const [progress, setProgress] = useState<number | null>(null),
    [label, setLabel] = useState(''),
    [error, setError] = useState(''),
    // A new key makes the selector read the slots again (after a slot turned out unplayable).
    [reads, setReads] = useState(0);
  async function load(choice: PlayChoice) {
    if (progress !== null) return;
    setError('');
    if (pack) {
      const problem = onReady(pack, choice);
      if (problem) {
        setError(problem);
        setReads((n) => n + 1);
      }
      return;
    }
    setProgress(0);
    try {
      const problem = onReady(
        await AssetPack.build((n, text) => {
          setProgress(n);
          setLabel(text);
        }),
        choice,
      );
      if (problem) setError(problem);
      setReads((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to prepare the artwork.');
    }
    setProgress(null);
  }
  return (
    <div className="asset-gate stage-background">
      <div className="gate-bubbles" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="gate-wordmark">
        <BubbleText size={40}>soap tank</BubbleText>
      </div>
      <div className="asset-panel">
        <div className="eyebrow">ARENA SHOOTER</div>
        <h1>Build a tank out of bubbles.</h1>
        {progress === null ? (
          <ProfileSelector
            key={reads}
            autoFocus={pack !== null}
            onPlay={(choice) => void load(choice)}
          />
        ) : (
          <div className="asset-progress" role="status">
            <div className="loading-bubble">
              {Math.round(progress * 100)}
              <small>%</small>
            </div>
            <p>{label}</p>
            <progress max="1" value={progress} aria-label="Loading progress" />
          </div>
        )}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <nav className="gate-legal" aria-label="Terms and privacy">
        <a href="/terms">Terms</a>
        <a href="/privacy">Privacy</a>
      </nav>
    </div>
  );
}
