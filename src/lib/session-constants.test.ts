import { describe, expect, it } from "vitest";
import { sessionTokenFromHeader } from "@/lib/session-constants";

describe("sessionTokenFromHeader", () => {
  it("reads the new cookie", () => {
    expect(sessionTokenFromHeader("a=1; ch-session=abc.def; b=2")).toEqual({
      token: "abc.def",
      legacy: false,
    });
  });

  it("falls back to the cookie's old name and says so", () => {
    expect(sessionTokenFromHeader("keja-token=old.jwt")).toEqual({
      token: "old.jwt",
      legacy: true,
    });
  });

  it("prefers the new cookie when both are present", () => {
    expect(sessionTokenFromHeader("keja-token=old; ch-session=new")).toEqual({
      token: "new",
      legacy: false,
    });
  });

  it("ignores empty values, look-alike names and a missing header", () => {
    expect(sessionTokenFromHeader("ch-session=; keja-token=")).toEqual({
      token: null,
      legacy: false,
    });
    expect(sessionTokenFromHeader("xch-session=abc")).toEqual({ token: null, legacy: false });
    expect(sessionTokenFromHeader(null)).toEqual({ token: null, legacy: false });
  });
});
