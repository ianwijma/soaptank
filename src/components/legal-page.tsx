import Link from 'next/link';
import { LEGAL_PAGES, PLACEHOLDER_MARK, type LegalSection } from './legal-text';

/** The mark that says the text is not final. Shown on a page whose text is a placeholder. */
export function PlaceholderMark() {
  return (
    <p className="legal-mark" data-testid="placeholder-mark">
      {PLACEHOLDER_MARK}
    </p>
  );
}

/** A web address in the text, up to a closing full stop or comma (the privacy contact). */
const WEB_ADDRESS = /(https:\/\/\S+?)(?=[.,]?(?:\s|$))/;

/** The text with each web address in it as a link. */
function withLinks(text: string) {
  return text.split(WEB_ADDRESS).map((part, index) =>
    index % 2 === 1 ? (
      <a key={index} href={part}>
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** One section: a heading, then short paragraphs and lists. */
export function LegalSectionView({ section }: { section: LegalSection }) {
  return (
    <section className="legal-section">
      <h2>{section.heading}</h2>
      {section.blocks.map((block, index) =>
        'text' in block ? (
          <p key={index}>{withLinks(block.text)}</p>
        ) : (
          <ul key={index}>
            {block.points.map((point) => (
              <li key={point}>{withLinks(point)}</li>
            ))}
          </ul>
        ),
      )}
    </section>
  );
}

/**
 * The statement a publisher sees at publish (docs/v2-plan.md, "Moderation and removal"). It has no
 * state of its own: the publish flow shows it and asks the question.
 */
export function PublisherStatement({ section }: { section: LegalSection }) {
  return (
    <div className="legal-statement" data-testid="publisher-statement">
      <LegalSectionView section={section} />
    </div>
  );
}

/**
 * `/terms` and `/privacy`: a plain document page outside the game frame (like the not-found page),
 * in the game's look. The links lead back to the game and across to the other page.
 */
export function LegalPage({ page }: { page: keyof typeof LEGAL_PAGES }) {
  const { title, sections, placeholder, versionLine, note } = LEGAL_PAGES[page];
  const other = LEGAL_PAGES[page === 'terms' ? 'privacy' : 'terms'];
  return (
    <main className="legal-page">
      <div className="legal-panel">
        <div className="eyebrow">SOAP TANK</div>
        <h1 className="bubble-lettering">{title}</h1>
        {versionLine ? <p data-testid="terms-version">({versionLine})</p> : null}
        {note ? (
          <p>
            <em data-testid="legal-note">{note}</em>
          </p>
        ) : null}
        {placeholder ? <PlaceholderMark /> : null}
        {sections.map((section) => (
          <LegalSectionView key={section.heading} section={section} />
        ))}
        <nav className="legal-links" aria-label="Pages">
          <Link href="/" className="game-button primary">
            BACK TO THE GAME
          </Link>
          <Link href={other.path} className="text-button">
            {other.title}
          </Link>
        </nav>
      </div>
    </main>
  );
}
