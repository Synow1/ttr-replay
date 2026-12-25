import { gunzipSync, strFromU8 } from "fflate";
import { archivedReplayText } from "./archive";
import { DEMO_REPLAY_GZ_B64 } from "./demo_replay";
import { loadLocal, saveLocal } from "./localstore";
import { DEFAULT_RENDER_SETTINGS, type RenderSettings } from "./renderer";

export interface FeaturedReplay {
  id: string;
  title: string;
  meta: string;
}

export const DEMO = "__offline_demo__"; // part of the page itself

export const FEATURED_REPLAYS: FeaturedReplay[] = [
  {
    id: "27fe56e1a65f",
    title: "5han vs 3jolly",
    meta: "7 - 5 · 12R · 2026-12-20"
  },
  {
    id: "e58d0bbb5d6f",
    title: "turtle vs naraa0327",
    meta: "7 - 4 · 11R · 2026-12-21"
  },
  {
    id: "8b1e19880727",
    title: "caboozled_pie vs vincehd",
    meta: "7 - 5 · 12R · 2026-12-05"
  },
  {
    id: "856c08e648b0",
    title: "5han · 40L 15.93s",
    meta: "6.34 PPS · 101P"
  },
  {
    id: DEMO,
    title: "caboozled_pie vs vincehd (샘플 2R)",
    meta: "내장 오프라인 · 즉시 재생"
  }
];

export interface RecentReplayItem {
  id: string;
  title: string;
  score: string;
  date: string;
  ts: number;
  keep?: boolean; // the person wants this one kept on the device
}

const RECENT_KEY = "ttr_viewer_recent_v1";
const SETTINGS_KEY = "ttr_viewer_settings_v1";

export function extractReplayId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  // Match tetr.io/#R:xxx or R:xxx or ?r=xxx
  const urlMatch = s.match(/(?:#[rR]:|[?&]r=|[rR]:)([a-zA-Z0-9_-]{8,64})/);
  if (urlMatch) return urlMatch[1];
  // Match raw hex/alphanumeric replay id (usually 12 or 24 hex chars)
  const rawMatch = s.match(/^([a-fA-F0-9]{10,40})$/);
  if (rawMatch) return rawMatch[1];
  return null;
}

/** Whether TETR.IO knows a replay by this id; files can come without one. */
export const realId = (id: string) => /^[\w-]{8,64}$/.test(id) && !id.startsWith("__") && !id.endsWith("-demo");

/**
 * Set by `build.mjs --bundle`: replay id -> number of the p/<n>.json file beside the page that holds it.
 * null in the normal build, which downloads any replay. Bundled pages cannot reach other hosts.
 */
const packs = (window as any).__TTR_BUNDLE__ as Record<string, number> | undefined;
export const BUNDLED: ReadonlyMap<string, number> | null = packs ? new Map(Object.entries(packs)) : null;

export const canPlay = (id: string) => !BUNDLED || BUNDLED.has(id) || id === DEMO;

function gunzipJson(b64: string): any {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(strFromU8(gunzipSync(bytes)));
}

/** `gone`: asking again is no use. */
export class LoadError extends Error {
  constructor(message: string, readonly gone = false) {
    super(message);
  }
}

export interface FetchedReplay {
  raw: any;
  text: string; // to keep on the device; "" for what is part of the page
  copy: boolean; // from the device or this site's archive, so TETR.IO itself may no longer have it
}

export async function fetchReplayById(replayId: string, stop: AbortSignal): Promise<FetchedReplay> {
  if (replayId === DEMO) return { raw: await loadOfflineDemoReplay(), text: "", copy: true };
  if (BUNDLED) {
    const r = await fetch(`p/${BUNDLED.get(replayId)}.json`).catch(() => null);
    if (!r?.ok) throw new LoadError("경기 파일을 못 받아 왔어요. 다시 눌러 주세요.");
    return { raw: gunzipJson((await r.json())[replayId]), text: "", copy: true };
  }
  const near = (await savedReplay(replayId)) ?? (await archivedReplayText(replayId));
  const text = near ?? (await download(replayId, stop));
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new LoadError(NO_ANSWER);
  }
  if (raw?.success === false) throw new LoadError(GONE, true);
  return { raw, text, copy: near != null };
}

