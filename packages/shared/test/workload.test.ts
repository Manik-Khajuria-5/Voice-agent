import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { signAgentToken } from "../src/token";
import { looksLikeWorkloadToken, verifyWorkloadToken } from "../src/workload";

const { privateKey, publicKey } = await generateKeyPair("ES256");
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: "ES256" }] });
const options = { audience: "voice-agent-internal", projectId: "proj1", keys };

function svid(
  overrides: { sub?: string; aud?: string; iss?: string; exp?: string; sandbox?: string } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ project_id: "proj1", sandbox_id: overrides.sandbox ?? "sbx1" })
    .setProtectedHeader({ alg: "ES256" })
    .setIssuer(overrides.iss ?? "https://id.e2b.dev")
    .setAudience(overrides.aud ?? "voice-agent-internal")
    .setSubject(overrides.sub ?? "spiffe://id.e2b.dev/proj1/sbx1/exec1")
    .setIssuedAt(now)
    .setNotBefore(now - 5)
    .setExpirationTime(overrides.exp ?? "5m")
    .sign(privateKey);
}

describe("workload identity", () => {
  it("returns the sandbox id from a valid token", async () => {
    await expect(verifyWorkloadToken(await svid(), options)).resolves.toEqual({
      sandboxId: "sbx1",
    });
  });

  it("rejects another project, audience, issuer or an expired token", async () => {
    for (const token of [
      await svid({ sub: "spiffe://id.e2b.dev/other/sbx1/exec1" }),
      await svid({ aud: "someone-else" }),
      await svid({ iss: "https://evil.example" }),
      await svid({ exp: "-1m" }),
    ]) {
      await expect(verifyWorkloadToken(token, options)).rejects.toThrow();
    }
  });

  it("rejects mismatched sandbox claims and project prefixes", async () => {
    await expect(verifyWorkloadToken(await svid({ sandbox: "sbx2" }), options)).rejects.toThrow();
    await expect(
      verifyWorkloadToken(await svid({ sub: "spiffe://id.e2b.dev/proj10/sbx1/exec1" }), options),
    ).rejects.toThrow();
  });

  it("tells workload tokens apart from agent tokens", async () => {
    expect(looksLikeWorkloadToken(await svid())).toBe(true);
    expect(
      looksLikeWorkloadToken(
        await signAgentToken({ conversationId: "c", userId: "u" }, "s".repeat(40)),
      ),
    ).toBe(false);
    expect(looksLikeWorkloadToken("garbage")).toBe(false);
  });
});
