// app/checkout/success/page.tsx
export default function SuccessPage() {
  return (
    <main className="container pb-safe">
      <section className="card cardGlow">
        <h3 className="cardTitle">Paiement réussi ✅</h3>
        <p>Merci ! Vos crédits seront ajoutés automatiquement.</p>
        <p className="subtle">Vous pouvez revenir à Analyze.</p>
      </section>
    </main>
  );
}
