import { useEffect, useState } from 'preact/hooks';
import { liveQuery } from 'dexie';

/**
 * Runs a database query and runs it again whenever the tables it read change
 * (a sale, a payment, a return...). Returns undefined until the first result.
 */
export function useLive<T>(query: () => Promise<T>, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const sub = liveQuery(query).subscribe({
      next: (v) => alive && setValue(() => v),
      error: (e) => console.error('live query failed', e),
    });
    return () => {
      alive = false;
      sub.unsubscribe();
    };
  }, deps);
  return value;
}
