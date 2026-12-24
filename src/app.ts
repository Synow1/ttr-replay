/** What the Android app (android/) hands to its pages; undefined in a browser. */
export interface App {
  version(): number;
  play(): void; // shows TETR.IO with touch buttons
  saveStart(name: string, mime: string): boolean;
  savePart(base64: string): boolean;
  saveEnd(good: boolean): boolean;
}
export const APP = (globalThis as any).TTRApp as App | undefined;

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
