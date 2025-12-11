"use client";
import { useState } from "react";
import { getOrCreateAeUserId } from "lib/user-id";

export function BuyButton({ product, qty, label }: { product: "photo"|"video"; qty: 1|3|6; label?: string }) {
  const [loading, setLoading] = useState(false);

  async function buy() {
    try {
      setLoading(true);
      const user_id = getOrCreateAeUserId();
      const redirect = `${window.location.pathname}${window.location.search}`;
      const r = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product, qty, user_id, redirect }),
      });
      const d = await r.json();
      if (!d?.ok || !d?.url) throw new Error(d?.error || "Checkout failed");
      window.location.assign(d.url);
    } catch (e:any) {
      alert(e?.message || "Error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <button className="btn" onClick={buy} disabled={loading}>
      {loading ? "Redirection…" : (label || `Buy ${qty}`)}
    </button>
  );
}
