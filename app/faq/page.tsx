// app/faq/page.tsx
export default function FAQ() {
  return (
    <main>
      <div className="container">
        <h1>FAQ</h1>
        <div className="card">
          <h3>How do you estimate labor?</h3>
          <p>We map detected parts and damage types to common procedures and apply city‑level labor rates to approximate hours.</p>

          <h3 style={{marginTop:12}}>Where do parts prices come from?</h3>
          <p>From typical aftermarket/OEM ranges for the detected part; we normalize by region and availability.</p>

          <h3 style={{marginTop:12}}>How accurate is this vs a body shop?</h3>
          <p>It’s a fast, transparent estimate to set expectations. Shops confirm exact pricing after physical inspection.</p>
        </div>
      </div>
    </main>
  );
}
