export default function HowItWorks() {
  return (
    <main>
      <div className="container">
        <h1>How it works</h1>
        <div className="grid" style={{gridTemplateColumns:'1fr 1fr',alignItems:'start'}}>
          <div className="card">
            <h3>1. Snap or upload</h3>
            <p>Use your phone camera to capture the damaged area (windshield, bumper, door, wheel, etc.). Good lighting helps.</p>
          </div>
          <div className="card">
            <h3>2. AI analysis</h3>
            <p>Computer vision + expert rules identify the panel and problem type (scratch, dent, broken glass, tire wear…).</p>
          </div>
          <div className="card">
            <h3>3. Instant estimate</h3>
            <p>We approximate labor hours, materials, and part costs using regional rates for a realistic range.</p>
          </div>
          <div className="card">
            <h3>4. Next steps</h3>
            <p>Export a report, order parts, or contact a partner shop. You stay in control.</p>
          </div>
        </div>
      </div>
    </main>
  );
}
