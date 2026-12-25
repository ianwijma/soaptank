'use client';
import { useEffect, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { encodeTankCode } from '@/game/services/tank-code';
import { Field, Pill } from './kit/kit';
import { Dialog, DialogBody } from './ui';

/**
 * A phone or tablet has a share window of its own; a desktop browser that has one too gets the
 * copy button only (plan, "Share button").
 */
const hasShareWindow = () =>
  typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;

/** Why a tank is shared as a code instead of a link. */
export type CodeReason = 'unpublished' | 'changed';

/**
 * What the Share button opens (plan, section 4, "Share button"). A published tank, still as it was
 * published, is shared as the link `link` (an address of the game, with its origin); any other tank
 * has no link to give, so the panel offers its code and says what whoever enters it gets.
 * `reason` says why there is no link: never published, or changed since it was.
 */
export function SharePanel({
  tank,
  link,
  reason = 'unpublished',
  onClose,
}: {
  tank: TankDesign;
  link?: string;
  reason?: CodeReason;
  onClose: () => void;
}) {
  return link ? (
    <ShareLinkPanel
      kind="tank"
      title={tank.name || 'Soap Tank tank'}
      link={link}
      explanation="Anyone with this link sees the tank in the workshop."
      dialogTitle="Share tank"
      onClose={onClose}
    />
  ) : (
    <ShareCode tank={tank} reason={reason} onClose={onClose} />
  );
}

/** What a link to a workshop page is called in its panel. */
const LINK_WORDS = {
  tank: { label: 'Tank link', copied: 'Tank link copied.' },
  publisher: { label: 'Page link', copied: 'Page link copied.' },
  pack: { label: 'Pack link', copied: 'Pack link copied.' },
} as const;

/**
 * The one panel every Share button gives for a link (plan, section 4, "Share button": the link
 * with a copy button, and the phone's own share window where the browser has one): the editor, the
 * arena and My tanks, and the workshop's tank, publisher and pack pages.
 */
export function ShareLinkPanel({
  kind,
  title,
  link,
  explanation,
  dialogTitle,
  onClose,
}: {
  kind: keyof typeof LINK_WORDS;
  /** The name the share window gives the link. */
  title: string;
  link: string;
  explanation: string;
  dialogTitle: string;
  onClose: () => void;
}) {
  return (
    <ShareText
      title={title}
      dialogTitle={dialogTitle}
      label={LINK_WORDS[kind].label}
      text={link}
      explanation={explanation}
      copyName="COPY LINK"
      copied={LINK_WORDS[kind].copied}
      by="link"
      onClose={onClose}
    />
  );
}

/** The panel for a link: the link in a box, a copy button, and the share window where there is one. */
function ShareText({
  title,
  dialogTitle = 'Share tank',
  label,
  text,
  explanation,
  copyName,
  copied,
  by,
  onClose,
}: {
  title: string;
  dialogTitle?: string;
  label: string;
  text: string;
  explanation: string;
  copyName: string;
  copied: string;
  by: 'link' | 'code';
  onClose: () => void;
}) {
  const [status, setStatus] = useState(''),
    [shareWindow] = useState(hasShareWindow);
  return (
    <Dialog title={dialogTitle} onClose={onClose} split>
      <DialogBody>
        <p className="share-explanation">{explanation}</p>
        <Field tall>
          <textarea
            className="tank-code"
            aria-label={label}
            spellCheck={false}
            readOnly
            value={text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </Field>
        <p role="status">{status}</p>
      </DialogBody>
      <div className="dialog-actions">
        <Pill onClick={onClose}>Back</Pill>
        {shareWindow ? (
          <Pill
            disabled={!text}
            onClick={async () => {
              try {
                await navigator.share(by === 'link' ? { title, url: text } : { title, text });
              } catch (error) {
                // Closing the share window without choosing is no failure.
                if (error instanceof Error && error.name === 'AbortError') return;
                setStatus(`The share window did not open. Copy the ${by} instead.`);
              }
            }}
          >
            SHARE…
          </Pill>
        ) : null}
        <Pill
          tone="sun"
          disabled={!text}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setStatus(copied);
            } catch {
              setStatus(`Select and copy the ${by} from the box.`);
            }
          }}
        >
          {copyName}
        </Pill>
      </div>
    </Dialog>
  );
}

/** The panel for a tank with no link: its code, and what whoever enters it gets. */
function ShareCode({
  tank,
  reason,
  onClose,
}: {
  tank: TankDesign;
  reason: CodeReason;
  onClose: () => void;
}) {
  const [code, setCode] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    void encodeTankCode(tank)
      .then((value) => {
        if (!cancelled) setCode(value);
      })
      .catch((problem) => {
        if (!cancelled) setError(problem instanceof Error ? problem.message : 'Cannot share tank.');
      });
    return () => {
      cancelled = true;
    };
  }, [tank]);
  // The code is shared as text; until it is made the panel is the same box, empty.
  return error ? (
    <ShareText
      title={tank.name || 'Soap Tank tank'}
      label="Tank code"
      text=""
      explanation={error}
      copyName="COPY CODE"
      copied="Tank code copied."
      by="code"
      onClose={onClose}
    />
  ) : (
    <ShareText
      title={tank.name || 'Soap Tank tank'}
      label="Tank code"
      text={code}
      explanation={
        reason === 'changed'
          ? 'This tank was changed after it was published, so its link would show the older version. Share its code instead: anyone who enters the code gets a copy of this version. To share a link, publish the new version.'
          : 'This tank is not published, so it has no link. Share its code instead: anyone who enters the code gets a copy of the tank.'
      }
      copyName="COPY CODE"
      copied="Tank code copied."
      by="code"
      onClose={onClose}
    />
  );
}
