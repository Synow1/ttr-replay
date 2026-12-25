import { APP, saveInApp } from "./app";
import { BUNDLED } from "./presets";

/** Saves a file made in the page. Resolves to a message for the user, or "" when nothing needs saying. */
export async function saveFile(name: string, data: Blob): Promise<string> {
  if (BUNDLED) {
    // Hosted pages may not start downloads themselves; the host asks the viewer instead
    const api = await Promise.resolve((window as any).claude?.use?.("downloads")).catch(() => null);
    if (!api) return "여기선 저장이 안 돼요";
    try {
      await api.save({ filename: name, data });
      return "저장했어요";
    } catch (err: any) {
      return err?.code === "declined" ? "" : "저장하지 못했어요";
    }
  }
  if (APP) return (await saveInApp(APP, name, data)) ? "다운로드 폴더에 저장했어요" : "저장하지 못했어요";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  return "";
}

/** True if this device can hand the file to another app. */
export function canShare(file: File): boolean {
  if (APP) return !!APP.share; // a web view has no sharing of its own
  return !BUNDLED && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

let inPhone: File | null = null; // what the app offered last

/** Hands the file to another app. From the app that needs it saved first; a second time it is not saved again. */
export async function shareFile(file: File): Promise<boolean> {
  if (!APP) return navigator.share({ files: [file] }).then(() => true, () => true); // thought better of: nothing to say
  if (inPhone !== file && !(await saveInApp(APP, file.name, file))) return false;
  inPhone = file;
  APP.share!();
  return true;
}
