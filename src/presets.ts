import { gunzipSync, strFromU8 } from "fflate";
import { archivedReplayText } from "./archive";
import { DEMO_REPLAY_GZ_B64 } from "./demo_replay";
import { DEFAULT_RENDER_SETTINGS, type RenderSettings } from "./renderer";

export interface FeaturedReplay {
  id: string;
  title: string;
  meta: string;
  tag: string;
  offline?: boolean;
}

export const FEATURED_REPLAYS: FeaturedReplay[] = [
  {
    id: "27fe56e1a65f",
    title: "5han vs 3jolly",
    meta: "7 - 5 · 12R · 2026-12-20",
    tag: "TL #1"
  },
  {
    id: "e58d0bbb5d6f",
    title: "turtle vs naraa0327",
    meta: "7 - 4 · 11R · 2026-12-21",
    tag: "KR #1"
  },
  {
    id: "8b1e19880727",
    title: "caboozled_pie vs vincehd",
    meta: "7 - 5 · 12R · 2026-12-05",
    tag: "TL"
  },
  {
    id: "856c08e648b0",
    title: "5han · 40L 15.93s",
    meta: "6.34 PPS · 101P",
    tag: "40L"
  },
  {
    id: "__offline_demo__",
    title: "caboozled_pie vs vincehd (샘플 2R)",
    meta: "내장 오프라인 · 즉시 재생",
    tag: "DEMO",
    offline: true
  }
];

export interface RecentReplayItem {
  id: string;
  title: string;
  score: string;
  date: string;
  ts: number;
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

/**
 * Set by `build.mjs --bundle`: replay id -> number of the p/<n>.json file beside the page that holds it.
 * null in the normal build, which downloads any replay. Bundled pages cannot reach other hosts.
 */
const packs = (window as any).__TTR_BUNDLE__ as Record<string, number> | undefined;
export const BUNDLED: ReadonlyMap<string, number> | null = packs ? new Map(Object.entries(packs)) : null;

export const canPlay = (id: string) => !BUNDLED || BUNDLED.has(id);

function gunzipJson(b64: string): any {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(strFromU8(gunzipSync(bytes)));
}

export async function fetchReplayById(replayId: string): Promise<any> {
  if (replayId === "__offline_demo__") {
    return loadOfflineDemoReplay();
  }
  if (BUNDLED) {
    const r = await fetch(`p/${BUNDLED.get(replayId)}.json`).catch(() => null);
    if (!r?.ok) throw new Error("경기 파일을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
    return gunzipJson((await r.json())[replayId]);
  }
  const kept = await archivedReplayText(replayId);
  if (kept) return JSON.parse(kept);
  const url = `https://inoue.szy.lol/api/replay/${encodeURIComponent(replayId)}`;
  let resp: Response;
  try {
    resp = await fetch(url, { mode: "cors" });
  } catch {
    throw new Error(
      "외부 리플레이 서버 접속이 차단되었거나 오프라인 상태입니다. (채팅 내 미리보기 샌드박스에서는 외부 다운로드가 제한될 수 있어 일반 모바일 브라우저(Chrome/Safari)나 웹 URL로 열어주세요.)"
    );
  }
  if (resp.status === 404) {
    throw new Error(`리플레이(${replayId})를 찾을 수 없습니다. TETR.IO 서버에서 만료되었거나 ID가 잘못되었습니다.`);
  }
  if (resp.status === 429) {
    throw new Error("요청이 너무 많습니다(429). 잠시 후 다시 시도해주세요.");
  }
  if (!resp.ok) {
    throw new Error(`리플레이 서버 오류 (HTTP ${resp.status})`);
  }
  const text = await resp.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("다운로드된 리플레이 파일이 올바른 JSON 형식이 아닙니다.");
  }
}

export async function loadOfflineDemoReplay(): Promise<any> {
  return gunzipJson(DEMO_REPLAY_GZ_B64);
}

export function loadRecentReplays(): RecentReplayItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveRecentReplay(item: RecentReplayItem) {
  if (!item.id || item.id.startsWith("__") || item.id === "local" || item.id.endsWith("-demo")) return;
  try {
    const list = loadRecentReplays().filter((x) => x.id !== item.id);
    list.unshift(item);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore quota / privacy mode errors
  }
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
