/** Page background per theme; also used for the phone status bar colour. */
export const THEME_COLORS = {
  light: "#FAF7F3",
  dark: "#181411",
} as const;

export const THEME_STORAGE_KEY = "keja-theme";

/** Points every theme-color tag at the active theme, so the status bar matches the app. */
export function applyThemeColor(theme: "light" | "dark"): void {
  if (typeof document === "undefined") return;
  const color = THEME_COLORS[theme];
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (tags.length === 0) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }
  for (const tag of tags) tag.content = color;
}

/**
 * Runs in <head> before the first paint: sets the saved (or system) theme
 * class so dark mode never flashes white, and colours the status bar.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var t=localStorage.getItem(k);if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}var r=document.documentElement;r.classList.remove("light","dark");r.classList.add(t);r.style.colorScheme=t;var c=t==="dark"?${JSON.stringify(
  THEME_COLORS.dark,
)}:${JSON.stringify(THEME_COLORS.light)};document.addEventListener("DOMContentLoaded",function(){var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].content=c;});}catch(e){}})();`;
