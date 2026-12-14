export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

type GoogleUserInfo = {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  picture?: unknown;
};

export async function verifyGoogleAccessToken(
  accessToken: string,
  expectedEmail: string,
  fetcher: typeof fetch = fetch,
): Promise<VerifiedGoogleIdentity | null> {
  if (!accessToken.trim() || !expectedEmail.trim()) return null;

  const response = await fetcher("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return null;

  const user = (await response.json()) as GoogleUserInfo;
  if (
    typeof user.sub !== "string" ||
    !user.sub ||
    typeof user.email !== "string" ||
    user.email_verified !== true ||
    user.email.trim().toLowerCase() !== expectedEmail.trim().toLowerCase()
  ) {
    return null;
  }

  return {
    sub: user.sub,
    email: user.email.trim().toLowerCase(),
    name: typeof user.name === "string" ? user.name : undefined,
    picture: typeof user.picture === "string" ? user.picture : undefined,
  };
}
