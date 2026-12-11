/*
 * Pure: reads the text options of a custom contact sheet.
 *   --items id:Dreadnought,file:/path/x.json,...   tanks in exactly this order (a bare entry is an id)
 *   --row-breaks 3,7                               indexes of the tanks that start a new row
 */

export interface SheetSource {
  kind: 'id' | 'file';
  value: string;
}

/** Split `id:...` / `file:...` entries, keeping their order. */
export function parseItems(spec: string): SheetSource[] {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const m = /^(id|file):(.*)$/.exec(entry);
      const value = (m ? m[2] : entry).trim();
      if (!value) throw new Error(`Empty tank in --items entry "${entry}".`);
      return { kind: m && m[1] === 'file' ? 'file' : 'id', value };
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
