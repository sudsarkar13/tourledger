// The places offered under From and To: those already typed on any journey or
// quick entry, so the same one is spelled the same way every time.
type Journey = { from: string; to: string; tour_id?: string };

const key = (place: string) => place.trim().toLowerCase();

/**
 * Places to offer in one end of a journey, the likeliest first: those travelled
 * to or from the `other` end before, then this tour's, then the most used.
 * The spelling kept is the first met: expenses come latest date first.
 */
export function places(journeys: Journey[], tourId: string, other: string): string[] {
  const found = new Map<string, { name: string; paired: number; here: number; used: number }>();
  for (const journey of journeys) {
    for (const [end, opposite] of [
      [journey.from, journey.to],
      [journey.to, journey.from],
    ]) {
      const id = key(end);
      // A journey cannot start and end in the same place.
      if (!id || id === key(other)) continue;
      const place = found.get(id) ?? { name: end.trim(), paired: 0, here: 0, used: 0 };
      place.used += 1;
      if (other.trim() && key(opposite) === key(other)) place.paired += 1;
      if (tourId && journey.tour_id === tourId) place.here += 1;
      found.set(id, place);
    }
  }
  return [...found.values()]
    .sort((a, b) => b.paired - a.paired || b.here - a.here || b.used - a.used || a.name.localeCompare(b.name))
    .map((p) => p.name);
}

/** Those matching what is typed, the ones starting with it first. */
export function matching(list: string[], typed: string, most = 6): string[] {
  const wanted = key(typed);
  const starts = list.filter((p) => key(p).startsWith(wanted));
  const within = list.filter((p) => !key(p).startsWith(wanted) && key(p).includes(wanted));
  const found = [...starts, ...within];
  // Nothing to offer once it is typed in full and nothing else resembles it.
  if (found.length === 1 && found[0] === typed) return [];
  return found.slice(0, most);
}
