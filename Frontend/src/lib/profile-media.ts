export const PROFILE_AVATAR_EVENT = "oxpecker:profile-avatar-updated";

function normEmail(email?: string | null): string {
  return String(email || "").trim().toLowerCase();
}

export function getPersistedUserAvatar(_id?: string | null, _email?: string | null): string | null {
  return null;
}

export function saveUserAvatarEverywhere(params: {
  id?: string | null;
  email?: string | null;
  image: string | null;
}): void {
  if (typeof window === "undefined") return;
  const { id, email, image } = params;
  const cleanEmail = normEmail(email);

  try {
    window.dispatchEvent(
      new CustomEvent(PROFILE_AVATAR_EVENT, {
        detail: { id: id || null, email: cleanEmail || null, image: image || null },
      })
    );
  } catch {}
}
