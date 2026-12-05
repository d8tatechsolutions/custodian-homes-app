/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isUserFacingError, publicErrorMessage } from "@/lib/public-error";

class DomainError extends Error {}

describe("publicErrorMessage", () => {
  let spy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    spy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => spy.mockRestore());

  it("passes through a plain business-rule message", () => {
    expect(publicErrorMessage(new Error("Commission accrual not found"), "Failed")).toBe(
      "Commission accrual not found",
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("passes through an allowed domain error class", () => {
    expect(publicErrorMessage(new DomainError("Bad layout"), "Failed", [DomainError])).toBe(
      "Bad layout",
    );
  });

  it("hides database, driver and system errors and logs them", () => {
    class MongoServerError extends Error {
      code = 11000;
    }
    const duplicate = new MongoServerError("E11000 duplicate key error collection: app.units");
    expect(publicErrorMessage(duplicate, "Failed to generate units")).toBe(
      "Failed to generate units",
    );

    const network = Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:27017"), {
      code: "ECONNREFUSED",
      syscall: "connect",
    });
    expect(publicErrorMessage(network, "Failed")).toBe("Failed");

    expect(publicErrorMessage(new TypeError("Cannot read properties of undefined"), "Failed")).toBe(
      "Failed",
    );
    expect(publicErrorMessage(new DomainError("not allowed here"), "Failed")).toBe("Failed");
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it("hides non-errors, empty and oversized messages", () => {
    expect(publicErrorMessage("boom", "Failed")).toBe("Failed");
    expect(publicErrorMessage(new Error("   "), "Failed")).toBe("Failed");
    expect(publicErrorMessage(new Error("x".repeat(301)), "Failed")).toBe("Failed");
  });
});

describe("internal details never reach people (2026-12-05)", () => {
  let spy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    spy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => spy.mockRestore());

  it("hides plain errors that name configuration, connections, files or code faults", () => {
    for (const message of [
      "JWT_SECRET is not set",
      "Missing MONGODB_URI environment variable.",
      "FIELD_ENCRYPTION_KEY must decode to 32 bytes",
      "connect ECONNREFUSED 10.0.0.5:27017",
      "mongodb+srv://user:pass@cluster0.example.net",
      "Cannot read properties of undefined (reading 'x')",
      "at handler (/var/task/.next/server/app/api/route.js:1:200)",
    ]) {
      expect(publicErrorMessage(new Error(message), "Failed"), message).toBe("Failed");
    }
  });

  it("keeps the app's own wording, including words like EARB", () => {
    for (const message of [
      "Enter your EARB registration number.",
      "Enter a valid mobile number with its country code",
      "This unit is no longer vacant",
    ]) {
      expect(publicErrorMessage(new Error(message), "Failed")).toBe(message);
    }
  });

  it("screens: browser faults are not shown; the app's own messages are", () => {
    expect(isUserFacingError(new TypeError("Failed to fetch"))).toBe(false);
    expect(isUserFacingError(new SyntaxError("Unexpected token '<'"))).toBe(false);
    expect(isUserFacingError(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(
      false,
    );
    expect(isUserFacingError(new Error("JWT_SECRET is not set"))).toBe(false);
    expect(isUserFacingError("boom")).toBe(false);
    expect(isUserFacingError(new Error("Invoice not found"))).toBe(true);
    class AuthError extends Error {}
    expect(isUserFacingError(new AuthError("Invalid credentials"))).toBe(true);
  });
});
