import Link from 'next/link';

/** store.haydar.store landing page: one page for stores and one for distributors. */
export default function Landing() {
  return (
    <div className="landing">
      <header>
        <div className="brand" style={{ color: 'var(--green-deep)' }}>
          Haydar <span>Store</span>
        </div>
        <nav className="row">
          <a href="#stores">For stores</a>
          <a href="#distributors">For distributors</a>
          <Link className="btn ghost" href="/login">
            Sign in
          </Link>
        </nav>
      </header>

      <section className="hero">
        <div>
          <p className="pill">Halal stores · Wholesale distributors</p>
          <h1>
            Your shelves, your suppliers, <em>one halal marketplace.</em>
          </h1>
          <p className="lead">
            Stores order from their distributors at their own price and see every expiry date
            coming. Distributors keep one catalog with halal certificates, price tiers and orders
            from every store they serve.
          </p>
          <div className="row">
            <Link className="btn" href="/signup?type=contractor">
              Open a store account
            </Link>
            <Link className="btn saffron" href="/signup?type=distributor">
              I am a distributor
            </Link>
          </div>
          <p className="muted small" style={{ marginTop: '0.8rem' }}>
            Free during the beta. One account works for every store, warehouse or bakery you run.
          </p>
        </div>
        <div className="hero-card" aria-hidden>
          <div className="row between">
            <strong>Order to Seoul Halal Wholesale</strong>
            <span className="tag">VIP −10%</span>
          </div>
          <div className="line">
            <span>Basmati rice 5 kg × 8</span>
            <span>₩144,000</span>
          </div>
          <div className="line">
            <span>Halal beef sausages × 20</span>
            <span>₩98,000</span>
          </div>
          <div className="line">
            <span>Chickpeas 1 kg × 12</span>
            <span>₩36,000</span>
          </div>
          <p style={{ marginTop: '1rem', opacity: 0.8 }}>
            3 items expire this week · Lamb mince, 4 packs, 2 days left
          </p>
        </div>
      </section>

      <section className="band">
        <div className="inner for">
          <div className="card" id="stores">
            <h2>For stores</h2>
            <ul>
              <li>Find halal distributors and order at the price they gave you.</li>
              <li>Take deliveries into stock in one tap; scan barcodes with the phone camera.</li>
              <li>Expiry alerts 7, 3 and 1 day ahead, so nothing goes off on the shelf.</li>
              <li>Operation manuals for staff, expenses, shifts and punch cards.</li>
            </ul>
            <Link className="btn" href="/signup?type=contractor">
              Sign up as a store
            </Link>
          </div>
          <div className="card" id="distributors">
            <h2>For distributors</h2>
            <ul>
              <li>
                One catalog: product codes, pack sizes, halal certificates, hide or pause items.
              </li>
              <li>Price tiers you name yourself, like VIP 10% or VVIP 20%, per store.</li>
              <li>
                Every store&apos;s order in one list; deliveries take stock out of the warehouse.
              </li>
              <li>Connect your own AI assistant with a key limited to the areas you choose.</li>
            </ul>
            <Link className="btn saffron" href="/signup?type=distributor">
              Sign up as a distributor
            </Link>
          </div>
        </div>
      </section>

      <footer>
        <div className="row between">
          <span>© Haydar · store.haydar.store</span>
          <span>
            Run a bakery?{' '}
            <a href={process.env.NEXT_PUBLIC_BAKERY_APP_URL ?? 'https://haydar.store'}>
              Open the Bakery app
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
