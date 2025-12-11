export default function Contact() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'support@carfix.ai';
  return (
    <main><div className="container">
      <h1>Contact</h1>
      <div className="card">
        <p>Email: <a href={`mailto:${email}`}>{email}</a></p>
        <p className="mt-2">We read everything. If you’re a shop or insurer, include your city and website and we’ll get back quickly.</p>
      </div>
    </div></main>
  );
}
