import { describe, expect, it } from "vitest";
import { isLanguage, translate } from "@/lib/i18n";
import { SW } from "@/lib/i18n/sw";

describe("translate", () => {
  it("English returns the text as written, with placeholders filled", () => {
    expect(translate("en", "Find a home")).toBe("Find a home");
    expect(translate("en", "{count} occupied", { count: 3 })).toBe("3 occupied");
  });

  it("Kiswahili uses the dictionary and falls back to English when missing", () => {
    expect(translate("sw", "Find a home")).toBe("Tafuta nyumba");
    expect(translate("sw", "{vacant} of {total} units vacant", { vacant: 4, total: 12 })).toBe(
      "4 kati ya 12 viko wazi",
    );
    expect(translate("sw", "A sentence nobody translated")).toBe("A sentence nobody translated");
  });

  it("only knows English and Kiswahili", () => {
    expect(isLanguage("en")).toBe(true);
    expect(isLanguage("sw")).toBe(true);
    expect(isLanguage("fr")).toBe(false);
  });

  it("every translation keeps the same {placeholders} as its English key", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [en, sw] of Object.entries(SW)) {
      expect(names(sw), en).toEqual(names(en));
    }
  });
});

describe("numbered floor names", () => {
  it("translate whatever built them", () => {
    expect(translate("sw", "Floor 3")).toBe("Ghorofa ya 3");
    expect(translate("sw", "Basement 2")).toBe("Ghorofa ya chini ya ardhi 2");
    expect(translate("en", "Floor 3")).toBe("Floor 3");
    // Owner-written labels that merely look similar stay as written.
    expect(translate("sw", "Floor 3B wing")).toBe("Floor 3B wing");
  });
});

describe("time-ago text", () => {
  it("translates through the dictionary keys", () => {
    expect(translate("sw", "3 hours ago")).toBe("saa 3 zilizopita");
    expect(translate("sw", "1 day ago")).toBe("siku 1 iliyopita");
    expect(translate("sw", "Just now")).toBe("Sasa hivi");
  });
});
