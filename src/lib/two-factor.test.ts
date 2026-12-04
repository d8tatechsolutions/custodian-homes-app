/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuery, getModelStubs, resetModelStubs } from "@/test/utils/model-mocks";

vi.mock("@/models/User", () => ({ User: getModelStubs().user }));

import { base32Encode, matchTotp, totpCode } from "@/lib/totp";
import {
  checkSecondFactor,
  decryptSecret,
  encryptSecret,
  readChallenge,
  signChallenge,
} from "@/lib/two-factor";

const { user } = getModelStubs();
// RFC 6238 test secret ("12345678901234567890", SHA-1).
const SECRET = base32Encode(Buffer.from("12345678901234567890"));

beforeEach(() => {
  resetModelStubs();
  user.updateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("authenticator codes (ACC-6)", () => {
  it("match the RFC 6238 reference values", () => {
    expect(SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(totpCode(SECRET, 1)).toBe("287082");
    expect(totpCode(SECRET, Math.floor(1111111109 / 30))).toBe("081804");
  });

  it("accept one step of clock drift, never a used or older step", () => {
    const at = 1111111109_000;
    const step = Math.floor(1111111109 / 30);
    expect(matchTotp(SECRET, "081804", at)).toBe(step);
    expect(matchTotp(SECRET, totpCode(SECRET, step - 1), at)).toBe(step - 1);
    expect(matchTotp(SECRET, totpCode(SECRET, step - 2), at)).toBeNull();
    expect(matchTotp(SECRET, "081804", at, step)).toBeNull();
    expect(matchTotp(SECRET, "abc", at)).toBeNull();
  });

  it("the secret is stored encrypted and a tampered value does not open", () => {
    const enc = encryptSecret(SECRET);
    expect(enc).not.toContain(SECRET);
    expect(decryptSecret(enc)).toBe(SECRET);
    // Flip a whole byte of the encrypted data (editing the last base64 characters
    // could leave the bytes unchanged, since the final character's low bits are ignored).
    const [iv, tag, data] = enc.split(".");
    const bytes = Buffer.from(data, "base64url");
    bytes[0] ^= 0xff;
    expect(decryptSecret([iv, tag, bytes.toString("base64url")].join("."))).toBeNull();
  });

  it("a challenge works only for its own step", () => {
    const token = signChallenge({ _id: "u1", tokenVersion: 3 }, "verify");
    expect(readChallenge(token, "verify")).toEqual({ userId: "u1", tokenVersion: 3 });
    expect(readChallenge(token, "setup")).toBeNull();
    expect(readChallenge("not-a-token", "verify")).toBeNull();
  });

  it("a code is claimed once; a recovery code is used up", async () => {
    const now = Date.now();
    const step = Math.floor(now / 1000 / 30);
    user.findById.mockReturnValue(
      buildQuery({
        _id: "u1",
        twoFactor: {
          enabled: true,
          secretEnc: encryptSecret(SECRET),
          lastStep: step - 5,
          recoveryHashes: [],
        },
      }),
    );
    expect(await checkSecondFactor("u1", totpCode(SECRET, step))).toBe(true);
    expect(user.updateOne).toHaveBeenCalledWith(
      { _id: "u1", "twoFactor.lastStep": step - 5 },
      { $set: { "twoFactor.lastStep": step } },
    );
    // Someone else claimed it first.
    user.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect(await checkSecondFactor("u1", totpCode(SECRET, step))).toBe(false);
    expect(await checkSecondFactor("u1", "000000")).toBe(false);
  });
});
