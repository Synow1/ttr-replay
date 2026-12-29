import { APP } from "./app";

/** A computer, where TETR.IO Desktop may be. An iPad calls itself a Mac, but can be touched. */
export const DESKTOP = !APP && /Windows NT|Macintosh|X11/.test(navigator.userAgent) && !(/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const webUrl = (id: string) => `https://tetr.io/#R:${encodeURIComponent(id)}`;
/** Three slashes: with two, as TETRA CHANNEL writes it, Chrome takes "R:…" for a host with a bad port and does nothing. Desktop drops the third. */
export const desktopUrl = (id: string) => `tetrio:///R:${encodeURIComponent(id)}`;
/** Where TETR.IO plays a replay from here: in Desktop on a computer, else on its site. */
export const officialUrl = (id: string) => (DESKTOP ? desktopUrl(id) : webUrl(id));
/** The attributes of a link there. Desktop opens beside the page, which an empty tab would only cover. */
export const officialLink = (id: string) => (DESKTOP ? `href="${desktopUrl(id)}"` : `href="${webUrl(id)}" target="_blank" rel="noopener noreferrer"`);

// Without Desktop such a link does nothing at all: Ctrl and the middle button lead to the site, as they open a tab elsewhere
if (DESKTOP)
  for (const type of ["click", "auxclick"] as const)
    document.addEventListener(type, (e) => {
      const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="tetrio:"]');
      if (!a || !(e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;
      e.preventDefault();
      window.open(a.href.replace(/^tetrio:\/+/, "https://tetr.io/#"), "_blank", "noopener");
    }, true);
