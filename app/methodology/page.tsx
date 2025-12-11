// app/methodology/page.tsx
import React from "react";

export default function MethodologyPage() {
  return (
    <main className="container pb-safe">
      <section className="card cardGlow">
        <div className="brandRow">
          <div>
            <h1 className="title gradient">AeroEstimate Methodology</h1>
            <div className="subhead">
              How AeroEstimate turns photos into consistent, reproducible repair estimates.
            </div>
          </div>
        </div>

        <article className="stack gap12" style={{ marginTop: 16 }}>
          <p>
            AeroEstimate is not a “magic AI guesser”. It is a hybrid system that combines
            AI for damage interpretation with a structured cost model for parts, labor,
            paint and regional rates.
          </p>

          <h2>1. What AeroEstimate does</h2>
          <p>From a single photo or short video walk-around, AeroEstimate:</p>
          <ul>
            <li>Detects the damaged zones (front, rear, side, glass, roof, etc.).</li>
            <li>Identifies which parts are likely affected.</li>
            <li>Suggests the likely operation (repair vs replace vs R&amp;I).</li>
            <li>Estimates labor, parts and paint using internal tables.</li>
            <li>Computes a total estimate and a realistic price range.</li>
            <li>Assesses drivability and urgency (can wait / fix soon / ASAP).</li>
            <li>Generates a clear summary for the vehicle owner or fleet.</li>
          </ul>

          <h2>2. AI’s role: interpretation, not pricing</h2>
          <p>
            AeroEstimate uses computer vision and large language models (OpenAI) to
            interpret what is damaged and how:
          </p>
          <ul>
            <li>Area of impact and damaged zones.</li>
            <li>Likely damaged parts and operations.</li>
            <li>Severity level (cosmetic, moderate, structural).</li>
            <li>Drivability and safety risk notes.</li>
            <li>Plain-language explanations.</li>
          </ul>
          <p>
            AI is <strong>not</strong> used to invent prices, hours or totals. All numeric
            values come from AeroEstimate&apos;s internal cost model.
          </p>

          <h2>3. Cost model: tables, not prompts</h2>
          <p>
            The cost model relies on internal tables, not on GPT outputs. For each vehicle
            segment and panel type, AeroEstimate maintains:
          </p>
          <ul>
            <li>Typical OEM part price ranges.</li>
            <li>Typical labor hours for repair / replace / R&amp;I.</li>
            <li>Paint and refinish hours per panel.</li>
            <li>Blend / adjacent refinish factors.</li>
            <li>Regional labor rates (e.g. Montreal, Toronto).</li>
          </ul>
          <p>
            These tables are inspired by professional collision estimating practices
            (I-CAR, Mitchell, CCC, Audatex / Solera) and market data, then simplified and
            normalized for consistency.
          </p>

          <h2>4. Severity &amp; adjustment factors</h2>
          <p>
            To avoid arbitrary numbers, AeroEstimate applies simple, documented
            adjustments based on severity:
          </p>
          <ul>
            <li>Cosmetic damage → base table values.</li>
            <li>Moderate damage → moderate uplift vs. cosmetic.</li>
            <li>
              Structural / high-risk zones (pillars, rails, roof, major front/rear) →
              higher uplift to reflect real-world complexity.
            </li>
          </ul>
          <p>
            These factors are inspired by refinishing and complexity multipliers used in
            professional systems, with the goal of being predictable and explainable.
          </p>

          <h2>5. Regional labor rates &amp; currency</h2>
          <p>
            Labor cost is computed as: <strong>labor hours × regional rate</strong>.
            Regional rates are based on typical body shop rates in that area and are
            periodically reviewed. AeroEstimate currently supports USD and CAD, with
            conversions handled via a single, consistent FX rate.
          </p>

          <h2>6. Price range instead of a single “magic number”</h2>
          <p>
            In the real world, two shops may legitimately choose different repair
            strategies (repair vs replace, OEM vs aftermarket, blend decisions). Hidden
            damage can also appear during teardown.
          </p>
          <p>
            AeroEstimate reflects this by showing a <strong>range</strong> around the
            central estimate, representing:
          </p>
          <ul>
            <li>Different but reasonable shop decisions.</li>
            <li>Potential hidden damage.</li>
            <li>Differences in paint and blend operations.</li>
          </ul>

          <h2>7. Consistency &amp; reproducibility</h2>
          <p>
            For the same vehicle, same images and same location, AeroEstimate aims to
            produce the <strong>same result</strong>, as long as the underlying model
            version and tables do not change.
          </p>
          <p>
            The damage interpretation is normalized (e.g. “front bumper cover”,
            “front fascia” → <code>front_bumper</code>), and all pricing uses the same
            tables. GPT never manipulates the final numeric values.
          </p>

          <h2>8. Limitations &amp; proper use</h2>
          <p>
            AeroEstimate is a <strong>decision support tool</strong>, not a legal or
            contractual estimate. It does not replace a full in-shop teardown and
            estimate by a certified appraiser.
          </p>
          <p>It works best for:</p>
          <ul>
            <li>Vehicle owners who need a realistic idea of repair cost.</li>
            <li>Fleets that need to triage and prioritize repairs.</li>
            <li>Shops and partners who want faster pre-screening.</li>
          </ul>

          <h2>9. Questions &amp; partnerships</h2>
          <p>
            For methodology questions, audits or partnerships, contact:
            <br />
            <strong>support@aeroestimate.com</strong>
          </p>
        </article>
      </section>
    </main>
  );
}
