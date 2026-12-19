// Owner: scheduler-blog agent. Topic rotation (pure).

export interface TopicLike {
  id: string;
  blogType: string;
  createdAt: Date | number;
}

const ts = (d: Date | number) => (typeof d === "number" ? d : d.getTime());

/**
 * Interleave topics across blog types (round-robin), oldest topic first within each type.
 * Types are ordered by their oldest topic; rotation starts after `lastBlogType` when given,
 * so consecutive dispatcher runs keep alternating types.
 */
export function orderTopicsRoundRobin<T extends TopicLike>(topics: T[], lastBlogType?: string | null): T[] {
  const groups = new Map<string, T[]>();
  for (const t of [...topics].sort((a, b) => ts(a.createdAt) - ts(b.createdAt) || a.id.localeCompare(b.id))) {
    const g = groups.get(t.blogType);
    if (g) g.push(t);
    else groups.set(t.blogType, [t]);
  }
  let types = [...groups.keys()];
  if (lastBlogType && types.length > 1) {
    const i = types.indexOf(lastBlogType);
    if (i >= 0) types = [...types.slice(i + 1), ...types.slice(0, i + 1)];
  }
  const out: T[] = [];
  for (let round = 0; out.length < topics.length; round++) {
    for (const type of types) {
      const t = groups.get(type)![round];
      if (t) out.push(t);
    }
  }
  return out;
}
