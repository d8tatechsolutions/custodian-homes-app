import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEVICE_SAVES_LIMIT,
  isDeviceSaved,
  readDeviceSaves,
  removeDeviceSaves,
  setDeviceSaved,
  subscribeDeviceSaves,
} from "@/lib/device-saves";

const id = (n: number) => n.toString(16).padStart(24, "0");
const KEY = "ch-device-saves:v1";

describe("device saves", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("saves and un-saves homes and units separately", () => {
    setDeviceSaved("properties", id(1), true);
    setDeviceSaved("units", id(2), true);
    expect(isDeviceSaved("properties", id(1))).toBe(true);
    expect(isDeviceSaved("units", id(1))).toBe(false);
    setDeviceSaved("properties", id(1), false);
    expect(readDeviceSaves()).toEqual({ properties: [], units: [id(2)] });
  });

  it("never stores a duplicate", () => {
    setDeviceSaved("properties", id(1), true);
    setDeviceSaved("properties", id(1), true);
    expect(readDeviceSaves().properties).toEqual([id(1)]);
  });

  it("ignores anything that is not an id", () => {
    expect(setDeviceSaved("properties", "<script>", true)).toBe(false);
    localStorage.setItem(
      KEY,
      JSON.stringify({ properties: [id(1), { $ne: 1 }, "x"], units: "no" }),
    );
    expect(readDeviceSaves()).toEqual({ properties: [id(1)], units: [] });
  });

  it("survives a corrupted entry", () => {
    localStorage.setItem(KEY, "{not json");
    expect(readDeviceSaves()).toEqual({ properties: [], units: [] });
  });

  it(`keeps the newest ${DEVICE_SAVES_LIMIT}`, () => {
    for (let n = 1; n <= DEVICE_SAVES_LIMIT + 5; n++) setDeviceSaved("properties", id(n), true);
    const saved = readDeviceSaves().properties;
    expect(saved).toHaveLength(DEVICE_SAVES_LIMIT);
    expect(saved[0]).toBe(id(6));
    expect(saved.at(-1)).toBe(id(DEVICE_SAVES_LIMIT + 5));
  });

  it("removes only the given ids and clears storage when empty", () => {
    setDeviceSaved("properties", id(1), true);
    setDeviceSaved("properties", id(2), true);
    removeDeviceSaves({ properties: [id(1)] });
    expect(readDeviceSaves().properties).toEqual([id(2)]);
    removeDeviceSaves({ properties: [id(2)] });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("tells subscribers about changes", () => {
    const cb = vi.fn();
    const stop = subscribeDeviceSaves(cb);
    setDeviceSaved("units", id(3), true);
    expect(cb).toHaveBeenCalledTimes(1);
    stop();
    setDeviceSaved("units", id(3), false);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
