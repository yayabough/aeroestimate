export default function Partners() {
  return (
    <main><div className="container">
      <h1>Partnerships</h1>
      <div className="card">
        <p>We partner with body shops, glass specialists, tire & wheel providers, and mobile detailers. Get qualified leads with photos and repair context.</p>
        <p className="mt-2">Contact us: <a href={`mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'support@carfix.ai'}`}>{process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'support@carfix.ai'}</a></p>
      </div>
    </div></main>
  );
}
