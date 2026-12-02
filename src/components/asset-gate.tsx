'use client';
import { useState } from 'react';
import { AssetPack } from '@/game/assets/asset-pack';
import { BubbleText } from './ui';
import { ProfileSelector } from './profile-selector';
/**
 * The start screen: the profile slots and Play. Play builds the artwork the first time; when the
 * artwork is already there (the player came back from the menu to pick another profile) it goes on
 * at once. The selector has already selected the slot when Play starts anything.
 */
export function AssetGate({
  pack,
  onReady,
}: {
  pack: AssetPack | null;
  onReady: (pack: AssetPack) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null),
    [label, setLabel] = useState(''),
    [error, setError] = useState('');
  async function load() {
    if (progress !== null) return;
    setError('');
    if (pack) {
      onReady(pack);
      return;
    }
    setProgress(0);
    try {
      onReady(
        await AssetPack.build((n, text) => {
          setProgress(n);
          setLabel(text);
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to prepare the artwork.');
      setProgress(null);
    }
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
          <ProfileSelector autoFocus={pack !== null} onPlay={() => void load()} />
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
    </div>
  );
}
