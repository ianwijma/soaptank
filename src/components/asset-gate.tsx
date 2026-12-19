'use client';
import { useState } from 'react';
import { AssetPack } from '@/game/assets/asset-pack';
import { BubbleText } from './ui';
import { expirePreviewStorage } from '@/game/services/preview-expiry';
import { PROFILE_CHANGED, startOneProfile, type PlayChoice } from '@/game/services/profile-slots';
/**
 * The start screen: Play. For now a browser has one profile (decision 170), so there is nothing to
 * choose: Play starts the one profile (`startOneProfile`, which runs the one-time migration first)
 * and builds the artwork. `onReady` gets the choice made when Play was pressed, whatever another
 * tab does while the artwork is built, and answers with the reason when that profile can no longer
 * be played; Play then shows again.
 */
export function AssetGate({
  onReady,
}: {
  onReady: (pack: AssetPack, choice: PlayChoice) => string | null;
}) {
  const [progress, setProgress] = useState<number | null>(null),
    [label, setLabel] = useState(''),
    [error, setError] = useState('');
  async function load() {
    if (progress !== null) return;
    setError('');
    // Preview builds: saves older than 7 days are cleared before the profile or a run is read.
    expirePreviewStorage();
    const started = startOneProfile();
    if (!started.ok) {
      setError(
        started.reason === PROFILE_CHANGED
          ? 'The profile changed in another tab. Press Play again.'
          : started.reason,
      );
      return;
    }
    setProgress(0);
    try {
      const problem = onReady(
        await AssetPack.build((n, text) => {
          setProgress(n);
          setLabel(text);
        }),
        started.choice,
      );
      if (problem)
        setError(
          problem === PROFILE_CHANGED
            ? 'The profile changed in another tab. Press Play again.'
            : problem,
        );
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
          <button className="play-button" onClick={() => void load()}>
            Play <span aria-hidden="true">→</span>
          </button>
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
