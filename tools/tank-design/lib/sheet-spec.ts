/*
 * Pure: reads the text options of a custom contact sheet.
 *   --items id:Dreadnought,file:/path/x.json@B,...  tanks in exactly this order (a bare entry is an
 *                                                  id); an @label suffix is shown before the name
 *   --row-breaks 3,7                               indexes of the tanks that start a new row
 */

export interface SheetSource {
  kind: 'id' | 'file';
  value: string;
  /** From an `@label` suffix: shown before the name on the sheet ("A (round 2) · Starship"). */
  label?: string;
}

/**
 * Split `id:...` / `file:...` entries, keeping their order. An entry may end in `@label` (the text
 * after the last `@`), e.g. `file:/p.json@A (round 2)`; no file needs editing for it.
 */
export function parseItems(spec: string): SheetSource[] {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = /^(id|file):(.*)$/.exec(entry);
      let value = (m ? m[2] : entry).trim();
      let label: string | undefined;
      const at = value.lastIndexOf('@');
      if (at >= 0 && value.slice(at + 1).trim()) {
        label = value.slice(at + 1).trim();
        value = value.slice(0, at).trim();
      }
      if (!value) throw new Error(`Empty tank in --items entry "${entry}".`);
      return { kind: m && m[1] === 'file' ? 'file' : 'id', value, ...(label ? { label } : {}) };
    });
}

/** Item indexes that start a new row: whole numbers from 1 to count - 1, sorted, without repeats. */
export function parseRowBreaks(spec: string, count: number): number[] {
  const out = new Set<number>();
  for (const part of spec.split(',').filter((s) => s.trim())) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || n >= count)
      throw new Error(`Row break "${part.trim()}" must be a whole number from 1 to ${count - 1}.`);
    out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}
