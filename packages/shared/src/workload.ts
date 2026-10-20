import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

export const e2bIdentityIssuer = "https://id.e2b.dev";

let remoteKeys: JWTVerifyGetKey | undefined;

export function e2bIdentityKeys(): JWTVerifyGetKey {
  remoteKeys ??= createRemoteJWKSet(new URL(`${e2bIdentityIssuer}/.well-known/jwks.json`));
  return remoteKeys;
}

export type WorkloadIdentityOptions = {
  audience: string;
  projectId: string;
  keys?: JWTVerifyGetKey;
};

export async function verifyWorkloadToken(
  token: string,
  options: WorkloadIdentityOptions,
): Promise<{ sandboxId: string }> {
  const { payload } = await jwtVerify(token, options.keys ?? e2bIdentityKeys(), {
    issuer: e2bIdentityIssuer,
    audience: options.audience,
    algorithms: ["ES256"],
    requiredClaims: ["exp", "nbf", "sub"],
  });
  const prefix = `spiffe://id.e2b.dev/${options.projectId}/`;
  const subject = payload.sub ?? "";
  if (!options.projectId || !subject.startsWith(prefix)) {
    throw new Error("Workload token belongs to another project");
  }
  const [sandboxId] = subject.slice(prefix.length).split("/");
  if (!sandboxId) throw new Error("Workload token has no sandbox id");
  if (payload.sandbox_id !== undefined && payload.sandbox_id !== sandboxId) {
    throw new Error("Workload token sandbox ids disagree");
  }
  return { sandboxId };
}

export function looksLikeWorkloadToken(token: string): boolean {
  try {
    const [header] = token.split(".");
    const parsed = JSON.parse(Buffer.from(header ?? "", "base64url").toString()) as {
      alg?: string;
    };
    return parsed.alg === "ES256";
  } catch {
    return false;
  }
}