const GONE = "이 리플레이는 이제 없어요. 테트리오에서 지워졌거나 주소가 틀렸어요.";
const NO_ANSWER = "리플레이 서버가 답이 없어요. 잠깐 뒤에 다시 눌러 주세요.";
const SILENCE = 15000; // ms without a single byte; a slow download that still moves may go on

async function download(id: string, stop: AbortSignal): Promise<string> {
  const quit = new AbortController();
  stop.addEventListener("abort", () => quit.abort());
  let timer = 0;
  const wait = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => quit.abort(), SILENCE);
  };
  try {
    wait();
    const r = await fetch(`https://inoue.szy.lol/api/replay/${encodeURIComponent(id)}`, { signal: quit.signal });
    if (r.status === 404) throw new LoadError(GONE, true);
    if (r.status === 429) throw new LoadError("요청이 몰렸어요. 잠깐 뒤에 다시 눌러 주세요.");
    if (!r.ok) throw new LoadError(NO_ANSWER);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const body = r.body!.getReader();
    for (;;) {
      wait();
      const { done, value } = await body.read();
      if (done) return await new Blob(parts).text();
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof LoadError) throw err;
    throw new LoadError(quit.signal.aborted ? NO_ANSWER : "리플레이를 못 받아 왔어요. 인터넷 연결을 확인하고 다시 눌러 주세요.");
  } finally {
    clearTimeout(timer);
  }
}

export async function loadOfflineDemoReplay(): Promise<any> {
  return gunzipJson(DEMO_REPLAY_GZ_B64);
}

// ---------------------------------------------------------------- replays on this device

// The last matches opened stay here as files, because TETR.IO deletes them after a week or more.
export const RECENT_MAX = 50;
const fileKey = (id: string) => `replay:${id}`;
const squeeze = (data: Blob, how: CompressionStream | DecompressionStream) => new Response(data.stream().pipeThrough(how));
let saving: Promise<unknown> = Promise.resolve();

async function savedReplay(id: string): Promise<string | null> {
  try {
    const gz = await loadLocal<ArrayBuffer>(fileKey(id));
    return gz ? await squeeze(new Blob([gz]), new DecompressionStream("gzip")).text() : null;
  } catch {
    return null; // private mode, or a browser without it: from the server then
  }
}

export function loadRecentReplays(): RecentReplayItem[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function storeRecent(list: RecentReplayItem[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // ignore quota / privacy mode errors
  }
}

/** Puts a match on top of the list, and its file on the device while playback already goes on. */
export function saveRecentReplay(item: RecentReplayItem, text: string) {
  const old = loadRecentReplays();
  const list = [{ ...item, keep: old.find((x) => x.id === item.id)?.keep }, ...old.filter((x) => x.id !== item.id)];
  let room = RECENT_MAX;
  const stay = list.filter((x) => x.keep || room-- > 0);
  storeRecent(stay);
  saving = (async () => {
    for (const x of list) if (!stay.includes(x)) await saveLocal(fileKey(x.id), null);
    if (text && !(await loadLocal(fileKey(item.id)))) await saveLocal(fileKey(item.id), await squeeze(new Blob([text]), new CompressionStream("gzip")).arrayBuffer());
  })().catch(() => {});
}

/** Kept matches never make room for newer ones. False when the file could not be stored. */
export async function keepReplay(id: string, keep: boolean): Promise<boolean> {
  await saving;
  if (keep && !(await loadLocal(fileKey(id)).catch(() => null))) return false;
  storeRecent(loadRecentReplays().map((x) => (x.id === id ? { ...x, keep } : x)));
  return true;
}

export function loadRenderSettings(): RenderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_RENDER_SETTINGS };
    return { ...DEFAULT_RENDER_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_RENDER_SETTINGS };
  }
}

export function saveRenderSettings(s: RenderSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

const BACKGROUND_KEY = "ttr_viewer_background_v1";

export function loadBackground(): string | null {
  try {
    return localStorage.getItem(BACKGROUND_KEY);
  } catch {
    return null;
  }
}

/** Returns false when the browser refused to store it (quota or blocked storage). */
export function saveBackground(dataUrl: string | null): boolean {
  try {
    if (dataUrl) localStorage.setItem(BACKGROUND_KEY, dataUrl);
    else localStorage.removeItem(BACKGROUND_KEY);
    return true;
  } catch {
    return false;
  }
}
