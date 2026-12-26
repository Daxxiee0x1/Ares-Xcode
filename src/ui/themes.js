// name, editor, side panels, active accent, primary button, tag, string, number
const colors = [
  ["Ares Dark", "#121318", "#17181e", "#b39afa", "#7650df", "#ff819c", "#ace4a0", "#ffbe83"],
  ["Aurora", "#0b1920", "#10232c", "#59ebc4", "#087661", "#cc9cff", "#9df2c1", "#ffbc96"],
  ["City", "#191630", "#211e3b", "#f092d4", "#a02f84", "#ff929f", "#79e0e7", "#f6d590"],
  ["Forest", "#101d18", "#182920", "#9cdb87", "#366c38", "#ffd78b", "#acdf96", "#ffc398"],
  ["Dark Red", "#1c1014", "#28161a", "#ed8392", "#a3384a", "#ff9b92", "#f3c989", "#ffbea7"],
  ["Red", "#390d16", "#4b1420", "#ff9690", "#b92d39", "#ffb6a1", "#ffe6a9", "#ffacdc"],
  ["Cool Blue", "#101e2b", "#152a3a", "#6eddf8", "#106d90", "#99b9ff", "#9ce4dc", "#ffd49a"],
  ["Blue", "#071b39", "#0b2449", "#81afff", "#245fd0", "#6ee0ff", "#bcf0aa", "#ffbd80"],
  ["Midnight", "#0c0d10", "#121316", "#ccd2df", "#4d5870", "#91c5ff", "#e1ad94", "#bed39e"],
  ["Sunset", "#241921", "#32232c", "#ffa777", "#aa4e22", "#ff97ac", "#ffd58a", "#cbb5ff"],
  ["Lavender", "#211b33", "#2b2440", "#c9aaff", "#764bbd", "#f9a4df", "#b2ebd7", "#ffcca4"],
  ["Ares Light", "#ffffff", "#f7f7fb", "#6542b6", "#6542b6", "#9c2347", "#20652b", "#94400b"],
];
export const themes = colors.map(([name, bg, panel, accent, button, tag, string, number]) => ({
  name,
  bg,
  panel,
  accent,
  button,
  tag,
  string,
  number,
  light: name === "Ares Light",
}));
export function selectedTheme(prefs) {
  if (prefs.light) return themes.at(-1);
  return (
    themes.find((theme) => theme.name === (prefs.night ? "Midnight" : prefs.palette)) || themes[0]
  );
}
export function themeStyle(theme) {
  const { bg, panel, accent, button, tag, string } = theme;
  const mix = (percent, base = panel, color = theme.light ? "black" : "white") =>
    `color-mix(in srgb, ${color} ${percent}%, ${base})`;
  return {
    "--bg": bg,
    "--panel": panel,
    "--strip": mix(2),
    "--surface": mix(5),
    "--raised": mix(9),
    "--border": mix(12),
    "--edge": mix(22),
    "--purple": accent,
    "--primary": button,
    "--tint": mix(16, panel, accent),
    "--tag": tag,
    "--string": string,
  };
}
export function isLightColor(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((channel) => parseInt(channel, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
}
export function editorTheme(prefs) {
  const selected = selectedTheme(prefs);
  const bg = prefs.editorColor || selected.bg;
  const light = isLightColor(bg);
  const { accent, tag, string, number } =
    light === selected.light ? selected : light ? themes.at(-1) : themes[0];
  const fg = light ? "#262735" : "#e5e7ef",
    dim = light ? "#606780" : "#9297ab";
  const palette = {
    tag,
    "delimiter.html": dim,
    "attribute.name": accent,
    "attribute.value": string,
    metatag: dim,
    string,
    keyword: accent,
    comment: dim,
    number,
    identifier: light ? "#185c94" : "#91c9fd",
    "attribute.value.css": string,
  };
  return {
    base: light ? "vs" : "vs-dark",
    inherit: true,
    rules: Object.entries(palette).map(([token, color]) => ({ token, foreground: color.slice(1) })),
    colors: {
      "editor.background": bg,
      "editor.foreground": fg,
      "editorGhostText.foreground": light ? "#555e78" : "#abb4cc",
      "editorLineNumber.foreground": dim,
      "editorLineNumber.activeForeground": fg,
      "editor.lineHighlightBackground": accent + "12",
      "editor.lineHighlightBorder": "#00000000",
      "editorIndentGuide.background1": dim + "38",
      "editor.selectionBackground": accent + "44",
      "editorCursor.foreground": accent,
    },
  };
}

export const wallpapers = [
  ["midnight-aurora", "Midnight Aurora", "Midnight Aurora", "aurora"],
  ["tokyo-rain", "Tokyo Rain", "Tokyo Rain", "rain"],
  ["forest-sanctuary", "Forest Sanctuary", "Forest Sanctuary", "fireflies"],
  ["sunset", "Golden Hour", "Golden Hour", "waves"],
  ["cosmic-drift", "Cosmic Drift", "Cosmic Drift", "space"],
  ["winter-cabin", "Winter Cabin", "Winter Cabin", "snow"],
  ["retro-terminal", "Retro Terminal", "Retro Terminal", "crt"],
  ["void", "Minimal Void", "Minimal Void", null],
  ["aurora", "Aurora", "Aurora", "aurora"],
  ["city-day", "Kota Siang", "City Day", "clouds"],
  ["city-night", "Kota Malam", "City Night", "rain"],
  ["forest-day", "Hutan Siang", "Forest Day", "fireflies"],
  ["forest-night", "Hutan Malam", "Forest Night", "fireflies"],
].map(([id, idLabel, enLabel, effect]) => ({
  id,
  idLabel,
  enLabel,
  effect,
  url: effect ? `/wallpapers/${id}.webp` : "",
}));

export function selectedWallpaper(choice, customUrl) {
  // Before presets, an uploaded image was always active.
  if (choice === "none") return { id: "none", url: "" };
  if (customUrl && (choice == null || choice === "custom")) {
    return { id: "custom", url: customUrl };
  }
  return (
    wallpapers.find((item) => item.id === choice) ?? wallpapers.find((item) => item.id === "aurora")
  );
}

export function liveEnabled(prefs, systemReduced) {
  return !systemReduced && !prefs.reduceMotion && prefs.liveWallpaper !== false;
}

// Presets only change the visual settings, never the uploaded image or motion preference.
export const atmospheres = [
  ["Midnight Aurora", "midnight-aurora", "Cool Blue", 29, 0],
  ["Tokyo Rain", "tokyo-rain", "City", 22, 1],
  ["Forest Sanctuary", "forest-sanctuary", "Forest", 28, 0],
  ["Golden Hour", "sunset", "Sunset", 18, 2],
  ["Cosmic Drift", "cosmic-drift", "Lavender", 26, 0],
  ["Winter Cabin", "winter-cabin", "Blue", 24, 0],
  ["Retro Terminal", "retro-terminal", "Aurora", 23, 0],
  ["Minimal Void", "void", "Midnight", 16, 0],
  ["Aurora Focus", "aurora", "Ares Dark", 24, 1],
  ["Neon Harbor", "city-night", "City", 21, 1],
  ["Moonlit Pines", "forest-night", "Lavender", 25, 0],
  ["Pine Trail", "forest-day", "Forest", 15, 2],
  ["Daybreak", "city-day", "Ares Light", 14, 1],
].map(([name, wallpaper, palette, opacity, blur]) => ({
  name,
  image: wallpapers.find((item) => item.id === wallpaper).url,
  settings: {
    wallpaper,
    palette,
    opacity,
    blur,
    fit: "cover",
    light: palette === "Ares Light",
    night: false,
    theme: null,
    editorColor: null,
  },
}));
