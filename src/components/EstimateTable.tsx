'use client';

type Part = { item: string; cost: number };
type Estimate = {
  currency?: string;
  parts?: Part[];
  labor?: number;
  total?: number;
};

export default function EstimateTable({ estimate }: { estimate?: Estimate }) {
  const parts: Part[] = Array.isArray(estimate?.parts) ? estimate!.parts : [];
  const currency = estimate?.currency ?? 'CAD';
  const labor = Number.isFinite(estimate?.labor as number) ? Number(estimate!.labor) : 0;
  const computedTotal = parts.reduce((s, p) => s + (Number(p?.cost) || 0), 0) + labor;
  const total = Number.isFinite(estimate?.total as number) ? Number(estimate!.total) : computedTotal;

  return (
    <div className="card" style={{ overflow: 'hidden', borderRadius: 12 }}>
      <h3>Estimate</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', padding: '8px 6px' }}>Item</th>
            <th style={{ textAlign: 'right', padding: '8px 6px' }}>Cost</th>
          </tr>
        </thead>
        <tbody>
          {parts.length === 0 ? (
            <tr>
              <td colSpan={2} style={{ padding: '10px 6px', opacity: 0.8 }}>
                No parts added.
              </td>
            </tr>
          ) : (
            parts.map((p, i) => (
              <tr key={i}>
                <td style={{ padding: '8px 6px' }}>{p.item}</td>
                <td style={{ padding: '8px 6px', textAlign: 'right' }}>
                  {currency} {(Number(p.cost) || 0).toFixed(2)}
                </td>
              </tr>
            ))
          )}
          <tr>
            <td style={{ padding: '8px 6px' }}>Labor</td>
            <td style={{ padding: '8px 6px', textAlign: 'right' }}>
              {currency} {labor.toFixed(2)}
            </td>
          </tr>
          <tr>
            <td style={{ padding: '8px 6px', fontWeight: 700 }}>Total</td>
            <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700 }}>
              {currency} {total.toFixed(2)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
