import { verifyGoogleAccessToken } from "../google-oauth";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function run() {
  let authorizationHeader = "";
  const validFetch: typeof fetch = async (_input, init) => {
    authorizationHeader = new Headers(init?.headers).get("Authorization") || "";
    return new Response(JSON.stringify({
      sub: "google-subject",
      email: "person@example.com",
      email_verified: true,
      name: "Example User",
    }), { status: 200 });
  };

  const verified = await verifyGoogleAccessToken("provider-token", "PERSON@example.com", validFetch);
  assert(verified?.email === "person@example.com", "verified provider identity should be normalized");
  assert(authorizationHeader === "Bearer provider-token", "provider token must be verified with Google");

  const unverifiedFetch: typeof fetch = async () => new Response(JSON.stringify({
    sub: "google-subject",
    email: "person@example.com",
    email_verified: false,
  }), { status: 200 });
  assert(await verifyGoogleAccessToken("provider-token", "person@example.com", unverifiedFetch) === null,
    "unverified email must not authenticate");

  const mismatchedFetch: typeof fetch = async () => new Response(JSON.stringify({
    sub: "google-subject",
    email: "someone-else@example.com",
    email_verified: true,
  }), { status: 200 });
  assert(await verifyGoogleAccessToken("provider-token", "person@example.com", mismatchedFetch) === null,
    "a token for a different email must not authenticate");

  console.log("Google OAuth verification tests: 3 passed, 0 failed");
}

void run();
