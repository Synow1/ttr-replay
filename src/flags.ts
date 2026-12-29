// Windows draws no flags: it shows the two letters they are written with. There they come from a font of pictures
// (Twemoji, CC BY 4.0), which joins the font of the page for these characters alone. Elsewhere nothing is loaded.

/** Flags have colours of their own, letters take the one they are drawn with. */
function drawn(): boolean {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!c) return true;
  c.font = "24px sans-serif";
  c.textBaseline = "top";
  const look = (color: string) => {
    c.clearRect(0, 0, 60, 40);
    c.fillStyle = color;
    c.fillText("🇰🇷", 2, 2);
    return c.getImageData(0, 0, 60, 40).data;
  };
  const dark = look("#000");
  const light = look("#fff");
  return dark.some(Boolean) && dark.every((v, i) => v === light[i]);
}

if (!drawn()) {
  const face = new FontFace("Pretendard Variable", "url(font/flags.woff2) format('woff2')", {
    weight: "45 920",
    display: "swap",
    unicodeRange: "U+1F1E6-1F1FF, U+1F3F4, U+E0062-E0063, U+E0065, U+E0067, U+E006C, U+E006E, U+E0073-E0074, U+E0077, U+E007F"
  });
  document.fonts.add(face);
}
