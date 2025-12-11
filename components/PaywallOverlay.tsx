// components/PaywallOverlay.tsx
"use client";
import React, { useState } from "react";
import { setAeUserId } from "lib/user-id";

type Qty = 1 | 3 | 6;

type PaywallOverlayProps = {
  visible: boolean;
  onClose: () => void;
  onUnlock: () => Promise<void> | void;
  credits: number;
  product: "photo" | "video";
  userId: string;
  startCheckout: (
    product: "photo" | "video",
    qty: Qty,
    userId: string
  ) => Promise<void>;
  /** optionnel : permet au parent de mettre à jour userId / crédits / email */
  onAuthSuccess?: (payload: {
    userId: string;
    credits: number;
    passUnlimited?: boolean;
    email?: string;
  }) => void;
};

export default function PaywallOverlay(props: PaywallOverlayProps) {
  const {
    visible,
    onClose,
    onUnlock,
    credits,
    product,
    userId,
    startCheckout,
    onAuthSuccess,
  } = props;
  if (!visible) return null;

  const packs: Array<{ qty: Qty; label: string; note?: string }> = [
    { qty: 1, label: "Buy 1 credit", note: "Occasional" },
    { qty: 3, label: "Buy 3 credits", note: "Popular" },
    { qty: 6, label: "Buy 6 credits", note: "Best value" },
  ];

  // ---- Passwordless login state ----
  const [mode, setMode] = useState<"default" | "recover">("default");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [codeSent, setCodeSent] = useState(false);

  const handleSendCode = async () => {
    setError(null);
    setMsg(null);
    if (!email || !email.includes("@")) {
      setError("Enter a valid email.");
      return;
    }
    try {
      setSending(true);
      const res = await fetch("/api/login-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, user_id: userId }),
      });
      const data = await res.json();
      if (!data?.ok) {
        throw new Error(data?.error || "Could not send code.");
      }
      setCodeSent(true);
      setMsg("We sent a 6-digit code to your email.");
      // En dev, tu peux logger data.dev_code pour debug
      if (data.dev_code) {
        console.debug("Dev login code:", data.dev_code);
      }
    } catch (e: any) {
      setError(e?.message || "Could not send code.");
    } finally {
      setSending(false);
    }
  };

  const handleVerifyCode = async () => {
    setError(null);
    setMsg(null);
    if (!email || !code) {
      setError("Enter your email and the 6-digit code.");
      return;
    }
    try {
      setVerifying(true);
      const res = await fetch("/api/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, user_id: userId, code }),
      });
      const data = await res.json();
      if (!data?.ok) {
        throw new Error(data?.error || "Invalid code.");
      }

      const mergedId = String(data.user_id || userId);
      const newCredits = Number(data.credits ?? 0);
      const passUnlimited = !!data.pass_unlimited;

      // Sync localStorage
      setAeUserId(mergedId);

      // Notifier le parent
      onAuthSuccess?.({
        userId: mergedId,
        credits: newCredits,
        passUnlimited,
        email,
      });

      setMsg("You’re signed in. Your credits are now linked to this email.");
      setError(null);
      setCode("");
      setMode("default"); // retour au mode normal du paywall
    } catch (e: any) {
      setError(e?.message || "Could not verify code.");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="ae-paywall">
      <div className="ae-paywall__backdrop" onClick={onClose} />
      <div className="ae-paywall__card" role="dialog" aria-modal="true">
        <div className="ae-paywall__hdr">
          <div className="ae-paywall__title">Unlock your estimate</div>
          <button className="ae-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {/* Petit switch entre mode normal et mode "recover" */}
        <div className="ae-paywall__tabs">
          <button
            type="button"
            className={`ae-tab-btn ${mode === "default" ? "is-active" : ""}`}
            onClick={() => setMode("default")}
          >
            Use / buy credits
          </button>
          <button
            type="button"
            className={`ae-tab-btn ${mode === "recover" ? "is-active" : ""}`}
            onClick={() => setMode("recover")}
          >
            Recover credits
          </button>
        </div>

        {mode === "default" && (
          <>
            <div className="ae-paywall__sub">
              {credits > 0 ? (
                <span>
                  You have <b>{credits}</b> credit{credits > 1 ? "s" : ""}.
                </span>
              ) : (
                <span>No credits yet.</span>
              )}
            </div>

            <div className="ae-paywall__unlock">
              <button
                className="btn big"
                disabled={credits < 1}
                onClick={() => onUnlock()}
                aria-disabled={credits < 1}
              >
                Unlock now • 1 credit
              </button>
              <div className="ae-paywall__hint">
                We bill only when you unlock this estimate.
              </div>
            </div>

            <div className="ae-paywall__sep">
              <span>or</span>
            </div>

            <div className="ae-paywall__packs">
              {packs.map((p) => (
                <button
                  key={p.qty}
                  className="ae-pack"
                  onClick={() => startCheckout(product, p.qty, userId)}
                >
                  <div className="ae-pack__qty">{p.label}</div>
                  {p.note && <div className="ae-pack__note">{p.note}</div>}
                </button>
              ))}
            </div>

            <div className="ae-paywall__foot">
              Secured by Stripe • instant unlock after payment
            </div>
          </>
        )}

        {mode === "recover" && (
          <div className="ae-login">
            <p className="ae-login__text">
              Bought credits on another phone or computer? Enter the same email
              and we’ll send you a 6-digit sign-in code.
            </p>

            <label className="ae-field">
              <span>Email</span>
              <input
                type="email"
                className="input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            {codeSent && (
              <label className="ae-field">
                <span>Code</span>
                <input
                  type="text"
                  className="input"
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={6}
                />
              </label>
            )}

            {error && (
              <div className="ae-msg ae-msg--error" role="alert">
                {error}
              </div>
            )}
            {msg && !error && (
              <div className="ae-msg ae-msg--ok">{msg}</div>
            )}

            <div className="ae-login__actions">
              {!codeSent ? (
                <button
                  type="button"
                  className="btn big"
                  onClick={handleSendCode}
                  disabled={sending}
                >
                  {sending ? "Sending code…" : "Send code"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn big"
                  onClick={handleVerifyCode}
                  disabled={verifying}
                >
                  {verifying ? "Verifying…" : "Verify code & attach credits"}
                </button>
              )}
            </div>

            <p className="ae-login__hint">
              We never share your email. It’s only used to keep your credits
              attached to you across devices.
            </p>
          </div>
        )}
      </div>

      <style jsx>{`
        .ae-paywall {
          position: fixed;
          inset: 0;
          z-index: 5000;
          display: grid;
          place-items: center;
        }
        .ae-paywall__backdrop {
          position: absolute;
          inset: 0;
          background: radial-gradient(
            1200px 600px at 50% -10%,
            #1d3b55aa,
            #000000f0 70%
          );
        }
        .ae-paywall__card {
          position: relative;
          width: min(780px, 92vw);
          border: 1px solid #204363;
          border-radius: 18px;
          background: linear-gradient(180deg, #0c1722 0%, #0a121b 100%);
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6),
            inset 0 1px 0 #1b2c42;
          padding: 18px;
          color: #e9f3ff;
        }
        .ae-paywall__hdr {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .ae-paywall__title {
          font-size: 20px;
          font-weight: 900;
          letter-spacing: 0.2px;
        }
        .ae-x {
          margin-left: auto;
          background: none;
          border: 1px solid #32577d;
          border-radius: 10px;
          color: #9fcaff;
          width: 32px;
          height: 32px;
          font-size: 20px;
          line-height: 30px;
        }

        .ae-paywall__tabs {
          margin-top: 10px;
          display: inline-flex;
          border-radius: 999px;
          border: 1px solid #243b58;
          background: #08101a;
          padding: 2px;
          gap: 2px;
        }
        .ae-tab-btn {
          border-radius: 999px;
          border: none;
          background: transparent;
          padding: 6px 10px;
          font-size: 12px;
          font-weight: 700;
          color: #9fcaff;
        }
        .ae-tab-btn.is-active {
          background: #16304b;
          color: #ffffff;
        }

        .ae-paywall__sub {
          margin: 10px 0 12px;
          color: #b9dbff;
        }
        .ae-paywall__unlock {
          display: grid;
          gap: 6px;
          margin-top: 4px;
        }
        .btn.big {
          padding: 14px 18px;
          border-radius: 14px;
          font-weight: 900;
          letter-spacing: 0.2px;
          background: linear-gradient(90deg, #3ca6ff, #61d0ff);
          color: #04243b;
          border: 0;
        }
        .btn.big[disabled] {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .ae-paywall__hint {
          font-size: 12px;
          color: #9fcaff;
          opacity: 0.9;
        }
        .ae-paywall__sep {
          display: flex;
          align-items: center;
          gap: 12px;
          margin: 14px 0;
        }
        .ae-paywall__sep::before,
        .ae-paywall__sep::after {
          content: "";
          height: 1px;
          flex: 1 1 auto;
          background: linear-gradient(
            90deg,
            transparent,
            #264d73,
            transparent
          );
        }
        .ae-paywall__sep span {
          color: #85c8ff;
          font-size: 12px;
        }
        .ae-paywall__packs {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 10px;
        }
        .ae-pack {
          border-radius: 14px;
          border: 1px solid #1e3d5d;
          background: #0c1621;
          padding: 14px;
          text-align: center;
          color: #dff3ff;
        }
        .ae-pack:hover {
          border-color: #2e628f;
        }
        .ae-pack__qty {
          font-weight: 900;
        }
        .ae-pack__note {
          color: #9fcaff;
          font-size: 12px;
          margin-top: 2px;
        }
        .ae-paywall__foot {
          margin-top: 14px;
          font-size: 12px;
          color: #7dbbf5;
          text-align: center;
        }
        @media (max-width: 600px) {
          .ae-paywall__packs {
            grid-template-columns: 1fr;
          }
        }

        /* login / recover bloc */
        .ae-login {
          margin-top: 10px;
          border-radius: 12px;
          border: 1px solid #1f3853;
          background: #07101a;
          padding: 12px;
        }
        .ae-login__text {
          font-size: 13px;
          color: #cfe2ff;
          margin: 0 0 8px;
        }
        .ae-field {
          display: grid;
          gap: 4px;
          margin-bottom: 8px;
          font-size: 12px;
        }
        .ae-field span {
          color: #a7c4eb;
        }
        .ae-msg {
          font-size: 12px;
          margin: 4px 0 8px;
        }
        .ae-msg--error {
          color: #ff9c9c;
        }
        .ae-msg--ok {
          color: #aef5c4;
        }
        .ae-login__actions {
          margin-top: 6px;
          display: flex;
          gap: 8px;
          justify-content: flex-start;
        }
        .ae-login__hint {
          margin-top: 6px;
          font-size: 11px;
          color: #9bbde2;
        }
      `}</style>
    </div>
  );
}
