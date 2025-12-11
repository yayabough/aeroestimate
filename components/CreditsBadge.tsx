"use client";
import { useEffect, useState } from "react";
import { getOrCreateAeUserId } from "lib/user-id";

export default function CreditsBadge() {
  const [credits, setCredits] = useState<number | null>(null);
  const [pass, setPass] = useState(false);

  async function load() {
    const uid = getOrCreateAeUserId();
    if (!uid) return;
    const r = await fetch(`/api/credits/status?user_id=${uid}`);
    const d = await r.json().catch(() => null);
    if (d?.ok) { setCredits(d.credits ?? 0); setPass(!!d.pass_unlimited); }
  }

  useEffect(() => { load(); }, []);

  return (
    <span className="pill" title="Your available credits">
      {pass ? "∞ Pass actif" : credits == null ? "…" : `${credits} crédit${credits===1?"":"s"}`}
    </span>
  );
}
