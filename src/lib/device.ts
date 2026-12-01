/**
 * Phone/tablet detection for the installable app. Desktops and laptops
 * (Windows, macOS, Linux, ChromeOS and anything else) are never offered the
 * app. Pure functions so they can be tested with sample user agents.
 */
export type MobileOs = "ios" | "android" | "other-mobile";
export type MobileBrowser =
  | "safari"
  | "chrome"
  | "firefox"
  | "edge"
  | "samsung"
  | "opera"
  | "brave"
  | "other";

export interface DeviceInfo {
  /** True only for phones and tablets. */
  mobile: boolean;
  os: MobileOs | "desktop";
  browser: MobileBrowser;
  /** Facebook, Instagram, TikTok… built-in browsers cannot install apps. */
  inApp: boolean;
  /**
   * iOS/iPadOS major version, read from Safari's "Version/NN" (iOS 26 and later
   * freeze the OS number in the user agent but keep this one current). 0 when unknown.
   */
  iosVersion: number;
}

export interface DeviceSignals {
  userAgent: string;
  /** navigator.platform (iPadOS reports "MacIntel"). */
  platform?: string;
  maxTouchPoints?: number;
  /** navigator.userAgentData?.mobile, where the browser provides it. */
  uaDataMobile?: boolean;
  /** navigator.userAgentData?.brands (Chromium browsers): names the real browser. */
  uaDataBrands?: string[];
  /** Brave hides behind Chrome's user agent but adds navigator.brave. */
  isBrave?: boolean;
}

const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|TikTok|musical_ly|Snapchat|LinkedInApp|GSA\/|; wv\)/i;

function browserOf(
  ua: string,
  os: MobileOs | "desktop",
  brands: string[] = [],
  isBrave = false,
): MobileBrowser {
  // Brave and the Chromium brands are more reliable than the user agent, which
  // most of these browsers copy from Chrome.
  if (isBrave || brands.some((b) => /^Brave$/i.test(b))) return "brave";
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  if (brands.some((b) => /Microsoft Edge/i.test(b))) return "edge";
  if (brands.some((b) => /^Opera/i.test(b))) return "opera";
  if (/EdgiOS|EdgA|Edg\//i.test(ua)) return "edge";
  if (/OPiOS|OPR\/|Opera/i.test(ua)) return "opera";
  if (/FxiOS|Firefox/i.test(ua)) return "firefox";
  if (/CriOS|Chrome/i.test(ua) || brands.some((b) => /Google Chrome/i.test(b))) return "chrome";
  if (os === "ios" && /Safari/i.test(ua)) return "safari";
  return "other";
}

export function detectDevice(signals: DeviceSignals): DeviceInfo {
  const ua = signals.userAgent || "";
  const touch = (signals.maxTouchPoints ?? 0) > 1;
  let os: DeviceInfo["os"] = "desktop";

  if (/iPhone|iPad|iPod/i.test(ua)) os = "ios";
  // iPadOS asks for desktop sites and reports itself as a Mac; a touch screen
  // gives it away (Macs have none).
  else if (/Macintosh/i.test(ua) && (signals.platform === "MacIntel" || !signals.platform) && touch)
    os = "ios";
  // Android phones and tablets (checked before Linux: Android UAs say Linux too).
  else if (/Android/i.test(ua)) os = "android";
  else if (signals.uaDataMobile === true || /Mobi|Tablet|KAIOS|HarmonyOS/i.test(ua)) {
    // Other phone systems; desktop systems stay excluded even with touch screens.
    if (!/Windows NT|CrOS|X11|Macintosh/i.test(ua)) os = "other-mobile";
  }

  const version = os === "ios" ? Number(ua.match(/Version\/(\d+)/)?.[1] ?? 0) : 0;
  const osVersion = os === "ios" ? Number(ua.match(/(?:iPhone|CPU) OS (\d+)_/)?.[1] ?? 0) : 0;
  return {
    mobile: os !== "desktop",
    os,
    browser: browserOf(ua, os, signals.uaDataBrands, signals.isBrave),
    inApp: IN_APP.test(ua),
    iosVersion: Math.max(version, osVersion),
  };
}

export function currentDevice(): DeviceInfo {
  if (typeof navigator === "undefined") {
    return { mobile: false, os: "desktop", browser: "other", inApp: false, iosVersion: 0 };
  }
  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean; brands?: Array<{ brand: string }> };
    brave?: { isBrave?: unknown };
  };
  return detectDevice({
    userAgent: nav.userAgent,
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
    uaDataMobile: nav.userAgentData?.mobile,
    uaDataBrands: nav.userAgentData?.brands?.map((b) => b.brand),
    isBrave: typeof nav.brave?.isBrave === "function",
  });
}

/** True when running as the installed app (home-screen icon). */
export function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    window.matchMedia?.("(display-mode: fullscreen)").matches === true
  );
}
