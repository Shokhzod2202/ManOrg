/** A tiny event: who listens hears it. */
export function event<T = void>() {
  const listeners = new Set<(v: T) => void>();
  return {
    on(f: (v: T) => void): () => void {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    fire(v: T): void {
      for (const f of [...listeners]) f(v);
    },
  };
}
