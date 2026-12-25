/** Gives up when no answer has begun after 20 s; a slow one may take as long as it needs. Throws unless it is a good one. */
export async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), 20_000);
  const r = await fetch(path, { ...init, signal: stop.signal }).finally(() => clearTimeout(late));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}
