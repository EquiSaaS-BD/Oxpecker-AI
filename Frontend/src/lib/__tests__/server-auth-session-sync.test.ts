import { resolveSessionSyncIdentity, type SessionUser } from "../server-auth";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const verified: SessionUser = {
  id: "verified-user-id",
  email: "verified@example.com",
  name: "Verified User",
  role: "patient",
  organizationId: "org-patient",
};

assert(resolveSessionSyncIdentity(null, "verified@example.com") === null,
  "a profile without provider-verified identity cannot create a session");
assert(resolveSessionSyncIdentity(verified, "attacker@example.com") === null,
  "a profile for another email cannot create a session");

const resolved = resolveSessionSyncIdentity(verified, "VERIFIED@example.com");
assert(resolved?.id === verified.id, "the verified subject ID must be retained");
assert(resolved?.role === "patient", "the requested client role must never replace the verified role");
assert(resolved?.organizationId === verified.organizationId,
  "the requested client organization must never replace the verified organization");

console.log("Session sync identity tests: 4 passed, 0 failed");
