import { describe, expect, it } from "vitest";
import { detectDevice } from "@/lib/device";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0",
  instagram:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 356.0.0.0",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

describe("detectDevice", () => {
  it("treats iPhones and iPads (including desktop-mode iPads) as iOS mobile", () => {
    expect(detectDevice({ userAgent: UA.iphoneSafari })).toMatchObject({
      mobile: true,
      os: "ios",
      browser: "safari",
    });
    expect(detectDevice({ userAgent: UA.iphoneChrome })).toMatchObject({
      os: "ios",
      browser: "chrome",
    });
    expect(
      detectDevice({ userAgent: UA.ipadDesktopMode, platform: "MacIntel", maxTouchPoints: 5 }),
    ).toMatchObject({ mobile: true, os: "ios" });
  });

  it("treats Android phones and tablets as mobile and names the browser", () => {
    expect(detectDevice({ userAgent: UA.androidChrome })).toMatchObject({
      mobile: true,
      os: "android",
      browser: "chrome",
    });
    expect(detectDevice({ userAgent: UA.androidTablet }).mobile).toBe(true);
    expect(detectDevice({ userAgent: UA.androidSamsung }).browser).toBe("samsung");
    expect(detectDevice({ userAgent: UA.androidFirefox })).toMatchObject({
      os: "android",
      browser: "firefox",
    });
  });

  it("names browsers that copy Chrome's user agent from their real signals", () => {
    // Brave sends Chrome's exact user agent; navigator.brave gives it away.
    expect(detectDevice({ userAgent: UA.androidChrome, isBrave: true }).browser).toBe("brave");
    expect(
      detectDevice({ userAgent: UA.androidChrome, uaDataBrands: ["Brave", "Chromium"] }).browser,
    ).toBe("brave");
    expect(
      detectDevice({
        userAgent: UA.androidChrome,
        uaDataBrands: ["Microsoft Edge", "Chromium", "Not_A Brand"],
      }).browser,
    ).toBe("edge");
    // Plain Chrome stays Chrome, with or without brands.
    expect(
      detectDevice({ userAgent: UA.androidChrome, uaDataBrands: ["Google Chrome", "Chromium"] })
        .browser,
    ).toBe("chrome");
    expect(detectDevice({ userAgent: UA.androidChrome, isBrave: false }).browser).toBe("chrome");
    // Chrome on iPhone is never mistaken for Firefox, Edge or Safari.
    expect(detectDevice({ userAgent: UA.iphoneChrome }).browser).toBe("chrome");
    expect(
      detectDevice({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15",
      }).browser,
    ).toBe("firefox");
    expect(
      detectDevice({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.0 Mobile/15E148 Safari/605.1.15",
      }).browser,
    ).toBe("edge");
  });

  it("reads the iOS version, including iOS 26 which freezes the OS number", () => {
    expect(detectDevice({ userAgent: UA.iphoneSafari }).iosVersion).toBe(18);
    expect(
      detectDevice({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
      }).iosVersion,
    ).toBe(26);
    expect(detectDevice({ userAgent: UA.androidChrome }).iosVersion).toBe(0);
  });

  it("flags in-app browsers", () => {
    expect(detectDevice({ userAgent: UA.instagram }).inApp).toBe(true);
    expect(detectDevice({ userAgent: UA.androidChrome }).inApp).toBe(false);
  });

  it("never treats a desktop or laptop as mobile, even with a touch screen", () => {
    for (const ua of [UA.windowsChrome, UA.linuxFirefox, UA.chromebook]) {
      expect(detectDevice({ userAgent: ua, maxTouchPoints: 10 }).mobile).toBe(false);
    }
    expect(
      detectDevice({ userAgent: UA.macSafari, platform: "MacIntel", maxTouchPoints: 0 }).mobile,
    ).toBe(false);
  });
});
