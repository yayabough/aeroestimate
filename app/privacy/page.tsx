export default function Privacy() {
  return (
    <main><div className="container">
      <h1>Privacy policy</h1>
      <div className="card">
        <p>• We only process the photos and text you submit for the purpose of generating a report.</p>
        <p>• We do not sell your data. We may use third-party AI providers to analyze media; they are required to protect it.</p>
        <p>• Delete requests: email <a href={`mailto:${process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'support@carfix.ai'}`}>{process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'support@carfix.ai'}</a>.</p>
        <p>• Cookies: only minimal analytics to improve reliability.</p>
      </div>
    </div></main>
  );
}
