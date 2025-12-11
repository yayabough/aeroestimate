// lib/user-id.ts
export const AE_USER_ID_KEY = "ae_user_id_v1";

export function getOrCreateAeUserId(): string {
  if (typeof window === "undefined") return "";
  let id = localStorage.getItem(AE_USER_ID_KEY);
  if (!id) {
    const rnd =
      (window.crypto as any)?.randomUUID?.() ||
      `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    id = rnd;
    localStorage.setItem(AE_USER_ID_KEY, id);
  }
  return id;
}

// 👇 nouveau : pour mettre à jour l'id après fusion / login
export function setAeUserId(newId: string) {
  if (typeof window === "undefined" || !newId) return;
  localStorage.setItem(AE_USER_ID_KEY, newId);
}
