/** What the Android app (android/) hands to its pages; undefined in a browser. */
export interface App {
  version(): number;
  play(): void; // shows TETR.IO with touch buttons
  update?(): void; // from version 3: gets the newest app/ttr-mobile.apk and has Android install it
  saveStart(name: string, mime: string): boolean;
  savePart(base64: string): boolean;
  saveEnd(good: boolean): boolean;
  share?(): void; // from version 15: offers the file saved last to other apps
  touches?(from: number, to: number): string; // from version 25: where the fingers landed between two moments (ms), as in touch.ts
}
export const APP = (globalThis as any).TTRApp as App | undefined;

/** app/version.json: the newest app there is, and what it brings. */
export interface Release {
  code: number;
  name: string;
  notes: string[];
}

/** The name of the app this runs in, such as 1.13: it stands in the browser name it gives. */
export const APP_NAME = /TTRMobile\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "";

/** The newest version, or null if it could not be asked. */
export async function newestApp(): Promise<Release | null> {
  const r = await fetch("app/version.json", { cache: "no-cache" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => null)) as Release | null) : null;
}

const APK = "https://github.com/Synow1/ttr-replay/raw/main/app/ttr-mobile.apk";

const SAID: Record<string, string> = {
  allow: "설치 허용을 켜고 돌아오면 이어서 돼요",
  ask: "설치 창에서 업데이트를 눌러 주세요",
  installing: "설치 중이에요. 앱이 꺼지면 다시 열어 주세요",
  net: "인터넷이 끊겼어요. 다시 눌러 주세요",
  deny: "설치 허용이 꺼져 있어요. 눌러서 켜기",
  cancel: "업데이트",
  full: "저장 공간이 부족해요",
  bad: "설치하지 못했어요. 다시 눌러 주세요",
};

/** Never updates by itself: the button starts it. `said` hears how it goes; from version 15 on `more` says it more exactly. */
export function updateApp(app: App, said: (text: string) => void) {
  if (!app.update) {
    location.href = APK; // before version 3 the browser has to fetch it
    return;
  }
  (globalThis as any).onTTRUpdate = (state: string, more?: string) => said(SAID[more ?? state] ?? SAID[state] ?? `받는 중 ${state}%`);
  app.update();
}

/** Saves to the phone's Downloads folder: a web view cannot download a file made in the page. */
export async function saveInApp(app: App, name: string, data: Blob): Promise<boolean> {
  if (!app.saveStart(name, data.type.split(";")[0])) return false;
  const PART = 3 * 256 * 1024; // whole groups of three bytes, so the pieces of base64 join up
  for (let i = 0; i < data.size; i += PART) {
    const url = await new Promise<string>((ok, bad) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => bad(r.error);
      r.readAsDataURL(data.slice(i, i + PART));
    }).catch(() => "");
    if (!url || !app.savePart(url.slice(url.indexOf(",") + 1))) return app.saveEnd(false);
  }
  return app.saveEnd(true);
}
