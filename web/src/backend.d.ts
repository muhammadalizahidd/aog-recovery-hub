/** The server inside the page. Null in the normal build. Chosen in vite.config.ts. */
declare module '#backend' {
  export const localFetch: ((url: string, init?: RequestInit) => Promise<Response>) | null;
}
