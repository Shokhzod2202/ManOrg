/** Browser check of the store and distributor flow against a running API and market-web (docs/store/README.md). */
const { chromium } = require('playwright');
const BASE = process.env.MARKET_WEB_URL ?? 'http://localhost:3100';
const OUT = process.env.SHOTS_DIR ?? '/tmp';
const stamp = Date.now();
const DIST = `Seoul Halal Wholesale ${stamp % 100000}`;
(async () => {
  const browser = await chromium.launch();
  const shot = async (page, name) =>
    page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  const errors = [];
  const ctxD = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const d = await ctxD.newPage();
  d.on('pageerror', (e) => errors.push('dist: ' + e.message));
  await d.goto(BASE);
  await shot(d, '01-landing');
  // Distributor signs up
  await d.click('text=Start a distributor');
  await d.fill('label:has-text("Your name") input', 'Dina Dist');
  await d.fill('input[type=email]', `dina${stamp}@test.local`);
  await d.fill('input[type=password]', 'Password123!');
  await d.fill('label:has-text("Company name") input', DIST);
  await d.click('button:has-text("Create account")');
  await d.waitForURL('**/app');
  await d.waitForSelector('h1:has-text("Today")');
  await shot(d, '02-dist-home');
  // Decided 2026-12-15 (owner): Orders sit under Today's cards; the bottom-bar tab is Map.
  await d.waitForSelector('[data-testid=today-seller-orders] >> text=Order automation');
  // Profile: list in directory
  // Decided 2026-12-10 (ORG-4): business details are under Organization management.
  await d.click('aside nav >> text=Organization management');
  await d.waitForSelector('text=List us in the distributor directory');
  await d.check('text=List us in the distributor directory');
  await d.fill('label:has-text("Address") input', 'Itaewon-ro 1, Seoul');
  await d.click('[data-testid=profile] >> button:has-text("Save")');
  await d.waitForTimeout(600);
  // Tier
  await d.click('aside nav >> text=Price tiers');
  await d.fill('label:has-text("Tier name") input', 'VIP');
  await d.fill('label:has-text("Discount") input', '10');
  await d.click('button:has-text("Add tier")');
  await d.waitForSelector('td:has-text("VIP")');
  // Product
  await d.click('aside nav >> text=Catalog');
  await d.click('button:has-text("New product")');
  await d.fill('label:has-text("Name") input', 'Basmati rice 5 kg');
  await d.fill('label:has-text("Product code") input', 'RICE-5');
  await d.fill('label:has-text("Barcode") input', '8801234567890');
  await d.fill('label:has-text("Price (₩)") input', '20000');
  // Decided 2026-12-08 (owner): a case size, shown on the card as "4 × 5 kg".
  await d.fill('label:has-text("Pack size") input', '5');
  await d.selectOption('label:has-text("Unit") select', 'kg');
  await d.fill('[data-testid=case-quantity]', '4');
  // Decided 2026-12-08 (owner): by the box (the default), by the item, or both.
  await d.selectOption('[data-testid=sell-unit]', 'both');
  // Decided 2026-12-10 (owner): the certificate is folded away under its heading.
  await d.click('[data-testid=halal-cert] summary');
  await d.fill('label:has-text("Certificate number") input', 'KMF-2026-118');
  // Decided 2026-12-08 (owner): an expiry date, typed or picked on the calendar.
  const in30 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() + 30 * 86_400_000),
  );
  await d.fill('label:has-text("Expiry date") input[type=date]', in30);
  // An optional picture, uploaded as soon as it is chosen.
  await d.setInputFiles('[data-testid=picture] input[type=file]', {
    name: 'rice.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await d.waitForSelector('[data-testid=picture] img');
  await d.click('button:has-text("Save product")');
  const riceCard = d.locator('[data-testid="product-Basmati rice 5 kg"]');
  await riceCard.locator('img').waitFor();
  await riceCard.locator('text=Product code: RICE-5').waitFor();
  await riceCard.locator('[data-testid=case]:has-text("4 × 5 kg")').waitFor();
  await riceCard.locator('text=Expiry date:').waitFor();
  // Decided 2026-12-10 (owner): the picture opens large, with a close button.
  await riceCard.locator('[data-testid=picture-open]').click();
  await d.waitForSelector('[data-testid=picture-viewer] img');
  await shot(d, '03a-picture-viewer');
  await d.click('[data-testid=picture-viewer] .pic-viewer-close');
  await d.waitForSelector('[data-testid=picture-viewer]', { state: 'detached' });
  // One Edit button; the editor opens in the card's place and closes back to the card.
  await riceCard.locator('[data-testid=edit-product]').click();
  const riceEdit = d.locator('[data-testid="editing-Basmati rice 5 kg"]');
  if ((await riceEdit.locator('[data-testid=barcode-input]').inputValue()) !== '8801234567890')
    throw new Error('the barcode is not in the edit form');
  await shot(d, '03b-product-editor');
  await riceEdit.locator('[data-testid=close-editor]').click();
  await riceCard.waitFor();
  // A second product, put on sale (decided 2026-12-08, owner): stores pay the lower price.
  await d.click('button:has-text("New product")');
  await d.fill('label:has-text("Name") input', 'Chickpeas 1 kg');
  await d.fill('label:has-text("Price (₩)") input', '5000');
  await d.click('button:has-text("Save product")');
  const peas = d.locator('[data-testid="product-Chickpeas 1 kg"]');
  await peas.locator('[data-testid=edit-product]').click();
  await d.click('[data-testid="editing-Chickpeas 1 kg"] [data-testid=sale-section] summary');
  await d.waitForSelector('[data-testid=sale-panel] >> text=Usual price ₩5,000');
  await d.fill('label:has-text("Sale price (₩)") input', '4000');
  await d.waitForSelector('[data-testid=sale-panel] >> text=20% off');
  await d.click('[data-testid=sale-panel] >> button:has-text("Put on sale")');
  await d.waitForSelector('[data-testid=sale-section] >> text=On sale for ₩4,000');
  await d.click('[data-testid="editing-Chickpeas 1 kg"] [data-testid=close-editor]');
  await peas.locator('.sale-badge').waitFor();
  await shot(d, '03-dist-products');
  // Warehouse stock in
  await d.click('aside nav >> text=Warehouse');
  await d.click('button:has-text("Stock in or out")');
  await d.fill('input[placeholder="Scan or type a barcode"]', '8801234567890');
  await d.click('button:has-text("Find")');
  await d.waitForSelector('text=Found Basmati rice 5 kg');
  await d.fill('label:has-text("Quantity") input', '50');
  await d.fill('label:has-text("Expires on") input', '2026-12-09');
  await d.click('form >> button:has-text("Save")');
  await d.waitForSelector(
    '[data-testid="stock-Basmati rice 5 kg"] [data-testid=on-hand]:has-text("50")',
  );
  await shot(d, '04-dist-stock');

  // Store signs up and links
  const ctxS = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const s = await ctxS.newPage();
  s.on('pageerror', (e) => errors.push('store: ' + e.message));
  await s.goto(BASE + '/signup?type=contractor');
  await s.fill('label:has-text("Your name") input', 'Sam Store');
  await s.fill('input[type=email]', `sam${stamp}@test.local`);
  await s.fill('input[type=password]', 'Password123!');
  await s.fill('label:has-text("Store name") input', 'Itaewon Halal Mart');
  await s.click('button:has-text("Create account")');
  await s.waitForURL('**/app');
  await s.click('aside nav >> text=Find suppliers');
  await s.fill('input[placeholder="Search by name"]', DIST);
  await s.waitForSelector(`h3:has-text("${DIST}")`);
  await s
    .locator('.card', { has: s.locator(`h3:has-text("${DIST}")`) })
    .locator('button:has-text("Ask to buy from them")')
    .click();
  await s.waitForSelector('text=Waiting for approval');
  await shot(s, '05-store-suppliers');

  // Distributor approves and puts the store on VIP
  await d.click('aside nav >> text=Stores');
  await d.waitForLoadState('networkidle');
  await d.waitForSelector('[data-testid=request]');
  await d.click('[data-testid=request] >> button:has-text("VIP")');
  await d.click('[data-testid=request] >> button:has-text("Accept")');
  // Decided 2026-12-15 (owner): the tier is a filter chip on the Stores tab; it lists the store.
  await d.click('[data-testid=store-filter-tier]:has-text("VIP")');
  await d.waitForSelector('[data-testid=store-row]:has-text("Itaewon Halal Mart")');
  await d.click('[data-testid=store-filter] >> button:has-text("All")');
  await shot(d, '06-dist-stores');

  // Store orders at the VIP price
  await s.click('aside nav >> text=New order');
  const rice = s.locator('[data-testid="item-Basmati rice 5 kg"]');
  await rice.waitFor();
  await rice.locator('text=₩18,000').waitFor();
  // The sale shows on the card: SALE, the usual (VIP) price struck, the sale price.
  const salePeas = s.locator('[data-testid="item-Chickpeas 1 kg"]');
  await salePeas.locator('.sale-badge').waitFor();
  await salePeas.locator('s:has-text("₩4,500")').waitFor();
  await salePeas.locator('text=₩4,000').waitFor();
  // Box or item (decided 2026-12-08, owner): the card starts on Box (4 items a box).
  await rice.locator('[data-testid=unit] >> text=4 items').waitFor();
  await rice.locator('.unit-switch button:has-text("Item")').click();
  await rice.locator('input[type=number]').fill('8');
  // The truck (decided 2026-12-08, owner): leaving asks to save the order on the truck or
  // discard it; the truck keeps it until the order is placed.
  await s.click('aside nav >> text=My items');
  await s.waitForSelector('[data-testid=leave]');
  await shot(s, '07-store-leave');
  await s.click('[data-testid=save-truck]');
  await s.waitForURL('**/app/products');
  await s.click('aside nav >> text=Truck');
  await s.waitForSelector('[data-testid=draft] >> text=Basmati rice 5 kg');
  await shot(s, '07-store-truck');
  await s.click('[data-testid=draft] >> [data-testid=checkout]');
  await s.waitForSelector('[data-testid=review]');
  await shot(s, '07-store-order');
  await s.click('[data-testid=review] >> button:has-text("Place order")');
  await s.waitForURL('**/app/invoices');
  await s.click('aside nav >> text=Truck');
  await s.waitForSelector('text=The truck is empty.');
  await s.click('aside nav >> text="Invoices"');
  await s.waitForURL('**/app/invoices');
  // Decided 2026-12-08 (owner): a store has Invoices, not Orders; an order not yet delivered is
  // on top, and a tap shows the lines.
  await s.waitForSelector('[data-testid=open-orders]');
  await s.click('[data-testid=order] >> button');
  await s.waitForSelector('[data-testid=order] td:has-text("Basmati rice 5 kg")');
  // The store asks for a change; the distributor accepts it (decided 2026-12-07, owner).
  await s.click('[data-testid=order] >> button:has-text("Request a change")');
  await s.click('button[aria-label="More Basmati rice 5 kg"]');
  await s.click('button[aria-label="More Basmati rice 5 kg"]');
  await s.fill('[data-testid=request-change] textarea', 'Busy weekend');
  await s.click('button:has-text("Send change request")');
  await s.waitForSelector('[data-testid=order] .pill:has-text("Change waiting")');
  await s.waitForSelector('[data-testid=changes-waiting] >> text=8 → 10');
  await shot(s, '07b-store-change-asked');
  await d.click('aside nav >> text=Orders');
  // Decided 2026-12-10 (owner): a new order sits at the very top with Process.
  await d.waitForSelector('[data-testid=new-orders] >> [data-testid=new-order]');
  await d.waitForSelector('[data-testid=changes-waiting] >> text=Busy weekend');
  await shot(d, '07c-dist-change-to-decide');
  await d.click('[data-testid=changes-waiting] >> button:has-text("Accept")');
  await d.waitForSelector('[data-testid=change-history]');
  await d.click('[data-testid=new-order] >> [data-testid=process-order]');
  await d.waitForURL(/\/app\/orders\/[0-9a-f-]{36}$/);
  const orderUrl = d.url();
  await d.waitForSelector('[data-testid=order-page] >> text=× 10');
  // The order page: pick list (code and amount), expected time, driver and loader, invoice.
  await d.click('[data-testid=pick-open]');
  await d.waitForSelector('[data-testid=pick-list] >> text=Basmati rice 5 kg');
  await d.fill('[data-testid=expected-time]', '07:30');
  await d.click('[data-testid=handling-save]');
  await d.waitForSelector('[data-testid=order-page] >> text=· 07:30');
  await shot(d, '07d-dist-order-page');
  const [inv] = await Promise.all([
    d.waitForEvent('download'),
    d.click('[data-testid=order-invoice]'),
  ]);
  if (!inv.suggestedFilename().startsWith('ORD-'))
    throw new Error(`invoice ${inv.suggestedFilename()}`);
  await d.click('button:has-text("Check and confirm")');
  await d.fill('input[aria-label="Confirmed Basmati rice 5 kg"]', '7');
  await d.fill('label:has-text("Reason for the store") input', 'Only 7 left this week');
  await d.click('[data-testid=confirm-order] >> button:has-text("Confirm order")');
  await d.waitForSelector('[data-testid=order-page] .pill:has-text("Confirmed")');
  await s.reload();
  await s.click('[data-testid=order] >> button');
  await s.waitForSelector('text=Only 7 left this week');
  await d.click('[data-testid=deliver-open]');
  await d.click('button:has-text("Save and complete delivery")');
  await d.waitForSelector('[data-testid=order-page] .pill:has-text("Delivered")');
  await shot(d, '08-dist-order-delivered');
  await d.click('aside nav >> text=Orders');
  await d.click(
    '[data-testid=order-history] >> .history-store:has-text("Itaewon Halal Mart") >> summary',
  );
  await d.waitForSelector(
    '[data-testid=order-history] >> .history-store >> .pill:has-text("Delivered")',
  );
  await shot(d, '08b-dist-orders');
  // Store takes it into stock: needs its own product first
  await s.click('aside nav >> text=My items');
  await s.click('button:has-text("New product")');
  await s.fill('label:has-text("Name") input', 'Basmati rice 5 kg');
  await s.fill('label:has-text("Price (₩)") input', '24000');
  await s.click('button:has-text("Save product")');
  await s.waitForSelector('[data-testid="product-Basmati rice 5 kg"]');
  await s.click('aside nav >> text="Invoices"');
  // Each delivery is an invoice row that opens into the full invoice.
  await s.click('[data-testid=invoice-row]');
  await s.waitForSelector('[data-testid=invoice] >> text=Balance due');
  await s.waitForSelector('[data-testid=invoice] >> text=₩126,000');
  await shot(s, '08b-store-invoice');
  await s.click('[data-testid=invoice] >> button:has-text("Take into stock")');
  // Decided 2026-12-09 (owner): matched by barcode when the items share one; else chosen here.
  await s.selectOption('[data-testid="receive-item-Basmati rice 5 kg"]', {
    label: 'Basmati rice 5 kg',
  });
  await s.fill('.receive-line input[type=date]', '2026-12-07');
  await shot(s, '08c-store-receive');
  await s.click('button:has-text("Add to stock")');
  await s.waitForTimeout(800);
  await s.click('aside nav >> text=Stock');
  await s.click('[data-testid="stock-Basmati rice 5 kg"]');
  await s.waitForSelector('[data-testid=item-detail] >> text=Stock in');
  await shot(s, '09-store-inventory');
  await s.click('button[role=tab]:has-text("Expiring")');
  await s.waitForSelector('[data-testid=expiring] >> text=Basmati rice 5 kg');
  await shot(s, '09b-store-expiring');
  await s.click('button[role=tab]:has-text("Count")');
  await s.fill('input[aria-label="Counted Basmati rice 5 kg"]', '6');
  await s.waitForSelector('text=difference -1');
  await shot(s, '09c-store-count');
  await s.click('button:has-text("Save count")');
  await s.waitForSelector('text=Stock now matches your count');
  await s.click('aside nav >> text=Today');
  await s.waitForSelector('text=Expiring in 3 days');
  await shot(s, '10-store-home');
  // Store pays with a receipt; the distributor confirms it
  const receipt = require('path').join(OUT, 'receipt.png');
  require('fs').writeFileSync(
    receipt,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );
  await s.click('aside nav >> text=Payments');
  await s.waitForSelector('[data-testid=total] >> text=₩126,000');
  await s.click('button:has-text("Send a payment")');
  await s.fill('label:has-text("Amount") input', '100000');
  await s.fill('label:has-text("Note") input', 'Bank transfer');
  await s.setInputFiles('input[type=file]', receipt);
  await s.click('[data-testid=send-payment] >> button:has-text("Send payment")');
  await s.waitForSelector('[data-testid=payment] >> text=Waiting for supplier');
  await shot(s, '16-store-payments');
  await d.click('aside nav >> text=Payments');
  await d.click('button:has-text("Check payment")');
  await d.click('button:has-text("Confirm received")');
  await d.waitForSelector('[data-testid=payment] >> text=Confirmed');
  await d.waitForSelector('[data-testid=total] >> text=₩26,000');
  await shot(d, '17-dist-payments');
  // Suppliers: the store's distributors and bakeries, each with its own page (decided 2026-12-07)
  await s.click('aside nav >> text="Suppliers"');
  await s.waitForSelector(`[data-testid=distributor]:has-text("${DIST}")`);
  await shot(s, '18-store-suppliers');
  await s.click('button:has-text("Sort")');
  await s.waitForSelector('[data-testid=distributor] .sort-btns');
  await s.click('button:has-text("Done")');
  await s.click(`[data-testid=distributor]:has-text("${DIST}")`);
  await s.waitForSelector('[data-testid="item-Basmati rice 5 kg"]');
  // Decided 2026-12-08 (owner): a star puts a product first and in the Starred filter.
  await s.click('button[aria-label="Star Basmati rice 5 kg"]');
  await s.waitForSelector('button:has-text("Starred (1)")');
  await shot(s, '19-store-distributor-order');
  await s.click('button[role=tab]:has-text("Invoices")');
  await s.click('[data-testid=invoice-row]');
  await s.waitForSelector('[data-testid=invoice] >> text=Balance due');
  await shot(s, '20-store-distributor-invoice');
  await s.click('button[role=tab]:has-text("Finance")');
  await s.waitForSelector('[data-testid=supplier-money] >> text=₩26,000');
  await shot(s, '21-store-distributor-money');
  // Decided 2026-12-08 (contractor parity): the supplier logs payments it received (PAY-9); the
  // store confirms one and says another is not right (PAY-11, PAY-12). The Money tab shows each
  // delivery's value and what is left, the history, and the settlement periods.
  {
    const login = await fetch(`${BASE}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `dina${stamp}@test.local`, password: 'Password123!' }),
    }).then((r) => r.json());
    const me = await fetch(`${BASE}/api/v1/me`, {
      headers: { authorization: `Bearer ${login.tokens.accessToken}` },
    }).then((r) => r.json());
    const distOrg = me.memberships.find((m) => m.organization.name === DIST).organization.id;
    const asDist = (method, path, body) =>
      fetch(`${BASE}/api/v1${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${login.tokens.accessToken}`,
          'x-organization-id': distOrg,
        },
        body: body ? JSON.stringify(body) : undefined,
      }).then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j)}`);
        return j;
      });
    const seoul = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
    const [y, m] = seoul.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const sum = await asDist('GET', '/finance/summary');
    const storeId = sum.contractors[0].contractor.id;
    const dels = await asDist(
      'GET',
      `/finance/deliveries?contractor_id=${storeId}&from=${seoul.slice(0, 8)}01&to=${last}`,
    );
    const del = dels.items.find((x) => x.remainingValue > 0);
    for (const [amount, note] of [
      [6000, 'Cash at the door'],
      [1000, 'Coins'],
    ])
      await asDist('POST', '/payments/logged', {
        contractorId: storeId,
        amount,
        paymentDate: seoul,
        note,
        allocations: [{ deliveryId: del.id, amount }],
      });
    await asDist('PUT', `/contractors/${storeId}/settlement-schedule`, {
      periods: [{ startDate: `${seoul.slice(0, 8)}01`, endDate: last, kind: 'month_end' }],
    });
  }
  await s.click('aside nav >> text=Payments');
  await s.waitForSelector('[data-testid=total] >> text=2 payments for you to confirm');
  await s.waitForSelector('[data-testid=please-confirm] >> text=Cash at the door');
  await shot(s, '21a-store-please-confirm');
  await s.click('[data-testid=please-confirm] >> button:has-text("Confirm ₩6,000")');
  await s.waitForSelector('text=Confirmed. Your balance is updated.');
  await s.click('[data-testid=please-confirm] >> button:has-text("Not right")');
  await s.fill('[data-testid=please-confirm] input', 'We paid in notes, not coins');
  await s.click('[data-testid=please-confirm] >> button:has-text("Send back")');
  await s.waitForSelector('[data-testid=payment]:has-text("Coins") >> text=You said not right');
  await s.waitForSelector('[data-testid=total] >> text=₩20,000');
  // A supplier row opens that supplier's Money tab.
  await s.click(`[data-testid=balance]:has-text("${DIST}")`);
  await s.waitForSelector('button[role=tab][aria-selected=true]:has-text("Finance")');
  await s.waitForSelector('[data-testid=period-cards] >> text=₩20,000');
  await s.waitForSelector('button[role=tab][aria-selected=true]:has-text("This period")');
  await s.waitForSelector('[data-testid=delivery-values] >> text=left to pay');
  await s.click('[data-testid=delivery-values] summary');
  await s.waitForSelector('[data-testid=delivery-values] >> text=Basmati rice 5 kg');
  await s.waitForSelector('[data-testid=settlement] >> text=Now');
  await shot(s, '21b-store-supplier-money');
  await s.click('button[role=tab]:has-text("History")');
  await s.waitForSelector('[data-testid=money-history] >> text=Payment, confirmed');
  await s.waitForSelector('[data-testid=money-history] >> text=Delivery');
  await shot(s, '21c-store-money-history');
  // Decided 2026-12-08 (owner): chat with the supplier, and documents both sides share.
  await s.click('button[role=tab]:has-text("Chat")');
  await s.fill('[data-testid=chat] textarea', 'Can you bring chickpeas on Friday?');
  await s.click('[data-testid=chat] button[aria-label="Send"]');
  await s.waitForSelector('[data-testid=message] >> text=Can you bring chickpeas on Friday?');
  await d.click('aside nav >> text=Stores');
  await d.waitForURL('**/app/customers');
  await d.waitForLoadState('networkidle');
  await d.click('.list-row:has-text("Itaewon Halal Mart")');
  // The store's page compiles on first use in dev; give it time.
  await d.waitForSelector('button[role=tab]:has-text("Chat")', { timeout: 90_000 });
  await d.click('button[role=tab]:has-text("Chat")');
  await d.waitForSelector('[data-testid=message] >> text=Can you bring chickpeas on Friday?');
  await d.fill('[data-testid=chat] textarea', 'Yes, 20 bags are ready.');
  await d.click('[data-testid=chat] button[aria-label="Send"]');
  await d.waitForSelector('[data-testid=message] >> text=Yes, 20 bags are ready.');
  await shot(d, '22a-dist-chat');
  // Decided 2026-12-15 (owner): the store's Store settings tab (once Terms) also connects a
  // Telegram group or channel for this store.
  await d.click('button[role=tab]:has-text("Store settings")');
  await d.waitForSelector('[data-testid=store-terms]');
  await d.waitForSelector('[data-testid=store-telegram]');
  await shot(d, '22a2-store-settings-tab');
  // The distributor shares its business registration.
  await d.click('button[role=tab]:has-text("Documents")');
  await d.click('[data-testid=my-documents] >> button:has-text("Add document")');
  await d.setInputFiles('[data-testid=my-documents] input[type=file]', {
    name: 'registration.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'),
  });
  await d.waitForSelector('[data-testid=my-documents] >> text=registration.pdf');
  await d.click('[data-testid=my-documents] >> button:has-text("Share document")');
  await d.waitForSelector('[data-testid=my-documents] [data-testid=document]');
  // The store sees it, and asks to change its own business details.
  await s.click('button[role=tab]:has-text("Documents")');
  await s.waitForSelector(
    '[data-testid=shared-docs] [data-testid=document] >> text=Business registration',
  );
  await s.click('[data-testid=buyer-details] >> button:has-text("Apply for a change")');
  await s.fill(
    '[data-testid=change-form] label:has-text("Business registration number") input',
    '220-81-12345',
  );
  await s.click('[data-testid=change-form] >> button:has-text("Send for approval")');
  await s.waitForSelector('[data-testid=pending-change] >> text=220-81-12345');
  await shot(s, '22-store-documents');
  // The distributor accepts; the store's details at this supplier change.
  await d.reload();
  await d.waitForSelector('[data-testid=pending-change] >> text=220-81-12345');
  await shot(d, '22b-dist-documents');
  await d.click('[data-testid=pending-change] >> button:has-text("Accept")');
  await d.waitForSelector('[data-testid=buyer-details] >> text=Accepted');
  await s.reload();
  await s.waitForSelector('[data-testid=buyer-details] dd:has-text("220-81-12345")');
  // Settings: no plan or ads; the Bakery app's account and store sections
  // Decided 2026-12-10 (SET-1 to SET-4, ORG-1): personal Settings from the sidebar; the store's
  // own sections under Organization management.
  await s.click('[data-testid=side-settings]');
  await s.waitForSelector('[data-testid=account] >> text=Change password');
  await s.waitForSelector('[data-testid=sign-out]');
  if (await s.locator('[data-testid=employee-access]').count())
    throw new Error('organization sections still in Settings');
  await shot(s, '23-store-settings');
  // Decided 2026-12-10 (SDD-1 to SDD-7): Forget is one tap; deleting everything is deep, takes
  // four steps with DELETE and the password, and can be restored for 30 days.
  {
    const login = await fetch(`${BASE}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `sam${stamp}@test.local`, password: 'Password123!' }),
    }).then((r) => r.json());
    const me = await fetch(`${BASE}/api/v1/me`, {
      headers: { authorization: `Bearer ${login.tokens.accessToken}` },
    }).then((r) => r.json());
    const storeOrg = me.memberships.find((m) => m.organization.name === 'Itaewon Halal Mart')
      .organization.id;
    for (const [key, value] of [
      ['reports.view', 'hour'],
      ['reports.view', 'hour'],
      ['stock.cover', '14'],
    ])
      await fetch(`${BASE}/api/v1/me/habits`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${login.tokens.accessToken}`,
          'x-organization-id': storeOrg,
        },
        body: JSON.stringify({ key, value }),
      });
    await s.reload();
    await s.click('[data-testid=smart-data-open]');
    await s.waitForSelector('[data-testid=smart-habits] >> text=Sales report view');
    if (await s.locator('[data-testid=smart-clear]').count()) throw new Error('one-tap clear');
    await s.click('[data-testid=smart-forget-stock\\.cover]');
    await s.waitForSelector('[data-testid=smart-deleted] >> text=Order enough for');
    await s.click('[data-testid=smart-restore-stock\\.cover]');
    await s.waitForSelector('[data-testid=smart-habits] >> text=Order enough for');
    await s.click('[data-testid=smart-manage] summary');
    await s.click('[data-testid=smart-delete-start]');
    await s.waitForSelector('[data-testid=smart-delete] >> text=Step 1 of 4');
    await s.click('[data-testid=smart-delete-next]');
    if (await s.locator('[data-testid=smart-delete-next]').isEnabled())
      throw new Error('continued without ticking I understand');
    await s.check('[data-testid=smart-delete-understand]');
    await s.click('[data-testid=smart-delete-next]');
    await s.fill('[data-testid=smart-delete-word]', 'DELETE');
    await s.fill('[data-testid=smart-delete-password]', 'wrong-password');
    await s.click('[data-testid=smart-delete-next]');
    await s.click('[data-testid=smart-delete-confirm]');
    await s.waitForSelector('[data-testid=smart-delete] >> text=incorrect');
    await s.fill('[data-testid=smart-delete-password]', 'Password123!');
    await s.click('[data-testid=smart-delete-next]');
    await shot(s, '23a-smart-delete-final');
    await s.click('[data-testid=smart-delete-confirm]');
    await s.waitForSelector('[data-testid=smart-delete-done]');
    await s.waitForSelector('[data-testid=smart-deleted] >> text=Sales report view');
    await shot(s, '23a-smart-recently-deleted');
    await s.click('[data-testid=smart-restore-all]');
    await s.waitForSelector('[data-testid=smart-habits] >> text=Sales report view');
  }
  await s.click('aside nav >> text=Organization management');
  await s.waitForSelector('[data-testid=org-name]');
  await s.waitForSelector('[data-testid=admins] >> text=Sam Store');
  await s.waitForSelector('[data-testid=employee-access]');
  await s.waitForSelector('[data-testid=who-works-shifts] >> text=Sam Store');
  await shot(s, '23b-store-organization');
  if (await s.locator('text=Offers from Haydar').count()) throw new Error('ads card still shown');
  // Dist warehouse went down to 43 (7 delivered)
  await d.click('aside nav >> text=Warehouse');
  await d.waitForSelector(
    '[data-testid="stock-Basmati rice 5 kg"] [data-testid=on-hand]:has-text("43")',
  );
  // Either side asks to correct a delivery; the other approves (decided 2026-12-07, owner).
  await s.click('aside nav >> text="Invoices"');
  await s.click('[data-testid=invoice-row]');
  await s.click('[data-testid=invoice] >> button:has-text("Ask for a correction")');
  await s.click('button[aria-label="Less Basmati rice 5 kg"]');
  await s.fill('[data-testid=ask-correction] textarea', 'One bag came torn');
  await s.click('[data-testid=ask-correction] >> button:has-text("Send to")');
  await s.waitForSelector('[data-testid=corrections-waiting] >> text=You asked');
  await shot(s, '23b-store-correction-asked');
  // Decided 2026-12-11 (owner): what waits for a decision is under Actions needed on Today.
  await d.click('aside nav >> text=Today');
  await d.click('[data-testid=actions-needed]');
  await d.waitForSelector(
    '[data-testid="action-deliveries.correction"] >> text=Itaewon Halal Mart',
  );
  await shot(d, '23b-dist-actions-needed');
  await d.click('aside nav >> text=Orders');
  await d.waitForSelector('[data-testid=corrections-waiting] >> text=One bag came torn');
  await shot(d, '23c-dist-correction-to-decide');
  await d.click('[data-testid=corrections-waiting] >> button:has-text("Approve")');
  await d.waitForSelector('[data-testid=corrections-waiting]', { state: 'detached' });
  await s.reload();
  await s.click('[data-testid=invoice-row]');
  await s.waitForSelector('[data-testid=invoice] >> text=₩108,000');
  // Decided 2026-12-10 (owner): after a correction, what did not come can be taken out of stock.
  await s.click('[data-testid=take-out-open]');
  const suggested = await s.inputValue('[data-testid="take-out-Basmati rice 5 kg"]');
  if (suggested !== '1') throw new Error(`take-out suggested ${suggested}, expected 1`);
  await shot(s, '23c-store-take-out');
  s.once('dialog', (dlg) => dlg.accept());
  await s.click('[data-testid=take-out-save]');
  await s.waitForSelector('[data-testid=take-out]', { state: 'detached' });
  await s.waitForSelector('[data-testid=stock-actions] >> text=In stock');
  // The distributor asks back; the store approves on Today.
  await d.goto(orderUrl);
  await d.click('[data-testid=order-page] >> button:has-text("Ask for a correction")');
  await d.click('button[aria-label="More Basmati rice 5 kg"]');
  await d.fill('[data-testid=ask-correction] textarea', 'The bag was fine, it was counted twice');
  await d.click('[data-testid=ask-correction] >> button:has-text("Send to")');
  await d.click('aside nav >> text=Orders');
  await d.waitForSelector('[data-testid=corrections-waiting] >> text=You asked');
  await s.click('aside nav >> text=Today');
  await s.waitForSelector('[data-testid=corrections-waiting] >> text=counted twice');
  await shot(s, '23d-store-correction-to-decide');
  await s.click('[data-testid=corrections-waiting] >> button:has-text("Approve")');
  await s.waitForSelector('[data-testid=corrections-waiting]', { state: 'detached' });
  // Admin gives a task to everyone
  await s.click('aside nav >> text=Tasks');
  await s.click('button:has-text("New task")');
  await s.fill('label:has-text("What needs doing") input', 'Clean the chiller');
  await s.click('[data-testid=new-task] >> button:has-text("Give task")');
  await s.waitForSelector('[data-testid=task] >> text=Clean the chiller');
  await s.waitForSelector('[data-testid=task] >> text=For everyone');
  await shot(s, '11a-tasks');
  // Workplace pages render
  for (const [label, file] of [
    ['Operation manuals', '11-manuals'],
    ['Shifts and hours', '11b-shifts'],
    ['Expenses', '12-expenses'],
    ['AI assistant keys', '13-ai-keys'],
    ['People', '14-staff'],
  ]) {
    await s.click(`aside nav >> text=${label}`);
    await s.waitForTimeout(700);
    await shot(s, file);
  }
  await s.click('aside nav >> text=AI assistant keys');
  await s.fill('label:has-text("Name") input', 'My assistant');
  await s.check('label:has-text("Stock") input');
  // A key that never stops working sends no end date (it was rejected before).
  await s.selectOption('label:has-text("Stops working after") select', '');
  await s.click('button:has-text("Create key")');
  await s.waitForSelector('text=Copy this key now');
  await shot(s, '15-ai-key');
  // Decided 2026-12-08: ChatGPT or Claude connects with one URL (MCP). The app finds the sign-in
  // metadata through the store app, registers itself, and sends the owner to the consent screen.
  const meta = await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`).then((r) =>
    r.json(),
  );
  if (!String(meta.resource).endsWith('/mcp')) throw new Error('no MCP resource metadata');
  const as = await fetch(`${BASE}/.well-known/oauth-authorization-server`).then((r) => r.json());
  const client = await fetch(as.registration_endpoint.replace(/^https?:\/\/[^/]+/, BASE), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [`${BASE}/e2e-callback`] }),
  }).then((r) => r.json());
  const crypto = require('crypto');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: `${BASE}/e2e-callback`,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'e2e-state',
    scope: 'read write',
  });
  await s.goto(`${BASE}/oauth/authorize?${q}`);
  await s.waitForSelector('[data-testid=consent] >> text=Connect Claude to HAYDAR');
  await s.check('[data-testid=consent-write]');
  await shot(s, '15b-consent');
  await s.click('[data-testid=consent-allow]');
  await s.waitForURL('**/e2e-callback?**');
  const back = new URL(s.url());
  if (back.searchParams.get('state') !== 'e2e-state') throw new Error('state lost');
  const tokens = await fetch(as.token_endpoint.replace(/^https?:\/\/[^/]+/, BASE), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: back.searchParams.get('code'),
      redirect_uri: `${BASE}/e2e-callback`,
      client_id: client.client_id,
      code_verifier: verifier,
    }),
  }).then((r) => r.json());
  const mcp = (body) =>
    fetch(`${BASE}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify(body),
    });
  const listed = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }).then((r) => r.json());
  const names = listed.result.tools.map((t) => t.name);
  if (!names.includes('create_product') || names.some((n) => /delete|remove/.test(n))) {
    throw new Error('unexpected tools: ' + names.join(','));
  }
  await s.goto(`${BASE}/app/ai-keys`);
  await s.waitForSelector('[data-testid=connected-app] >> text=Claude');
  await s.waitForSelector('[data-testid=connected-app] >> text=Read and write');
  await shot(s, '15c-connected-apps');
  s.once('dialog', (dlg) => void dlg.accept());
  await s.click('[data-testid=connected-app] >> button:has-text("Revoke")');
  await s.waitForSelector('[data-testid=connected-apps]', { state: 'detached' });
  const after = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  if (after.status !== 401) throw new Error('revoked connection still works: ' + after.status);
  await s.goto(`${BASE}/connect-ai`);
  await s.waitForSelector('[data-testid=connect-ai-guide]');
  await shot(s, '15d-connect-guide');
  // Decided 2026-12-07: the distributor's join link. A new store opens it, signs up, and its
  // request is sent without opening the link again; the distributor accepts it on Stores.
  // Decided 2026-12-15 (owner): the join link is in More → Store settings, not on Stores.
  await d.click('aside nav >> text=Store settings');
  await d.waitForURL('**/app/customers/settings');
  await d.waitForLoadState('networkidle');
  await d.click('[data-testid=join-link] >> button:has-text("Create join link")');
  const joinUrl = await d.inputValue('[data-testid=join-url]');
  await shot(d, '16-dist-join-link');
  const ctxN = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const n = await ctxN.newPage();
  n.on('pageerror', (e) => errors.push('new store: ' + e.message));
  await n.goto(joinUrl);
  await n.waitForSelector(`[data-testid=connect-supplier] >> text=${DIST}`);
  await shot(n, '17-connect-signed-out');
  await n.click('[data-testid=connect-signup]');
  await n.fill('label:has-text("Your name") input', 'Nora New');
  await n.fill('input[type=email]', `nora${stamp}@test.local`);
  await n.fill('input[type=password]', 'Password123!');
  await n.fill('label:has-text("Store name") input', 'Yongsan Halal Corner');
  await n.click('button:has-text("Create account")');
  await n.waitForSelector('[data-testid=connected] >> text=Sent.');
  await shot(n, '18-connect-done');
  await d.goto(`${BASE}/app/customers`);
  const req = d.locator('[data-testid=request]', { hasText: 'Yongsan Halal Corner' });
  await req.locator('button:has-text("Accept")').click();
  await d.waitForSelector('.list-row:has-text("Yongsan Halal Corner")');
  // The store that asked earlier is already connected.
  await s.goto(joinUrl);
  await s.click('[data-testid=connect]');
  await s.waitForSelector('[data-testid=connected] >> text=already orders');
  // An existing store account opens the link signed out: Sign in, then its request is sent.
  const reg = await fetch(`${BASE}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Omar Old',
      email: `omar${stamp}@test.local`,
      password: 'Password123!',
    }),
  }).then((r) => r.json());
  await fetch(`${BASE}/api/v1/organizations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${reg.tokens.accessToken}`,
    },
    body: JSON.stringify({ name: 'Hannam Halal Shop', type: 'contractor' }),
  });
  const ctxO = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const o = await ctxO.newPage();
  o.on('pageerror', (e) => errors.push('old store: ' + e.message));
  await o.goto(joinUrl);
  await o.click('[data-testid=connect-login]');
  await o.fill('input[type=email]', `omar${stamp}@test.local`);
  await o.fill('input[type=password]', 'Password123!');
  await o.click('form button:has-text("Sign in")');
  await o.waitForSelector('[data-testid=connected] >> text=Sent.');
  await d.reload();
  await d.waitForSelector('[data-testid=request]:has-text("Hannam Halal Shop")');
  // Decided 2026-12-10 (CAT-1 to CAT-9): the public catalog link. Anyone looks without an
  // account; ordering asks to sign in or sign up and comes back with the basket.
  await d.goto(`${BASE}/app/products`);
  await d.click('[data-testid=share-catalog-open]');
  await d.click('[data-testid=catalog-create]');
  await d.waitForSelector('[data-testid=catalog-url]');
  const catalogUrl = await d.inputValue('[data-testid=catalog-url]');
  await shot(d, '40-share-catalog');
  const ctxV = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const v = await ctxV.newPage();
  v.on('pageerror', (e) => errors.push('visitor: ' + e.message));
  await v.goto(catalogUrl);
  await v.waitForSelector('[data-testid=public-catalog] >> text=Basmati rice 5 kg');
  await v.waitForSelector(`h1:has-text("${DIST}")`);
  // CAT-7: a link card for chats; indexed only because this distributor is in the directory.
  const robots = await v.getAttribute('meta[name=robots]', 'content');
  if (robots !== 'index, follow') throw new Error(`listed distributor robots: ${robots}`);
  if (!(await v.getAttribute('meta[property="og:title"]', 'content'))?.includes(DIST))
    throw new Error('no link card title');
  await v.click('[data-testid=catalog-items] button:has-text("Add")');
  await shot(v, '41-public-catalog');
  await v.click('[data-testid=catalog-order]');
  await v.waitForSelector('[data-testid=catalog-sign-in]');
  await v.click('[data-testid=catalog-signup]');
  await v.fill('label:has-text("Your name") input', 'Mapo Owner');
  await v.fill('input[type=email]', `mapo${stamp}@test.local`);
  await v.fill('input[type=password]', 'Password123!');
  await v.fill('label:has-text("Store name") input', 'Mapo Mart');
  await v.click('button:has-text("Create account")');
  await v.waitForSelector('[data-testid=catalog-sent]');
  await shot(v, '42-catalog-request-sent');
  // A store already accepted continues on New order with the basket.
  await s.goto(catalogUrl);
  await s.waitForSelector('[data-testid=public-catalog] >> text=Basmati rice 5 kg');
  await s.click('[data-testid=catalog-items] button:has-text("Add")');
  await s.click('[data-testid=catalog-order]');
  await s.click('[data-testid=catalog-continue]');
  await s.waitForURL('**/app/distributors/**');
  await d.goto(`${BASE}/app/products`);
  await d.click('[data-testid=share-catalog-open]');
  await d.waitForSelector('[data-testid=catalog-stats] >> text=1 stores asked to buy');
  // Decided 2026-12-10 (PRM-1 to PRM-7): a store group, a promotion for it and for link
  // visitors; the store sees it at the top of the supplier page; the distributor sees results.
  const storeUrl = s.url();
  await d.goto(`${BASE}/app/customers/settings`);
  await d.waitForSelector('[data-testid=store-groups]', { timeout: 90000 });
  await d.fill('[data-testid=store-group-name]', 'Halal shops');
  await d.click('[data-testid=store-group-add]');
  await d.waitForSelector('[data-testid=store-group-store]');
  await d.check('[data-testid=store-group-store] >> nth=0');
  await d.click('[data-testid=store-group-save]');
  await d.waitForSelector('[data-testid=store-group] >> text=1 stores');
  await shot(d, '43-store-groups');
  // Decided 2026-12-15 (owner): the Stores tab filters by store group in its swipeable row.
  await d.goto(`${BASE}/app/customers`);
  await d.click('[data-testid=store-filter-group]:has-text("Halal shops")', { timeout: 90000 });
  await d.waitForSelector('[data-testid=store-row]');
  await shot(d, '43b-stores-by-group');
  await d.goto(`${BASE}/app/promotions`);
  await d.click('[data-testid=promotion-new]', { timeout: 90000 });
  await d.fill('[data-testid=promotion-form] input[name=title]', 'Rice week');
  await d.fill('[data-testid=promotion-search]', 'Basmati');
  await d.click('[data-testid=promotion-pick] >> text=Basmati rice 5 kg');
  await d.uncheck('label:has-text("All my stores") input');
  await d.check('[data-testid=promotion-group]');
  await d.check('label:has-text("Visitors of my catalog link") input');
  await d.click('[data-testid=promotion-save]');
  await d.waitForSelector('[data-testid=promotion] >> text=Rice week');
  await s.goto(storeUrl);
  await s.waitForSelector('[data-testid=promoted] >> text=Rice week', { timeout: 90000 });
  await s.click('[data-testid=promoted-add]');
  await shot(s, '44-promoted-for-store');
  await v.goto(catalogUrl);
  await v.waitForSelector('[data-testid=promoted] >> text=Rice week');
  await d.reload();
  await d.waitForSelector('[data-testid=promotion-results] >> text=1 stores saw it · 1 added');
  await shot(d, '45-promotion-results');
  // Decided 2026-12-10 (owner): who gets which notification, per type and role.
  await d.goto(`${BASE}/app/organization`);
  await d.click('[data-testid=ns-open]', { timeout: 90000 });
  await d.click('[data-testid="ns-order.placed"] >> button[aria-label="Employees: App"]');
  await d.click('[data-testid="ns-order.placed"] >> button[aria-label="Admins: Telegram"]');
  await d.click('[data-testid=ns-save]');
  await d.waitForSelector('[data-testid=notification-settings] >> text=Saved');
  await d.reload();
  await d.waitForSelector(
    '[data-testid="ns-order.placed"] >> button[aria-label="Employees: App"][aria-pressed=true]',
  );
  await shot(d, '46-dist-notification-settings');
  // Decided 2026-12-10 (owner): the distributor asks its stores to pay and reminds them.
  await d.goto(`${BASE}/app/payments`);
  await d.click('[data-testid=pr-open]', { timeout: 90000 });
  await d.waitForSelector('[data-testid=pr-store]');
  await d.click('[data-testid=pr-default-save]');
  await d.waitForSelector('[data-testid=payment-requests] >> .notice.ok');
  await d.waitForSelector('[data-testid=pr-store] >> text=reminds every Mon at 10:00');
  await shot(d, '47-dist-payment-requests');
  // Decided 2026-12-10 (owner): order prompts and auto-confirm; a store's standing orders.
  await d.goto(`${BASE}/app/orders`);
  await d.click('[data-testid=oa-open]', { timeout: 90000 });
  await d.waitForSelector('[data-testid=oa-store]');
  await d.click('[data-testid=oa-prompt-save]');
  await d.waitForSelector('[data-testid=order-automation] >> .notice.ok');
  await shot(d, '48-dist-order-automation');
  await s.goto(`${BASE}/app/order/standing`);
  await s.waitForSelector('[data-testid=standing]', { timeout: 90000 });
  await shot(s, '49-store-standing-orders');
  // Decided 2026-12-10 (owner): owner actions sit behind ⋯; employees get work roles.
  await d.goto(`${BASE}/app/organization`);
  await d.waitForSelector('[data-testid=admins]', { timeout: 90000 });
  const more = d.locator('[data-testid=admin-more]').first();
  if (await more.count()) {
    await more.click();
    await d.waitForSelector('[data-testid=transfer-owner]');
    await shot(d, '50-dist-admin-more');
    await d.keyboard.press('Escape');
  }
  await d.goto(`${BASE}/app/staff`);
  await d.click('[data-testid=work-roles] >> nth=-1 >> [data-testid=job-driver]', {
    timeout: 90000,
  });
  await d.waitForSelector('[data-testid=job-driver][aria-pressed=true]');
  await shot(d, '51-dist-work-roles');
  // Decided 2026-12-11 (owner): no Telegram yet → a pop-up on Today offers to connect it.
  // This server has no store bot, so the status is stubbed as available and not connected.
  await d.route('**/api/v1/me/telegram/store', (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({
          json: {
            available: true,
            connected: false,
            username: null,
            botUsername: 'Haydar_store_bot',
          },
        })
      : r.continue(),
  );
  await d.setViewportSize({ width: 390, height: 844 });
  await d.goto(`${BASE}/app`);
  await d.waitForSelector('[data-testid=telegram-prompt]', { timeout: 90000 });
  await d.screenshot({ path: `${OUT}/52-telegram-prompt-phone.png` });
  await d.setViewportSize({ width: 1280, height: 860 });
  await d.screenshot({ path: `${OUT}/52b-telegram-prompt.png` });
  await d.click('[data-testid=telegram-prompt-later]');
  await d.waitForSelector('[data-testid=telegram-prompt]', { state: 'detached' });
  await d.reload();
  await d.waitForSelector('h1:has-text("Today")');
  await d.waitForTimeout(1500);
  if (await d.locator('[data-testid=telegram-prompt]').count())
    throw new Error('Telegram pop-up came back after Not now');
  await d.unroute('**/api/v1/me/telegram/store');
  await ctxV.close();
  console.log('OK', errors);
  await browser.close();
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
