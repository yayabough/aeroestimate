'use client';

import { useState } from 'react';
import { useAuth } from '../AuthProvider';

type UnlockDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  onUnlocked?: () => void; // callback quand l’estimate est débloquée
  neededCredits?: number;  // nombre de crédits pour unlock (1 par défaut)
};

// Petit flag pour simuler Stripe pendant le dev
const DEBUG_FAKE_CHECKOUT = true;

export function UnlockDialog({
  isOpen,
  onClose,
  onUnlocked,
  neededCredits = 1,
}: UnlockDialogProps) {
  const { user, credits, loginWithEmail, addCredits, consumeCredit } = useAuth();

  const [pendingPack, setPendingPack] = useState<'1' | '3' | '6' | null>(null);
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  function handleClose() {
    setPendingPack(null);
    setEmail('');
    setError(null);
    onClose();
  }

  // 1) Utilisation d’un crédit existant
  function handleUnlockWithCredit() {
    setError(null);
    const ok = consumeCredit(neededCredits);
    if (!ok) {
      setError('Not enough credits. Please buy a pack.');
      return;
    }
    onUnlocked?.();
    handleClose();
  }

  // 2) Clic sur un pack -> soit login, soit checkout direct si user déjà loggé
  async function handlePackClick(packId: '1' | '3' | '6') {
    setError(null);
    setPendingPack(packId);

    if (!user) {
      // pas loggé : on affiche la zone email sous les packs
      return;
    }

    await startCheckout(packId);
  }

  // 3) Soumission du formulaire email
  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!pendingPack) {
      setError('Please choose a pack first.');
      return;
    }

    setIsSubmitting(true);
    try {
      await loginWithEmail(email);
      await startCheckout(pendingPack);
    } catch (err) {
      console.error(err);
      setError('Unable to create your account. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  // 4) Checkout Stripe (ou simulation en dev)
  async function startCheckout(packId: '1' | '3' | '6') {
    if (DEBUG_FAKE_CHECKOUT) {
      // Simulation : 1 => +1 crédit, 3 => +3, 6 => +6
      const map: Record<typeof packId, number> = {
        '1': 1,
        '3': 3,
        '6': 6,
      };
      addCredits(map[packId]);
      onUnlocked?.();
      handleClose();
      return;
    }

    // TODO : remplacer par ton vrai endpoint Stripe
    const res = await fetch('/api/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packId }),
    });

    if (!res.ok) {
      setError('Unable to start checkout. Please try again.');
      return;
    }

    const data = await res.json();
    if (data?.url) {
      window.location.href = data.url;
    } else {
      setError('Unexpected response from payment server.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
      <div className="relative w-full max-w-xl rounded-3xl bg-slate-950/95 p-6 text-white shadow-2xl">
        {/* Close button */}
        <button
          onClick={handleClose}
          className="absolute right-4 top-4 rounded-full bg-white/5 px-2 py-1 text-xs text-white/70"
        >
          ✕
        </button>

        <h2 className="mb-1 text-xl font-semibold">Unlock your estimate</h2>
        <p className="mb-4 text-sm text-white/70">
          {credits > 0
            ? `You currently have ${credits} credit${credits > 1 ? 's' : ''}.`
            : 'No credits yet.'}
        </p>

        {/* Bouton principal : consommer 1 crédit */}
        <button
          onClick={handleUnlockWithCredit}
          className="mb-3 w-full rounded-2xl bg-sky-500 py-3 text-center text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          disabled={credits < neededCredits}
        >
          Unlock now • {neededCredits} credit
        </button>

        {credits < neededCredits && (
          <p className="mb-4 text-xs text-amber-300">
            You don&apos;t have enough credits. Choose a pack below to continue.
          </p>
        )}

        <p className="mb-3 text-center text-[11px] text-white/50">
          We bill only on unlock.
        </p>

        <div className="mb-4 text-center text-[11px] text-white/40">or</div>

        {/* Packs de crédits */}
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          <button
            onClick={() => handlePackClick('1')}
            className={`rounded-2xl border px-4 py-3 text-sm ${
              pendingPack === '1'
                ? 'border-sky-500 bg-slate-800'
                : 'border-white/10 bg-slate-900'
            }`}
          >
            Buy 1 credit
            <div className="text-xs text-white/60">Occasional</div>
          </button>

          <button
            onClick={() => handlePackClick('3')}
            className={`rounded-2xl border px-4 py-3 text-sm ${
              pendingPack === '3'
                ? 'border-sky-500 bg-slate-800'
                : 'border-white/10 bg-slate-900'
            }`}
          >
            Buy 3 credits
            <div className="text-xs text-sky-300">Popular</div>
          </button>

          <button
            onClick={() => handlePackClick('6')}
            className={`rounded-2xl border px-4 py-3 text-sm ${
              pendingPack === '6'
                ? 'border-sky-500 bg-slate-800'
                : 'border-white/10 bg-slate-900'
            }`}
          >
            Buy 6 credits
            <div className="text-xs text-white/60">Best value</div>
          </button>
        </div>

        {/* Bloc login si pas loggé et qu’un pack a été choisi */}
        {!user && pendingPack && (
          <form
            onSubmit={handleLoginSubmit}
            className="mt-2 space-y-3 border-t border-white/10 pt-4"
          >
            <p className="text-sm font-medium">
              Create your account to save your credits
            </p>

            <input
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl bg-slate-900 px-3 py-2 text-sm outline-none ring-0 focus:ring-2 focus:ring-sky-500"
            />

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-white/10 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? 'Creating account…' : 'Continue and pay'}
            </button>
          </form>
        )}

        {error && (
          <p className="mt-3 text-xs text-red-400">
            {error}
          </p>
        )}

        <p className="mt-4 text-center text-[11px] text-white/40">
          Secured by Stripe • instant unlock after payment
        </p>
      </div>
    </div>
  );
}
