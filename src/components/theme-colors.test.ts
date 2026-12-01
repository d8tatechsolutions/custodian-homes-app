import { beforeEach, describe, expect, it } from "vitest";
import { THEME_BOOT_SCRIPT } from "@/components/theme-colors";

const runBoot = () => new Function(THEME_BOOT_SCRIPT)();

describe("theme boot script: storage names before the rename", () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia = (() => ({ matches: false })) as never;
  });

  it("moves old settings to their new names, once, and applies the theme", () => {
    localStorage.setItem("keja-theme", "dark");
    localStorage.setItem("keja-nav-open-group", "people");
    localStorage.setItem("keja-store:drafts", "[1]");
    runBoot();
    expect(localStorage.getItem("ch-theme")).toBe("dark");
    expect(localStorage.getItem("ch-nav-open-group")).toBe("people");
    expect(localStorage.getItem("ch-store:drafts")).toBe("[1]");
    expect(localStorage.getItem("keja-theme")).toBeNull();
    expect(localStorage.getItem("keja-store:drafts")).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("never overwrites a value already saved under the new name", () => {
    localStorage.setItem("ch-theme", "light");
    localStorage.setItem("keja-theme", "dark");
    runBoot();
    expect(localStorage.getItem("ch-theme")).toBe("light");
    expect(localStorage.getItem("keja-theme")).toBeNull();
  });
});
