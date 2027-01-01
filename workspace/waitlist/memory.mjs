// An in-memory stand-in for the table, used by tests and the local preview.
export function memory() {
  const counts = new Map();
  const signups = new Map();
  return {
    counts,
    signups,
    async count(id, max) {
      const n = counts.get(id) ?? 0;
      if (n >= max) return false;
      counts.set(id, n + 1);
      return true;
    },
    async add(email, at) {
      if (!signups.has(email)) signups.set(email, at);
    },
  };
}
