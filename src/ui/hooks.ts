import { liveQuery } from "dexie";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Undefined while loading; re-runs whenever the queried tables change. */
export function useLive<T>(query: () => Promise<T>, key: string): T | undefined {
  const [state, setState] = useState<{ key: string; value: T }>();
  const latest = useRef(query);
  latest.current = query;
  useEffect(() => {
    const subscription = liveQuery(() => latest.current()).subscribe({
      next: (value) => setState({ key, value }),
      error: (error) => console.error(error),
    });
    return () => subscription.unsubscribe();
  }, [key]);
  // Never hand out the previous key's data.
  return state?.key === key ? state.value : undefined;
}

const subscribeOnline = (notify: () => void) => {
  addEventListener("online", notify);
  addEventListener("offline", notify);
  return () => {
    removeEventListener("online", notify);
    removeEventListener("offline", notify);
  };
};
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine);

export type Task<T> =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; value: T }
  | { state: "failed"; error: unknown };

/** Runs one async task at a time for the interface; a newer run replaces an older one. */
export function useTask<T>() {
  const [task, setTask] = useState<Task<T>>({ state: "idle" });
  const run = useRef(0);
  const start = async (work: () => Promise<T>) => {
    const id = ++run.current;
    setTask({ state: "running" });
    try {
      const value = await work();
      if (run.current === id) setTask({ state: "done", value });
    } catch (error) {
      if (run.current === id) setTask({ state: "failed", error });
    }
  };
  const reset = () => {
    run.current++;
    setTask({ state: "idle" });
  };
  return { task, start, reset };
}
