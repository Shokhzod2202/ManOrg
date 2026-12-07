import Link from 'next/link';
import { SignedInRedirect } from '../components/signed-in-redirect';
import { SiteBrand } from '../components/top-bar';
import { BAKERY_APP_URL } from '../lib/links';

/**
 * haydar.store front page: our solutions for bakeries, halal stores and wholesale distributors.
 * Each solution links to sign-up with its type already chosen, so sign-up does not ask again.
 */
export default function Landing() {
  return (
    <div className="landing">
      <SignedInRedirect />
      <header>
        <SiteBrand />
        <nav className="row">
          <a href="#solutions">Our solutions</a>
          <Link className="btn ghost" href="/login">
            Sign in
          </Link>
        </nav>
      </header>

      <section className="hero">
        <div>
          <p className="pill">Bakeries · Halal stores · Wholesale distributors</p>
          <h1>
            Bake, stock and supply, <em>all in one place.</em>
          </h1>
          <p className="lead">
            Bakeries plan shifts, output and next-day deliveries. Stores order from their suppliers
            at their own price and see every expiry date coming. Distributors keep one catalog with
            halal certificates, price tiers and orders from every store they serve.
          </p>
          <div className="row">
            <a className="btn" href="#solutions">
              See our solutions
            </a>
            <Link className="btn ghost" href="/login">
              Sign in
            </Link>
          </div>
          <p className="muted small" style={{ marginTop: '0.8rem' }}>
            One account works for every bakery, store or warehouse you run.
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

      <section className="band" id="solutions">
        <div className="inner">
          <h2 className="solutions-title">Our solutions</h2>
          <div className="for">
            <div className="card">
              <h3>For producers and bakeries</h3>
              <ul>
                <li>Shifts, punch cards and daily output for each worker and team.</li>
                <li>Tasks with photo proof, ingredients and ordering.</li>
                <li>Next-day orders from your stores, deliveries and payments.</li>
              </ul>
              <Link className="btn" href="/signup?type=provider">
                Start a producer or bakery
              </Link>
            </div>
            <div className="card">
              <h3>For halal stores</h3>
              <ul>
                <li>Find halal distributors and order at the price they gave you.</li>
                <li>Take deliveries into stock in one tap; scan barcodes with the phone camera.</li>
                <li>Expiry alerts 7, 3 and 1 day ahead, so nothing goes off on the shelf.</li>
                <li>Operation manuals for staff, expenses, shifts and punch cards.</li>
              </ul>
              <Link className="btn" href="/signup?type=contractor">
                Start a store
              </Link>
            </div>
            <div className="card">
              <h3>For wholesale distributors</h3>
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
              <Link className="btn" href="/signup?type=distributor">
                Start a distributor
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer>
        <div className="row between">
          <span>© Haydar Systems · haydar.store</span>
          <span>
            Already run a bakery here? <a href={BAKERY_APP_URL}>Open the Bakery app</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
