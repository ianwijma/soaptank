import { partDetails } from '@/game/core/editor-part-details';
import { partById } from '@/game/data/catalog';

/**
 * The details of a part in the right dock (decision 158): damage, description and what it adds to
 * the complexity, for the part picked in the tray or selected on the tank. No pop-up: it is part of
 * the dock, so it is there on the phone's Edit sheet as well.
 */
export function EditorPartDetails({ type }: { type: number }) {
  const part = partById(type);
  if (!part) return null;
  const { damage, summary, flavor, complexity } = partDetails(part);
  return (
    <section className="editor-part-details" aria-label={`${part.name} details`}>
      <dl>
        {damage ? (
          <div>
            <dt>Damage</dt>
            <dd>{damage.replace(/^Damage:\s*/, '')}</dd>
          </div>
        ) : null}
        <div>
          <dt>Complexity</dt>
          <dd>{complexity}</dd>
        </div>
        {summary || flavor ? (
          <div className="editor-part-description">
            <dt>Description</dt>
            <dd>
              {summary ? <span>{summary}</span> : null}
              {flavor ? <small>{flavor}</small> : null}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
