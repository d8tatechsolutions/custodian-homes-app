/** Page background per theme; also used for the phone status bar colour. */
export const THEME_COLORS = {
  light: "#FAF7F3",
  dark: "#181411",
} as const;

export const THEME_STORAGE_KEY = "ch-theme";

/**
 * Browser-storage names before the rename on 2026-12-01 → their new names. The
 * boot script below copies each old value across once (only when the new name
 * is empty) and removes the old one, so nobody loses a setting. `*` = a prefix.
 */
export const RENAMED_STORAGE_KEYS: ReadonlyArray<readonly [string, string]> = [
  ["keja-theme", "ch-theme"],
  ["keja-nav-open-group", "ch-nav-open-group"],
  ["keja-store:*", "ch-store:*"],
];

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
export const THEME_BOOT_SCRIPT = `(function(){try{var R=${JSON.stringify(
  RENAMED_STORAGE_KEYS,
)},s=localStorage,i,j,o,n,a;for(i=0;i<R.length;i++){o=R[i][0];n=R[i][1];if(o.slice(-1)==="*"){o=o.slice(0,-1);n=n.slice(0,-1);a=[];for(j=0;j<s.length;j++){if(s.key(j).indexOf(o)===0)a.push(s.key(j));}for(j=0;j<a.length;j++){if(s.getItem(n+a[j].slice(o.length))===null)s.setItem(n+a[j].slice(o.length),s.getItem(a[j]));s.removeItem(a[j]);}}else if(s.getItem(o)!==null){if(s.getItem(n)===null)s.setItem(n,s.getItem(o));s.removeItem(o);}}}catch(e){}try{var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var t=localStorage.getItem(k);if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}var r=document.documentElement;r.classList.remove("light","dark");r.classList.add(t);r.style.colorScheme=t;var c=t==="dark"?${JSON.stringify(
  THEME_COLORS.dark,
)}:${JSON.stringify(THEME_COLORS.light)};document.addEventListener("DOMContentLoaded",function(){var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].content=c;});}catch(e){}})();`;
