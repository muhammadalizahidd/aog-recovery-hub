import { localFetch } from '#backend';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type Role = 'lead' | 'coordinator' | 'reviewer' | 'manager' | 'viewer';
export type User = { id: number; name: string; role: Role; email: string };
export type Weights = { time: number; documents: number; shipping: number; price: number };
export type State = {
  rev: number; user: User; team: Record<Role, string>; storage: 'memory' | 'file' | 'server' | 'browser'; ai: { live: boolean; model: string | null };
  /** Accounts can be chosen without a password. */
  quick: boolean;
  weights: Weights; second_person: boolean;
};

export class ApiError extends Error {
  constructor(public status: number, message: string, public field?: string, public code?: string) {
    super(message);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const file = body instanceof Blob;
  let res: Response;
  try {
    res = await (localFetch ?? fetch)(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': file ? body.type : 'application/json' },
      body: body === undefined ? undefined : file ? body : JSON.stringify(body),
    });
  } catch (e) {
    if (localFetch) {
      console.error(e);
      throw new ApiError(0, 'The app could not start in this browser. Reload the page, or try another browser');
    }
    throw new ApiError(0, 'Cannot reach the server. Check that it is running');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong', data.field, data.code);
  return data;
}

type Hub = {
  state: State;
  refresh: () => Promise<void>;
  /** Run a write, refresh the page data and show any failure. Resolves to undefined when it failed. */
  run: <T = any>(work: () => Promise<T>, done?: string) => Promise<T | undefined>;
  say: (text: string, bad?: boolean) => void;
  /** Resolves to false when the change failed. */
  switchTo: (email: string) => Promise<boolean>;
  /** The account menu, where a user can pick another account. */
  accountOpen: boolean;
  setAccountOpen: (open: boolean) => void;
};
export const HubContext = createContext<Hub>(null!);
export const useHub = () => useContext(HubContext);

let loading = 0;
/** Resolves once the page holds what was just saved, so a quick next click never works with old data. */
export async function settled() {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  await pause(30);
  for (let n = 0; loading > 0 && n < 150; n++) await pause(20);
}

/** Load a path, and load it again whenever anything changes on the server. */
export function useData<T = any>(path: string) {
  const { state } = useHub();
  const [data, setData] = useState<{ path: string; value: T }>();
  const [error, setError] = useState<ApiError>();
  useEffect(() => {
    let current = true;
    loading++;
    api<T>('GET', path).then(
      (value) => current && (setData({ path, value }), setError(undefined)),
      (e) => current && setError(e),
    ).finally(() => { loading--; });
    return () => {
      current = false;
    };
  }, [path, state.rev]);
  return { data: data?.path === path ? data.value : undefined, error };
}

/** Wraps an async handler so a button can show that it is busy and ignore double clicks. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const start = useCallback(async (work: () => Promise<unknown>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, start] as const;
}
