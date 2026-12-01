// The rows of the Arrange sheet, latest on top as the tour's list reads: each
// day's heading, then its entries. An entry dragged under another day's heading
// moves to that day.
const HEAD = "day:";

export const isDay = (row: string) => row.startsWith(HEAD);
export const dayOf = (row: string) => row.slice(HEAD.length);

/** `entries` in the order to show: latest first. */
export function rowsOf(entries: { id: string; date: string }[]): string[] {
  return entries.flatMap((e, i) => (e.date === entries[i - 1]?.date ? [e.id] : [HEAD + e.date, e.id]));
}

export function moveRow(rows: string[], from: number, to: number): string[] {
  // A row removed by a sync while being dragged: nothing else moves in its place.
  if (from < 0 || to < 0) return rows;
  const next = [...rows];
  next.splice(to, 0, ...next.splice(from, 1));
  // Nothing goes above the first day's heading.
  if (!isDay(next[0])) [next[0], next[1]] = [next[1], next[0]];
  return next;
}

/** The day whose heading this row is under. */
export function dayAt(rows: string[], at: number): string {
  for (let i = at; i >= 0; i--) if (isDay(rows[i])) return dayOf(rows[i]);
  return "";
}

/** What to save: the entries oldest first, and those now under another day. */
export function planOf(rows: string[], was: Map<string, string>) {
  const ids: string[] = [];
  const moves: { id: string; date: string }[] = [];
  rows.forEach((row, at) => {
    if (isDay(row)) return;
    ids.push(row);
    const date = dayAt(rows, at);
    if (was.get(row) !== date) moves.push({ id: row, date });
  });
  // Saved in the order things happened, which is what a report reads.
  return { ids: ids.reverse(), moves };
}
