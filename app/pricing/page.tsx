// app/pricing/page.tsx
"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { BuyButton } from "components/BuyButton";
import CreditsBadge from "components/CreditsBadge";
import { getOrCreateAeUserId } from "lib/user-id";

export default function PricingPage() {
  return (
    <Suspense
      fallback={
        <main className="container pb-safe">
          <section className="card cardGlow">
            <div className="brandRow">
              <h3 className="cardTitle">Choose a pack</h3>
            </div>
          </section>
        </main>
      }
    >
      <PricingPageInner />
    </Suspense>
  );
}

function PricingPageInner() {
  const sp = useSearchParams();
  const router = useRouter();

  const [product, setProduct] = useState<"photo" | "video">(
    () => (sp.get("product") === "video" ? "video" : "photo")
  );

  const redirect = sp.get("redirect") || "/analyze";
  const success = sp.get("success") === "1";

  const [credits, setCredits] = useState<number | null>(null);
  const [pass, setPass] = useState(false);

  async function loadCredits() {
    const uid = getOrCreateAeUserId();
    const r = await fetch(`/api/credits/status?user_id=${uid}`);
    const d = await r.json().catch(() => null);
    if (d?.ok) {
      setCredits(d.credits ?? 0);
      setPass(!!d.pass_unlimited);
    }
  }

  useEffect(() => {
    loadCredits();
  }, []);

  useEffect(() => {
    if (success) {
      const t = setTimeout(async () => {
        await loadCredits();
        router.replace(redirect); // retour à Analyze par défaut
      }, 1500);
      return () => clearTimeout(t);
    }
  }, [success, redirect, router]);

  const title = useMemo(
    () => (product === "photo" ? "Photo packs" : "Pro video packs"),
    [product]
  );

  return (
    <main className="container pb-safe">
      <section className="card cardGlow">
        <div className="brandRow">
          <h3 className="cardTitle">Choose a pack</h3>
          <CreditsBadge />
        </div>

        {success && (
          <div
            className="ae-alert ae-alert--success"
            role="status"
            style={{ marginBottom: 12 }}
          >
            Paiement réussi ✅ — on met vos crédits à jour… retour à la page
            précédente.
          </div>
        )}

        <div
          className="grid"
          style={{ gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}
        >
          <button
            className={`btn small ${
              product === "photo" ? "" : "ghost"
            }`}
            onClick={() => setProduct("photo")}
          >
            Photo
          </button>
          <button
            className={`btn small ${
              product === "video" ? "" : "ghost"
            }`}
            onClick={() => setProduct("video")}
          >
            Pro video
          </button>
        </div>

        <div
          className="grid"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          <PlanCard title={`${title} · 1`} subtitle="Occasionnel">
            <BuyButton product={product} qty={1} label="Buy 1 credit" />
          </PlanCard>
          <PlanCard title={`${title} · 3`} subtitle="Le plus populaire">
            <BuyButton product={product} qty={3} label="Buy 3 credits" />
          </PlanCard>
          <PlanCard title={`${title} · 6`} subtitle="Meilleur prix">
            <BuyButton product={product} qty={6} label="Buy 6 credits" />
          </PlanCard>
        </div>

        <div
          className="grid"
          style={{ gridTemplateColumns: "1fr", marginTop: 12 }}
        >
          <button className="btn ghost" onClick={() => router.push(redirect)}>
            Retour
          </button>
        </div>
      </section>

      <style jsx>{`
        .ae-alert--success {
          background: rgba(38, 186, 129, 0.18);
          border: 1px solid rgba(38, 186, 129, 0.35);
          padding: 10px;
          border-radius: 10px;
        }
      `}</style>
    </main>
  );
}

function PlanCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="card"
      style={{
        border: "1px solid #233349",
        borderRadius: 12,
        padding: 12,
      }}
    >
      <div style={{ fontWeight: 900 }}>{title}</div>
      {subtitle ? (
        <div className="subtle" style={{ marginBottom: 10 }}>
          {subtitle}
        </div>
      ) : null}
      <div>{children}</div>
    </div>
  );
}
