/**
 * useObservable — subscribes to a Repository Observable<T> and re-renders
 * the component on every emission. Returns the latest value.
 *
 * Mirrors the Android Flow<T>.collectAsState() pattern. Initial value is
 * whatever the Observable.get() returns (the seed for mock repos).
 */
import { useMemo, useSyncExternalStore } from "react";
import type { Observable } from "../../domain/repository/repository";

export function useObservable<T>(factory: () => Observable<T>, deps: unknown[]): T {
  // Some derived get() implementations allocate a fresh array per read.
  // Keep one snapshot until the next emission, including synchronous replay.
  const store = useMemo(() => {
    const source = factory();
    let current = source.get();
    return {
      snapshot: () => current,
      subscribe: (notify: () => void) => source.subscribe(value => {
        current = value;
        notify();
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}
