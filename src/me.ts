// Whose phone this is: a TETR.IO nickname kept on this device only, never sent anywhere but to look the player up.
const ME = "ttr_ch_me";

/** The nickname in lower case, or "". */
export function me(): string {
  try {
    return localStorage.getItem(ME) || "";
  } catch {
    return "";
  }
}
export function setMe(name: string) {
  try {
    if (name) localStorage.setItem(ME, name.toLowerCase());
    else localStorage.removeItem(ME);
  } catch {
    // private mode: asked again next time
  }
}
