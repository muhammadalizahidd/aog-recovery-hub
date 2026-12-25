import { localFetch } from '#backend';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type Role = 'coordinator' | 'reviewer' | 'manager' | 'viewer';
export type User = { name: string; role: Role; email: string };
export type State = { now: string; rev: number; next_at: string | null; user: User; team: Record<Role, string>; demo: boolean; storage: 'memory' | 'server' | 'browser'; ai: { live: boolean; model: string | null } };

export class ApiError extends Error {
  constructor(public status: number, message: string, public field?: string) {
    super(message);
  }
}

/** When this window last changed something on the server. */
let wrote = 0;
export const lastWrite = () => wrote;

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  if (method !== 'GET') wrote = Date.now();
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
      throw new ApiError(0, 'The demo could not start in this browser. Reload the page, or try another browser');
    }
    throw new ApiError(0, 'Cannot reach the server. Check that it is running');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong', data.field);
  return data;
}

type Hub = {
  state: State;
  refresh: () => Promise<void>;
  /** Run a write, refresh the page data and show any failure. Resolves to undefined when it failed. */
  run: <T = any>(work: () => Promise<T>, done?: string) => Promise<T | undefined>;
  say: (text: string, bad?: boolean) => void;
  /** Resolves to false when the change failed. */
  switchTo: (role: Role) => Promise<boolean>;
  /** Tell the user that the demo changed role, and for which step. Null clears the message. */
  handover: (role: Role | null, step?: string) => void;
  /** The account menu, where a user can pick any role. */
  accountOpen: boolean;
  setAccountOpen: (open: boolean) => void;
};
export const HubContext = createContext<Hub>(null!);
export const useHub = () => useContext(HubContext);

/** Load a path, and load it again whenever anything changes on the server. */
export function useData<T = any>(path: string) {
  const { state } = useHub();
  const [data, setData] = useState<{ path: string; value: T }>();
  const [error, setError] = useState<ApiError>();
  useEffect(() => {
    let current = true;
    api<T>('GET', path).then(
      (value) => current && (setData({ path, value }), setError(undefined)),
      (e) => current && setError(e),
    );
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
