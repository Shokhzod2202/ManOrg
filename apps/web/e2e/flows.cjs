// Browser checks against a running web app (pnpm dev) with demo data (node scripts/demo-data.mjs).
// Uses the preinstalled Playwright; screenshots go to SHOTS_DIR (default: the temp folder).
const { chromium } = require('playwright');
const { signIn } = require('./sign-in.cjs');
const OUT = process.env.SHOTS_DIR ?? require('node:os').tmpdir();
const W0 = process.env.WEB_URL;
const W = W0 ?? 'http://localhost:3000';
const log = (...a) => console.log(...a);
async function as(b, email, vp = { width: 1280, height: 900 }) {
  const page = await (await b.newContext({ viewport: vp })).newPage();
  page.on('response', (r) => {
    if (r.url().includes('/api/v1') && r.status() >= 400)
      log('  API', r.status(), r.request().method(), r.url().split('/api/v1')[1]);
  });
  await signIn(page, W, email);
  return page;
}
// Decided 2026-11-30: confirmations are shown inside the page, not as browser pop-ups.
async function confirmInPage(page) {
  await page.locator('.confirm-box button:not(.ghost)').click();
  await page.locator('.confirm-box').waitFor({ state: 'detached' });
}
// Opens the ⋯ menu on a member's row, picks the action and confirms it.
async function rowAction(page, rowText, action) {
  const row = page.locator('section:has(h2:has-text("Members")) tr', { hasText: rowText }).first();
  await row.locator('.more-btn').click();
  await row.locator(`.more-list button:has-text("${action}")`).click();
  await confirmInPage(page);
}

(async () => {
  const b = await chromium.launch();
  // 1. Admin records City Cafe's delivery and completes it.
  const admin = await as(b, 'admin@sunrise.test');
  await admin.goto(`${W}/app/deliveries`);
  await admin.waitForTimeout(1500);
  // Any contractor whose delivery is still open; the check can be re-run on the same data.
  const LOGINS = {
    'City Cafe': 'admin@citycafe.test',
    'Green Deli': 'admin@greendeli.test',
    'Hotel Lumi': 'admin@lumi.test',
    'Mart 24': 'admin@mart24.test',
  };
  let picked = null;
  for (const name of Object.keys(LOGINS)) {
    // The contractor list, not the "Waiting for an answer" strip (decided 2026-11-29).
    const button = admin.locator(`button.row.between:not(.link-row):has-text("${name}")`);
    if (!(await button.count())) continue;
    await button.first().click();
    await admin.waitForTimeout(1200);
    if (await admin.locator('button:has-text("Delivery completed")').count()) {
      picked = name;
      break;
    }
  }
  if (!picked) throw new Error('No open delivery left: run the demo data script again.');
  log('1 recording delivery for', picked);
  const first = admin.locator('input[aria-label$="delivered"]').first();
  const v = Number(await first.inputValue());
  await first.fill(String(v + 2));
  await admin.click('button:has-text("Delivery completed")');
  await admin.waitForSelector('.card >> text=Waiting for store', { timeout: 8000 });
  log('1 delivery completed; difference shown:', await admin.locator('.flag').first().innerText());
  await admin.screenshot({
    path: require('node:path').join(OUT, 'flow-delivery.png'),
    fullPage: true,
  });
  // 2. City Cafe confirms.
  const cafe = await as(b, LOGINS[picked], { width: 390, height: 844 });
  await cafe.goto(`${W}/app/deliveries`);
  await cafe.waitForSelector('text=Confirm delivery');
  await cafe.locator('text=Confirm delivery').first().click();
  await cafe.waitForSelector('text=Confirmed');
  log('2 contractor confirmed');
  await cafe.screenshot({
    path: require('node:path').join(OUT, 'flow-cafe-confirmed.png'),
    fullPage: true,
  });
  // 2b. Decided 2026-11-28. After confirming, the contractor still reports something wrong; the
  // bakery approves. Then the bakery asks to correct it back; the contractor approves.
  const dayIso = await admin.locator('input[aria-label="Delivery date"]').inputValue();
  const dayLabel = new Date(`${dayIso}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const cafeCard = cafe.locator('section.card', { hasText: dayLabel }).first();
  await cafeCard.locator('button:has-text("Something is wrong")').click();
  const cafeQty = cafeCard.locator('input[aria-label$="delivered"]').first();
  const deliveredBefore = Number(await cafeQty.inputValue());
  await cafeQty.fill(String(Math.max(0, deliveredBefore - 1)));
  await cafeCard.locator('textarea').fill('One was missing.');
  await cafeCard.locator('button:has-text("Send to the bakery")').click();
  await cafeCard.locator('[data-testid=pending-change]:has-text("waiting")').waitFor();
  // The page opens on the next delivery due; this one is done, so open its day.
  await admin.goto(`${W}/app/deliveries?date=${dayIso}`);
  await admin.locator(`button.row.between:not(.link-row):has-text("${picked}")`).first().click();
  const askBox = admin.locator('[data-testid=pending-change]:has-text("asks for a correction")');
  await askBox.waitFor({ timeout: 10000 });
  await askBox.locator('button:has-text("Approve")').click();
  await askBox.waitFor({ state: 'detached', timeout: 10000 });
  await admin.locator('button:has-text("Ask for a correction")').click();
  const fixQty = admin.locator('.change-box input[aria-label$="delivered"]').first();
  await fixQty.fill(String(deliveredBefore));
  // Decided 2026-11-29: a product that was not on the delivery is added to the correction.
  const addPick = admin.locator('.change-box select[aria-label^="Add a product that is not"]');
  await addPick.locator('option').nth(1).waitFor({ state: 'attached' });
  const addedName = (await addPick.locator('option').nth(1).innerText()).trim();
  await addPick.selectOption({ index: 1 });
  await admin
    .locator('[data-testid=extra-product] input[aria-label$="delivered"]')
    .first()
    .fill('2');
  await admin.locator('.change-box textarea').fill('Recounted: all were there.');
  await admin.locator('.change-box button:has-text("Send to")').click();
  await admin.locator('[data-testid=pending-change]:has-text("waiting")').waitFor();
  await cafe.reload();
  const backBox = cafe
    .locator('section.card', { hasText: dayLabel })
    .first()
    .locator('[data-testid=pending-change]:has-text("asks for a correction")');
  await backBox.waitFor({ timeout: 10000 });
  const addedShown = (await backBox.innerText()).includes(addedName);
  await backBox.locator('button:has-text("Approve")').click();
  await backBox.waitFor({ state: 'detached', timeout: 10000 });
  const addedLine = await cafe
    .locator('section.card', { hasText: dayLabel })
    .first()
    .locator('tr', { hasText: addedName })
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  log(
    '2b correction after confirming: contractor asked, bakery approved; bakery asked, contractor approved',
    '| product not on the delivery added:',
    addedName,
    addedShown,
    addedLine,
  );
  if (!addedShown || !addedLine) throw new Error('Adding a product to a correction failed');
  // 3. Admin creates a task for Mina.
  await admin.goto(`${W}/app/tasks`);
  await admin.click('button:has-text("New task")');
  await admin.fill('label:has-text("Title") input', 'Wipe the oven doors');
  const opts = await admin.locator('fieldset.who label').allInnerTexts();
  await admin.check('fieldset.who label:has-text("Mina Park") input');
  await admin.click('button:has-text("Create task")');
  await admin.waitForSelector('h2:has-text("Wipe the oven doors")');
  log('3 task created; assignee options:', opts.join(', '));
  // 4. Mina finishes it with the camera.
  const mina = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await mina.goto(`${W}/app/tasks`);
  await mina.waitForSelector('text=Take photo and finish');
  const capture = await mina.locator('input[type=file]').first().getAttribute('capture');
  const [chooser] = await Promise.all([
    mina.waitForEvent('filechooser'),
    mina.click('button:has-text("Take photo and finish")'),
  ]);
  await chooser.setFiles(require('node:path').join(__dirname, '../public/logo.png'));
  await mina.waitForTimeout(2500);
  await mina.click('[role=tab]:has-text("Done")');
  await mina.waitForSelector('img.photo', { timeout: 8000 });
  log('4 task done with photo; input capture =', capture);
  await mina.screenshot({
    path: require('node:path').join(OUT, 'flow-task-done.png'),
    fullPage: true,
  });
  // 5. A contractor with an open order asks to add a product; Mina accepts the addition.
  let lumi = null;
  let other = null;
  for (const name of Object.keys(LOGINS)) {
    if (name === picked) continue;
    const p = await as(b, LOGINS[name], { width: 390, height: 844 });
    // Decided 2026-11-30: a contractor's orders are on Orders; the app opens on Today.
    await p.goto(`${W}/app/orders`);
    await p.waitForTimeout(1500);
    if (await p.locator('button:has-text("Request a change")').count()) {
      lumi = p;
      other = name;
      break;
    }
    await p.context().close();
  }
  if (!lumi) throw new Error('No contractor has an open order: run the demo data script again.');
  await lumi.locator('button:has-text("Request a change")').first().click();
  const addSelect = lumi.locator('select[aria-label="Add a product…"]');
  const options = await addSelect.locator('option').allInnerTexts();
  let asked5 = options[1];
  if (asked5) await addSelect.selectOption({ label: asked5 });
  else {
    // Every product is already on the order: ask for one more of the first instead (also an
    // addition staff can accept).
    const qty5 = lumi.locator('input.qty').first();
    const now5 = Number(await qty5.inputValue());
    await qty5.fill(String(now5 + 1));
    asked5 = `one more (${now5} -> ${now5 + 1})`;
  }
  await lumi.click('button:has-text("Send request")');
  await lumi.waitForSelector('text=Change waiting');
  log('5a', other, 'asked to add', asked5);
  await mina.goto(`${W}/app/orders`);
  await mina.waitForSelector('text=Order changes waiting');
  const before = await mina.locator('button:has-text("Accept")').count();
  await mina.locator('button:has-text("Accept")').first().click();
  await mina.waitForTimeout(1500);
  log(
    '5b employee accepted an addition:',
    before,
    '->',
    await mina.locator('button:has-text("Accept")').count(),
    'accept buttons; admin-only waiting:',
    await mina.locator('text=Waiting for an admin').count(),
  );
  // 6. Green Deli places an order.
  const deli = await as(b, 'admin@greendeli.test', { width: 390, height: 844 });
  await deli.goto(`${W}/app/orders/new`);
  await deli.waitForSelector('input[aria-label="Bagel quantity"]');
  if (await deli.locator('text=Yes, today').count()) await deli.click('text=No, tomorrow');
  await deli.fill('input[aria-label="Bagel quantity"]', '12');
  await deli.fill('input[aria-label="Scone quantity"]', '6');
  // One order per contractor per day: try the following days until one is free.
  for (let days = 3; ; days += 1) {
    if (days > 400) throw new Error('No free delivery date found');
    await deli.fill(
      'input[type=date]',
      new Date(Date.now() + days * 86400000).toISOString().slice(0, 10),
    );
    await deli.click('button:has-text("Place order")');
    const placed = await deli.waitForURL('**/app/orders', { timeout: 4000 }).then(
      () => true,
      () => false,
    );
    if (placed) break;
  }
  await deli.waitForTimeout(1500);
  log('6 order placed:', (await deli.locator('section.card h2').allInnerTexts()).join(' | '));
  await deli.screenshot({
    path: require('node:path').join(OUT, 'flow-deli-orders.png'),
    fullPage: true,
  });
  // 7. A visitor lands on the landing page (ACC-1); signed-in tokens never reach page scripts.
  const visitor = await (await b.newContext()).newPage();
  await visitor.goto(W);
  await visitor.waitForSelector('text=Create account');
  log('7 visitor sees landing page:', await visitor.locator('h1').innerText());
  const exposed = await admin.evaluate(() => ({
    cookie: document.cookie.includes('manorg_rt'),
    stored: Object.keys(localStorage).filter((k) => k.includes('token')),
  }));
  const cookies = await admin.context().cookies();
  const rt = cookies.find((c) => c.name === 'manorg_rt');
  log(
    '7 refresh cookie httpOnly:',
    rt?.httpOnly,
    'sameSite:',
    rt?.sameSite,
    '| visible to scripts:',
    exposed.cookie,
    '| tokens in storage:',
    exposed.stored.length,
  );
  if (!rt?.httpOnly || exposed.cookie || exposed.stored.length)
    throw new Error('Session token exposed to page scripts');

  // 8. Orders: Mine for an employee (TOD-5), By day with production totals for the admin (ORD-4).
  await mina.goto(`${W}/app/orders`);
  await mina.click('[role=tab]:has-text("Mine")');
  await mina.waitForTimeout(1500);
  const mineCount = await mina.locator('.tile').count();
  await mina.click('[role=tab]:has-text("All")');
  await mina.waitForTimeout(1500);
  log('8 Mine shows', mineCount, 'products; All shows', await mina.locator('.tile').count());
  // Decided 2026-12-03: a delivery date beside "Due next" shows that day in the same board.
  await admin.goto(`${W}/app/orders`);
  const dueDay8 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  await admin.fill('input[aria-label="Delivery date"]', dueDay8);
  const dayShown8 = await admin
    .locator('.tabs[aria-label="View"]')
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  const dueNextOff8 = await admin.getAttribute('.date-bar .pchip', 'aria-pressed');
  await admin.click('.date-bar .pchip');
  log('8 chosen day shows the board:', dayShown8, '| Due next off then:', dueNextOff8 === 'false');
  if (!dayShown8 || dueNextOff8 !== 'false') throw new Error('Orders date failed');

  // 9. Admin adds a missing punch for Joon yesterday, then corrects it (SHF-4).
  await admin.goto(`${W}/app/shifts`);
  await admin.selectOption('#punch-editor select[aria-label="Employee"]', { label: 'Joon Kim' });
  const yesterday = new Date(Date.now() + 9 * 3600000 - 86400000).toISOString().slice(0, 10);
  await admin.fill('#punch-editor input[aria-label="Shift date"]', yesterday);
  await admin.waitForTimeout(1500);
  if (!(await admin.locator('#punch-editor input[aria-label="Start time"]').count())) {
    await admin.selectOption('#punch-editor select[aria-label="Punch type"]', 'start');
    await admin.fill('#punch-editor input[aria-label="Punch time"]', `${yesterday}T06:05`);
    await admin.click('#punch-editor button:has-text("Add")');
    await admin.waitForSelector('text=Punch added.');
  }
  const startInput = admin.locator('#punch-editor input[aria-label="Start time"]').first();
  const was = await startInput.inputValue();
  const earlier = new Date(Date.parse(`${was}:00Z`) - 60_000).toISOString().slice(0, 16);
  await startInput.fill(earlier);
  await admin.click('#punch-editor button:has-text("Save")');
  await admin.waitForSelector('text=Punch corrected.');
  log('9 punch added and corrected from', was, 'to', earlier);

  // 10. Mina builds her own team (OUT-4, OUT-5).
  await mina.goto(`${W}/app/output`);
  await mina.click('button:has-text("New team")');
  await mina.fill('label:has-text("Team name") input', `Pair ${Date.now() % 1000}`);
  await mina.locator('.chip input[type=checkbox]').first().check();
  await mina.click('button:has-text("Save team")');
  await mina.waitForTimeout(1500);
  log(
    '10 Mina teams now:',
    (await mina.locator('section:has(h2:has-text("My teams")) b').allInnerTexts()).join(', '),
  );

  // 10b. The admin switches an Employee access area on and off again (saved on the server).
  // Decided 2026-12-10 (ORG-9): Employee access is under Organization management.
  await admin.goto(`${W}/app/organization`);
  const area = admin
    .locator('section:has(h2:has-text("Employee access")) input[role=switch]')
    .nth(2);
  await area.waitFor();
  const switchWas = await area.isChecked();
  await area.click();
  await admin.waitForTimeout(1200);
  await admin.reload();
  const area2 = admin
    .locator('section:has(h2:has-text("Employee access")) input[role=switch]')
    .nth(2);
  await area2.waitFor();
  const saved = await area2.isChecked();
  await area2.click();
  await admin.waitForTimeout(1200);
  log('10b Employee access switch saved:', saved !== switchWas);
  if (saved === switchWas) throw new Error('Employee access switch did not save');

  // 11. Signing out ends the session on the server too: the old refresh token is refused.
  // Decided 2026-12-10 (SET-4): Sign out is in Settings → Account, with a confirm step.
  await admin.goto(`${W}/app/settings`);
  const oldToken = (await admin.context().cookies()).find((c) => c.name === 'manorg_rt')?.value;
  await admin.click('[data-testid=sign-out]');
  await admin.click('.confirm-box button:has-text("Confirm")');
  await admin.waitForURL(`${W}/`);
  const cookieGone = !(await admin.context().cookies()).some(
    (c) => c.name === 'manorg_rt' && c.value,
  );
  const replay = await fetch(
    `${process.env.API_URL ?? 'http://localhost:3001'}/api/v1/auth/refresh`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldToken }),
    },
  );
  log('11 after sign-out: cookie removed', cookieGone, '| old token replayed ->', replay.status);
  if (!cookieGone || replay.status !== 401) throw new Error('Session still alive after sign-out');
  // 12. Inside the phone app (simulated bridge): sign-in hands the app its own working session.
  const phoneCtx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await phoneCtx.addInitScript(() => {
    window.__phone = [];
    window.ReactNativeWebView = { postMessage: (m) => window.__phone.push(JSON.parse(m)) };
  });
  const phone = await phoneCtx.newPage();
  await signIn(phone, W, 'mina@sunrise.test');
  await phone.waitForFunction(() => window.__phone.some((m) => m.type === 'session'), null, {
    timeout: 15000,
  });
  const handed = (await phone.evaluate(() => window.__phone)).find((m) => m.type === 'session');
  const deviceRefresh = await fetch(
    `${process.env.API_URL ?? 'http://localhost:3001'}/api/v1/auth/refresh`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: handed.refreshToken }),
    },
  );
  log(
    '12 phone app got a session for org',
    Boolean(handed.orgId),
    '| it refreshes:',
    deviceRefresh.status,
  );
  if (deviceRefresh.status !== 200) throw new Error('Device session does not work');
  await phone.goto(`${W}/app/settings`);
  await phone.click('[data-testid=sign-out]');
  await phone.click('.confirm-box button:has-text("Confirm")');
  await phone.waitForFunction(() => window.__phone.some((m) => m.type === 'signed-out'));
  log('12 phone app told about sign-out');

  // 13. The admin sets the bakery location; the employee sees the arrival reminder switch.
  const boss = await as(b, 'admin@sunrise.test');
  await boss.goto(`${W}/app/organization`);
  await boss.waitForSelector('h2:has-text("Bakery location")');
  await boss.fill('label:has-text("Latitude") input', '37.566500');
  await boss.fill('label:has-text("Longitude") input', '126.978000');
  await boss.click('button:has-text("Save location")');
  await boss.waitForSelector('text=Saved.');
  const sw = boss
    .locator('section:has(h2:has-text("Bakery location"))')
    .getByRole('switch', { name: 'Arrival reminder on' });
  if (!(await sw.isChecked())) await sw.click();
  await boss.waitForTimeout(1000);
  log('13 arrival reminder on:', await sw.isChecked());
  await mina.goto(`${W}/app/settings`);
  await mina.waitForSelector('h2:has-text("Arrival reminder")');
  log(
    '13 employee switch shown, on by default:',
    await mina
      .locator('section:has(h2:has-text("Arrival reminder")) input[role=switch]')
      .isChecked(),
  );

  // 14. The AI bot (only when a model is configured): preview first, applied on Confirm.
  await boss.goto(`${W}/app/bot`);
  await boss.waitForSelector('h1:has-text("Bot")');
  if (await boss.locator('textarea[aria-label="Message"]').count()) {
    await boss.fill('textarea[aria-label="Message"]', 'Add ingredient rye flour, 1500 won, 20 kg');
    await boss.click('button:has-text("Send")');
    await boss.waitForSelector('.proposal', { timeout: 30000 });
    await boss.click('.proposal >> nth=-1 >> button:has-text("Confirm")');
    await boss.waitForSelector('.proposal >> nth=-1 >> text=Applied');
    log('14 bot proposal confirmed and applied');
  } else {
    log('14 bot not configured on this server (skipped)');
  }

  // 15. Money (F-001): the contractor confirms a payment with proof; the admin approves and
  // allocates it oldest first; the outstanding balance drops by that amount.
  const contractorPage = await as(b, LOGINS[picked]);
  await contractorPage.goto(`${W}/app/finance`);
  await contractorPage.waitForSelector('text=Outstanding now');
  await contractorPage.click('[role=tab]:has-text("Payments")');
  await contractorPage.waitForSelector('text=Confirm a payment');
  const owedText = await contractorPage.locator('p:has-text("Outstanding now") b').innerText();
  const owed = Number(owedText.replace(/[^0-9]/g, ''));
  const paying = Math.min(1000, owed);
  if (paying > 0) {
    await contractorPage.fill('label:has-text("Amount paid") input', String(paying));
    await contractorPage.setInputFiles(
      'input[type=file]',
      require('node:path').join(__dirname, '../public/logo.png'),
    );
    await contractorPage.click('button:has-text("Send to the bakery")');
    await contractorPage.waitForSelector('text=Waiting for review');
    await boss.goto(`${W}/app/finance`);
    await boss.click('[role=tab]:has-text("Payments")');
    await boss.waitForSelector('button:has-text("Review")');
    await boss.locator('button:has-text("Review")').first().click();
    await boss.waitForSelector('text=Allocated');
    await boss.fill('label:has-text("Approved amount") input', String(paying));
    await boss.click('button:has-text("Oldest first")');
    await boss.click('form button:has-text("Approve")');
    await boss.waitForTimeout(1500);
    await contractorPage.reload();
    await contractorPage.click('[role=tab]:has-text("Payments")');
    await contractorPage.waitForSelector('text=Approved');
    const after = Number(
      (await contractorPage.locator('p:has-text("Outstanding now") b').innerText()).replace(
        /[^0-9]/g,
        '',
      ),
    );
    log('15 payment of', paying, 'approved; outstanding', owed, '->', after);
    if (after !== owed - paying)
      throw new Error('Outstanding did not drop by the approved payment');
  } else {
    log('15 nothing outstanding (skipped)');
  }
  // The admin fills a default settlement schedule for that contractor.
  await boss.goto(`${W}/app/finance`);
  await boss.click('[role=tab]:has-text("Settlement")');
  await boss.selectOption('select[aria-label="Contractor"]', { label: picked });
  await boss.waitForSelector('text=Fill 1–15 and 16–end');
  await boss.click('button:has-text("Fill 1–15 and 16–end")');
  await boss.click('button:has-text("Save schedule")');
  const scheduleSaved = await boss
    .waitForSelector('text=Saved. Closed periods are unchanged.', { timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  log('15 settlement schedule saved:', scheduleSaved);
  if (!scheduleSaved) throw new Error('Settlement schedule did not save');

  // 16. Phase 3 repeating task: the admin makes a daily task for Mina; today's task appears at once.
  const rule = `Sweep the flour room ${Date.now() % 100000}`;
  await boss.goto(`${W}/app/tasks`);
  await boss.click('button:has-text("New task")');
  await boss.fill('label:has-text("Title") input', rule);
  await boss.check('fieldset.who label:has-text("Mina Park") input');
  await boss.selectOption('label:has-text("Repeat") select', 'daily');
  await boss.click('button:has-text("Start repeating task")');
  await boss.click('[role=tab]:has-text("Repeating")');
  await boss.waitForSelector(`h2:has-text("${rule}")`);
  const ruleText = await boss.locator('section', { hasText: rule }).first().innerText();
  await mina.goto(`${W}/app/tasks`);
  await mina.waitForSelector(`h2:has-text("${rule}")`);
  const badge = await mina.locator('h2', { hasText: rule }).locator('.pill').innerText();
  log(
    '16 repeating task:',
    ruleText.split('\n').slice(1, 2).join(' '),
    '| Mina sees it, badge:',
    badge,
  );
  if (!/Every day/.test(ruleText) || badge !== 'Repeats')
    throw new Error('Repeating task not shown');

  // 17. Phase 3 languages: Mina switches to Korean in Settings; it stays after a reload because it
  // is saved to her account, and she switches back to English.
  await mina.goto(`${W}/app/settings`);
  await mina.selectOption('select[aria-label="Language"]', 'ko');
  await mina.waitForSelector('h1:has-text("설정")');
  await mina.reload();
  await mina.waitForSelector('h1:has-text("설정")', { timeout: 10000 });
  await mina.goto(`${W}/app`);
  const tab = await mina.locator('nav.tabbar a').first().innerText();
  await mina.screenshot({ path: require('node:path').join(OUT, 'flow-korean-home.png') });
  await mina.goto(`${W}/app/settings`);
  await mina.selectOption('select[aria-label="언어"]', 'en');
  await mina.waitForSelector('h1:has-text("Settings")');
  log('17 Korean kept after reload; first tab reads', JSON.stringify(tab), '| back to English');

  // 18. Fixes of 2026-11-24. A task for everyone; a product with only a name, minutes and price;
  // the logo goes home; sign-up asks for the password twice and can show it; an admin creates a
  // second organization from Settings and switches between them.
  const everyone = `Tidy the store room ${Date.now() % 100000}`;
  await boss.goto(`${W}/app/tasks`);
  await boss.click('button:has-text("New task")');
  await boss.fill('label:has-text("Title") input', everyone);
  await boss.check('fieldset.who label:has-text("Everyone") input');
  await boss.click('button:has-text("Create task")');
  await mina.goto(`${W}/app/tasks`);
  await mina.waitForSelector(`h2:has-text("${everyone}")`);
  const forText = await mina.locator('section', { hasText: everyone }).first().innerText();
  if (!forText.includes('For everyone')) throw new Error('Task for everyone not shown as such');
  const plain = `Plain bun ${Date.now() % 100000}`;
  await boss.goto(`${W}/app/products`);
  await boss.click('button:has-text("New product")');
  await boss.fill('form label:has-text("Name") input', plain);
  await boss.fill('label:has-text("Price per piece") input', '1700');
  await boss.click('button:has-text("Add product")');
  await boss.waitForSelector(`text=${plain}`);
  await boss.goto(`${W}/app/settings`);
  await boss.click('nav.side a.brand');
  await boss.waitForURL(`${W}/app`);
  log(
    '18 task for everyone seen by Mina; product added with name, minutes and price; logo goes home',
  );
  const newcomer = await b.newPage({ viewport: { width: 390, height: 844 } });
  const email = `owner${Date.now()}@example.test`;
  await newcomer.goto(`${W}/register`);
  const newcomerName = `Second Owner ${Date.now() % 1000000}`;
  await newcomer.fill('label:has-text("Your name") input', newcomerName);
  await newcomer.fill('input[type=email]', email);
  const pw = newcomer.locator('.password input');
  await pw.nth(0).fill('Password123!');
  await pw.nth(1).fill('Password123?');
  const blocked = await newcomer.locator('button:has-text("Create account")').isDisabled();
  await newcomer.click('.password button[aria-label="Show password"] >> nth=0');
  const shown = await pw.nth(0).getAttribute('type');
  await pw.nth(1).fill('Password123!');
  await newcomer.click('button:has-text("Create account")');
  await newcomer.waitForURL('**/start');
  await newcomer.click('[role=tab]:has-text("Create an organization")');
  await newcomer.fill(
    'label:has-text("Organization name") input',
    `First Org ${Date.now() % 1000}`,
  );
  await newcomer.click('form button.btn.big');
  await newcomer.waitForURL('**/app');
  await newcomer.goto(`${W}/app/settings`);
  await newcomer.click('button:has-text("Create a new organization")');
  const second = `Second Org ${Date.now() % 1000}`;
  await newcomer.fill('form label:has-text("Organization name") input', second);
  await newcomer.click('form button:has-text("Create")');
  await newcomer.waitForURL('**/app');
  await newcomer.waitForSelector(`.brand-top:has-text("${second}")`);
  await newcomer.goto(`${W}/app/settings`);
  await newcomer.waitForSelector('h2:has-text("Your organizations")');
  await newcomer.waitForSelector('button:has-text("Switch")', { timeout: 10000 });
  const orgs = await newcomer.locator('button:has-text("Switch")').count();
  log(
    '18 sign-up: mismatch blocks =',
    blocked,
    '| eye shows type =',
    shown,
    '| second organization open, others to switch to:',
    orgs,
  );
  if (!blocked || shown !== 'text' || orgs < 1)
    throw new Error('Sign-up or second organization failed');

  // 19. Fixes of 2026-11-25. The new owner applies to Sunrise as an employee; the admin approves
  // on People and the person shows in Members at once, without reloading the page. Then the owner
  // manages their account: a picture, and a new password that keeps this device signed in.
  await newcomer.goto(`${W}/app/settings`);
  await newcomer.click('button:has-text("Join another organization")');
  await newcomer.fill('form label:has-text("Organization name") input', 'Sunrise');
  await newcomer.click('form button:has-text("Search")');
  await newcomer.click('form button:has-text("Apply")');
  await newcomer.waitForSelector('text=Waiting for approval');
  await boss.goto(`${W}/app/people`);
  const applications = boss.locator('section:has(h2:has-text("Applications"))');
  await applications
    .locator(':is(div, tr):has-text("' + newcomerName + '")')
    .last()
    .locator('button:has-text("Approve")')
    .click();
  const appeared = await boss
    .locator('section:has(h2:has-text("Members"))')
    .getByText(newcomerName)
    .first()
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  log('19 approved applicant shows in Members without a reload:', appeared);
  if (!appeared) throw new Error('Approved member did not appear until reload');
  await newcomer.goto(`${W}/app/settings`);
  const [pictureChooser] = await Promise.all([
    newcomer.waitForEvent('filechooser'),
    newcomer.click('button:has-text("Add a picture")'),
  ]);
  await pictureChooser.setFiles(require('node:path').join(__dirname, '../public/logo.png'));
  await newcomer.waitForSelector('text=Picture saved.');
  const avatar = await newcomer.locator('section:has(h2:has-text("Account")) img.avatar').count();
  await newcomer.click('button:has-text("Change password")');
  const pwf = newcomer.locator('section:has(h2:has-text("Account")) .password input');
  await pwf.nth(0).fill('Wrong-password-9');
  await pwf.nth(1).fill('Password456!x');
  await pwf.nth(2).fill('Password456!x');
  await newcomer.click('button:has-text("Save password")');
  const wrongShown = await newcomer
    .waitForSelector('text=Your current password is incorrect.', { timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  await pwf.nth(0).fill('Password123!');
  await newcomer.click('button:has-text("Save password")');
  await newcomer.waitForSelector('text=Password saved.');
  await newcomer.reload();
  await newcomer.waitForSelector('h2:has-text("Account")', { timeout: 10000 });
  log(
    '19 account: picture shown =',
    avatar === 1,
    '| wrong current password explained =',
    wrongShown,
    '| still signed in after the change',
  );
  if (avatar !== 1 || !wrongShown) throw new Error('Account settings failed');

  // 20. Decided 2026-11-26. The owner makes the newcomer an admin of Sunrise, then an employee
  // again while the newcomer's app is open: the newcomer's menu drops back to the employee one
  // without a reload. Then the owner switches on "works shifts" for themselves and gets a punch
  // card on Today, and switches it off again.
  const sunriseOpen = async () => {
    await newcomer.goto(`${W}/app/settings`);
    await newcomer.waitForSelector('h2:has-text("Your organizations")');
    const row = newcomer.locator('div.row', { hasText: 'Sunrise' }).first();
    if (await row.locator('button:has-text("Switch")').count())
      await row.locator('button:has-text("Switch")').click();
    await newcomer.waitForURL(`${W}/app`);
  };
  await sunriseOpen();
  const roleSelect = () =>
    boss
      .locator('section:has(h2:has-text("Members")) tr', { hasText: newcomerName })
      .locator('select');
  await boss.goto(`${W}/app/people`);
  await roleSelect().selectOption('admin');
  await boss.waitForTimeout(800);
  await newcomer.evaluate(() => window.dispatchEvent(new Event('focus')));
  await newcomer.waitForSelector('nav.tabbar a:has-text("Deliveries")', { timeout: 10000 });
  await boss.goto(`${W}/app/people`);
  await roleSelect().selectOption('employee');
  await boss.waitForTimeout(800);
  await newcomer.evaluate(() => window.dispatchEvent(new Event('focus')));
  const demoted = await newcomer
    .waitForSelector('nav.tabbar a:has-text("Deliveries")', { state: 'detached', timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  const ownerPill = await boss
    .locator('section:has(h2:has-text("Members")) .pill:has-text("Owner")')
    .count();
  log(
    '20 owner shown:',
    ownerPill === 1,
    '| demoted admin sees the employee menu without a reload:',
    demoted,
  );
  if (!demoted || ownerPill !== 1) throw new Error('Demotion or owner label failed');
  // Decided 2026-11-27: ownership is shared. The owner makes the newcomer an owner too; the
  // newcomer then stops being one themselves; the owner then makes them an employee again.
  // Decided 2026-11-30: these actions sit in the row's ⋯ menu and ask for confirmation in the page.
  await boss.goto(`${W}/app/people`);
  await rowAction(boss, newcomerName, 'Make owner');
  await boss.waitForTimeout(1000);
  const owners = await boss
    .locator('section:has(h2:has-text("Members")) .pill:has-text("Owner")')
    .count();
  const undoOwner = await boss
    .locator('section:has(h2:has-text("Members")) tr', { hasText: newcomerName })
    .locator('button:has-text("Undo")')
    .count();
  await newcomer.goto(`${W}/app/people`);
  await rowAction(newcomer, 'You', 'Stop being an owner');
  await newcomer.waitForTimeout(1000);
  await boss.goto(`${W}/app/people`);
  await roleSelect().selectOption('employee');
  await boss.waitForTimeout(800);
  log(
    '20 ownership shared: owners shown =',
    owners,
    '| undo offered:',
    undoOwner === 1,
    '| the new owner stepped down themselves',
  );
  if (owners !== 2 || undoOwner !== 1) throw new Error('Shared ownership failed');
  await boss.goto(`${W}/app/organization`);
  const mine = boss.locator('section:has(h2:has-text("Admins who work shifts")) label', {
    hasText: 'You',
  });
  await mine.locator('input').check();
  await boss.goto(`${W}/app`);
  const card = await boss
    .waitForSelector('section[aria-label="Punch card"]', { timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  await boss.goto(`${W}/app/settings`);
  await mine.locator('input').uncheck();
  await boss.waitForTimeout(800);
  log('20 admin switched on to work shifts gets a punch card:', card);
  if (!card) throw new Error('Admin punch card missing');

  // 21. Decided 2026-11-28. A shared team holds Mina and the newcomer; the newcomer is removed
  // from Sunrise. The team shows them as removed; the admin edits the team and takes them off
  // without an error, then clears their remaining shifts and teams from Removed members.
  const pairName = `Pair ${Date.now() % 100000}`;
  await boss.goto(`${W}/app/people`);
  const teamsCard = boss.locator('section:has(h2:has-text("Teams"))');
  await teamsCard.locator('button:has-text("New team")').click();
  await teamsCard.locator('label:has-text("Team name") input').fill(pairName);
  await teamsCard.locator('label.chip', { hasText: 'Mina Park' }).locator('input').check();
  await teamsCard.locator('label.chip', { hasText: newcomerName }).locator('input').check();
  await teamsCard.locator('button:has-text("Save team")').click();
  await teamsCard.locator(`text=${pairName}`).waitFor();
  await rowAction(boss, newcomerName, 'Remove');
  await boss.locator('section:has(h2:has-text("Removed members"))').waitFor();
  const undoRemove = await boss
    .locator('section:has(h2:has-text("Removed members")) div.stack', { hasText: newcomerName })
    .locator('button:has-text("Undo remove")')
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => 1,
      () => 0,
    );
  const teamRow = teamsCard.locator('div.row', { hasText: pairName }).first();
  const shownRemoved = await teamRow
    .filter({ hasText: '(removed)' })
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  await teamRow.locator('button:has-text("Edit")').click();
  await teamsCard.locator('label.chip.removed input').uncheck();
  // Two members are needed for a shared team: add Joon in the removed person's place.
  await teamsCard.locator('label.chip', { hasText: 'Joon Kim' }).locator('input').check();
  await teamsCard.locator('button:has-text("Save team")').click();
  // The list reloads after the save: wait for the row without the removed person.
  const editedRow = teamsCard.locator('div.row', { hasText: pairName }).first();
  const takenOff = await editedRow
    .filter({ hasText: 'Joon Kim' })
    .waitFor({ timeout: 8000 })
    .then(
      async () => !(await editedRow.innerText()).includes(newcomerName),
      () => false,
    );
  const teamError = await boss.locator('section:has(h2:has-text("Teams")) .error').count();
  const removedCard = boss.locator('section:has(h2:has-text("Removed members"))');
  // Decided 2026-11-26: someone who still holds work is cleared here; someone who holds nothing
  // more (taken off the team above) is already listed under Cleared.
  const clearButton = removedCard
    .locator('div.stack', { hasText: newcomerName })
    .locator('button:has-text("Remove from shifts and teams")');
  if (await clearButton.isVisible().catch(() => false)) {
    await clearButton.click();
    await confirmInPage(boss);
    await removedCard.locator('.pill.ok:has-text("Done")').first().waitFor();
  }
  await removedCard.locator('details.cleared').evaluate((el) => {
    el.open = true;
  });
  await removedCard.locator('details.cleared .removed-row', { hasText: newcomerName }).waitFor();
  log(
    '21 removed member shown as removed on the team:',
    shownRemoved,
    '| taken off without an error:',
    teamError === 0 && takenOff,
    '| cleared from shifts and teams | undo offered:',
    undoRemove === 1,
  );
  if (!shownRemoved || teamError !== 0 || !takenOff || undoRemove !== 1)
    throw new Error('Editing a team after removing someone failed');

  // 22. Decided 2026-11-29. The admin gives Mina a name and title for this organization; the
  // shift plan shows them. Then cleared, so other steps find "Mina Park" again.
  await boss.goto(`${W}/app/people`);
  const minaRow = boss.locator('section:has(h2:has-text("Members")) tr', { hasText: 'Mina Park' });
  await minaRow.locator('button:has-text("Edit")').first().click();
  const nameForm = boss.locator(
    'section:has(h2:has-text("Members")) form:has(label:has-text("Name in this organization"))',
  );
  await nameForm
    .locator('label:has-text("Name in this organization") input')
    .fill('Mina the Baker');
  await nameForm.locator('label:has-text("Title") input').fill('Head baker');
  await nameForm.locator('button:has-text("Save")').click();
  await boss.goto(`${W}/app/shifts`);
  const named = await boss.waitForSelector('text=Mina the Baker', { timeout: 10000 }).then(
    async () =>
      (await boss.locator('option', { hasText: 'Mina the Baker · Head baker' }).count()) > 0,
    () => false,
  );
  await boss.goto(`${W}/app/people`);
  const renamedRow = boss.locator('section:has(h2:has-text("Members")) tr', {
    hasText: 'Mina the Baker',
  });
  await renamedRow.locator('button:has-text("Edit")').first().click();
  await nameForm.locator('label:has-text("Name in this organization") input').fill('');
  await nameForm.locator('label:has-text("Title") input').fill('');
  await nameForm.locator('button:has-text("Save")').click();
  await boss
    .locator('section:has(h2:has-text("Members")) tr', { hasText: 'Mina Park' })
    .first()
    .waitFor();
  log('22 name and title given by the admin show in the shift plan:', named);
  if (!named) throw new Error('Organization name and title not shown');

  // Forgot password: the newcomer asks for a link, opens it, sets a new password and signs in.
  // Without a mail server the API writes the email to its log (API_LOG names the file).
  if (process.env.API_LOG) {
    const fs = require('node:fs');
    const visitor = await b.newPage({ viewport: { width: 390, height: 844 } });
    await visitor.goto(`${W}/login`);
    await visitor.click('a:has-text("Forgot your password?")');
    await visitor.waitForURL('**/forgot-password');
    await visitor.waitForSelector('button:has-text("Send reset link")');
    await visitor.fill('input[type=email]', email);
    await visitor.click('button:has-text("Send reset link")');
    await visitor.waitForSelector('text=we sent it a link');
    let link = null;
    for (let i = 0; i < 20 && !link; i += 1) {
      const logText = fs.readFileSync(process.env.API_LOG, 'utf8');
      // One email per "Email to" block, so a message without a link never reaches the next one.
      const mine = logText
        .split('Email to ')
        .filter((block) => block.startsWith(`${email}:`))
        .map((block) => /(http\S*\/reset-password\?token=[\w-]+)/.exec(block)?.[1])
        .filter(Boolean)
        .at(-1);
      link = mine ? mine.replace(/^http:\/\/localhost:3000/, W) : null;
      if (!link) await visitor.waitForTimeout(500);
    }
    if (!link) throw new Error('No reset email in the API log');
    await visitor.goto(link);
    const fields = visitor.locator('.password input');
    await fields.nth(0).fill('Reset-pass-2026!');
    await fields.nth(1).fill('Reset-pass-2026!');
    await visitor.click('button:has-text("Save new password")');
    await visitor.waitForSelector('text=Your password is changed');
    await visitor.goto(`${W}/login`);
    await visitor.fill('input[type=email]', email);
    await visitor.fill('.password input', 'Reset-pass-2026!');
    await visitor.click('button.btn.big');
    await visitor.waitForURL('**/app', { timeout: 15000 });
    log('22 forgot password: link emailed, new password set, signed in with it');
  } else {
    log('22 forgot password: skipped (set API_LOG to the API log file to run it)');
  }

  // 23. Decided 2026-11-30. A product type made while adding a product; "By type" shows it as a
  // heading; in "Custom order" the admin drags a product to the top and the order is kept.
  const oshName = `Osh ${Date.now() % 100000}`;
  const typeName = `Meal ${Date.now() % 100000}`;
  await boss.goto(`${W}/app/products`);
  await boss.click('button:has-text("New product")');
  await boss.fill('form label:has-text("Name") input', oshName);
  await boss.selectOption('form .field:has-text("Type") select', '__new');
  await boss.fill('input[aria-label="New type name"]', typeName);
  await boss.click('form .field:has-text("Type") button:has-text("Add")');
  await boss.waitForSelector(`form .field:has-text("Type") select option:has-text("${typeName}")`, {
    state: 'attached',
  });
  await boss.click('button:has-text("Add product")');
  await boss.waitForSelector(`text=${oshName}`);
  await boss.click('[role=tab]:has-text("By type")');
  const heading = await boss
    .waitForSelector(`.plist-type:has-text("${typeName}")`, { timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  await boss.click('[role=tab]:has-text("Custom order")');
  const rowsLoc = boss.locator('.plist .prow');
  const nameOf = (row) =>
    row.locator('.prow-name').evaluate((el) => el.firstChild.textContent.trim());
  await rowsLoc.nth(1).waitFor();
  const secondName = await nameOf(rowsLoc.nth(1));
  const handle = rowsLoc.nth(1).locator('.drag-handle');
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const from = await handle.boundingBox();
  const to = await rowsLoc.first().boundingBox();
  await boss.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await boss.mouse.down();
  await boss.mouse.move(from.x + from.width / 2, to.y + 2, { steps: 12 });
  await boss.mouse.up();
  await boss.waitForTimeout(1500);
  await boss.reload();
  await rowsLoc.first().waitFor();
  const firstName = await nameOf(rowsLoc.first());
  log(
    '23 type heading shown:',
    heading,
    '| dragged to the top and kept:',
    firstName === secondName,
  );
  if (!heading || firstName !== secondName) throw new Error('Product types or custom order failed');

  // 24. Decided 2026-11-30. Admins see what the orders due next are worth (folded until opened):
  // the total equals the contractors' amounts; By day prices each line with an order total.
  const wonOf = (txt) => Number(txt.replace(/[^0-9]/g, ''));
  await boss.goto(`${W}/app/orders`);
  await boss.waitForSelector('.value-panel summary');
  if (!(await boss.locator('.value-panel').evaluate((el) => el.open)))
    await boss.click('.value-panel summary');
  const grand = wonOf(await boss.textContent('[data-testid=orders-value]'));
  const byContractor = boss.locator('.value-grid > div').first().locator('tbody td:last-child');
  await byContractor.first().waitFor();
  const parts = (await byContractor.allInnerTexts()).map(wonOf);
  const sumOk = grand > 0 && parts.reduce((n, x) => n + x, 0) === grand;
  // The admin corrects one order from the board (Matrix), then goes back to their own view.
  const view24 = await boss.locator('.tabs[aria-label="View"] [aria-selected=true]').innerText();
  await boss.click('.tabs[aria-label="View"] [role=tab]:has-text("Matrix")');
  await boss.locator('.correct-btn').first().click();
  const orderTotal = await boss
    .locator('button:has-text("Save correction")')
    .waitFor({ timeout: 10000 })
    .then(() => 'editor open')
    .catch(() => '');
  await boss.click('section.card button.ghost:has-text("Cancel")');
  await boss.click(`.tabs[aria-label="View"] [role=tab]:has-text("${view24.trim()}")`);
  log(
    '24 order value adds up:',
    sumOk,
    `(₩${grand}) | correct from board:`,
    orderTotal || 'missing',
  );
  if (!sumOk || !orderTotal) throw new Error('Order value failed');

  // 25. Decided 2026-11-30. Work hours (in More): the admin logs an avans for Mina, confirms it
  // in the page, sees it beside her month, then cancels it.
  const minaHours = boss.locator('details.hours-person', { hasText: 'Mina Park' });
  await boss.goto(`${W}/app/hours`);
  await minaHours.waitFor();
  if (!(await minaHours.evaluate((el) => el.open))) await minaHours.locator('summary').click();
  await minaHours.locator('.avans-form input[type=number]').fill('12345');
  await minaHours.locator('button:has-text("Log avans")').click();
  await confirmInPage(boss);
  const logged = await minaHours
    .locator('tr:not(.cancelled)', { hasText: '₩12,345' })
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  await minaHours
    .locator('tr:not(.cancelled)', { hasText: '₩12,345' })
    .first()
    .locator('button')
    .click();
  await confirmInPage(boss);
  const cancelled = await minaHours
    .locator('tr.cancelled', { hasText: '₩12,345' })
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  log('25 avans logged beside the hours:', logged, '| cancelled and kept as cancelled:', cancelled);
  if (!logged || !cancelled) throw new Error('Avans failed');

  // 26. Decided 2026-12-01. Products are quiet rows; Edit sets what one batch needs and how many
  // it makes, and "more" shows the batch with its cost from today's ingredient prices.
  await boss.goto(`${W}/app/products`);
  const oshRow = boss.locator('.prow', { hasText: oshName });
  await oshRow.waitFor();
  await oshRow.locator('button:has-text("Edit")').click();
  await oshRow.locator('label:has-text("One batch makes") input').fill('20');
  const pick = oshRow.locator('select[aria-label="Add an ingredient"]');
  const firstIngredient = await pick
    .locator('option:not([value=""])')
    .first()
    .getAttribute('value');
  await pick.selectOption(firstIngredient);
  await oshRow.locator('.batch-line input').first().fill('2');
  await oshRow.locator('button:has-text("Save")').click();
  await oshRow.locator('form').waitFor({ state: 'detached' });
  await oshRow.locator('.prow-more-btn').click();
  const batch = await oshRow
    .locator('h4:has-text("makes 20")')
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  const amount = await oshRow.locator('.batch-list li b').first().innerText();
  const costText = await oshRow.locator('dd').nth(1).innerText();
  log('26 batch saved:', batch, `| amount: ${amount} | cost: ${costText.replace(/\s+/g, ' ')}`);
  if (!batch || !amount.startsWith('2 ')) throw new Error('Batch ingredients failed');

  // 27. Decided 2026-12-01. On a phone a finger held still on a product picks it up and drags it
  // (real touch events, as in the Telegram app); a quick swipe still scrolls.
  const touchCtx = await b.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const tp = await touchCtx.newPage();
  await signIn(tp, W, 'admin@sunrise.test');
  await tp.goto(`${W}/app/products`);
  await tp.waitForSelector('.plist.can-drag .prow');
  const cdp = await touchCtx.newCDPSession(tp);
  const touch = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  const phoneNames = () =>
    tp.$$eval('.plist .prow .prow-name', (els) => els.map((e) => e.firstChild.textContent.trim()));
  await tp.locator('.prow').nth(2).scrollIntoViewIfNeeded();
  const beforeTouch = await phoneNames();
  const held = await tp.locator('.prow-name').nth(2).boundingBox();
  const firstRow = await tp.locator('.prow').first().boundingBox();
  await touch('touchStart', held.x + 10, held.y + held.height / 2);
  await tp.waitForTimeout(500);
  for (let y = held.y + held.height / 2; y > firstRow.y + 5; y -= 8) {
    await touch('touchMove', held.x + 10, y);
  }
  await touch('touchEnd');
  await tp.waitForTimeout(1500);
  await tp.reload();
  await tp.waitForSelector('.prow');
  const afterTouch = await phoneNames();
  await touchCtx.close();
  log(
    '27 finger hold-and-drag moved the third product to the top:',
    afterTouch[0] === beforeTouch[2],
  );
  if (afterTouch[0] !== beforeTouch[2]) throw new Error('Touch drag failed');

  // 28. Decided 2026-11-26. The owner sets Mina's hourly cost in Work hours (owners only), then
  // Output opens on everyone's latest output; choosing Mina shows her month's efficiency with
  // labor. Mina sees her own hours on her home page.
  await boss.goto(`${W}/app/hours`);
  const minaRate = boss.locator('details.hours-person', { hasText: 'Mina Park' });
  await minaRate.waitFor();
  if (!(await minaRate.evaluate((el) => el.open))) await minaRate.locator('summary').click();
  // A different rate each run (an unchanged rate cannot be saved again).
  const currentRate = Number(await minaRate.locator('.owner-rate input').inputValue()) || 0;
  let rate = 10000 + (Date.now() % 50) * 100;
  if (rate === currentRate) rate += 100;
  await minaRate.locator('.owner-rate input').fill(String(rate));
  await minaRate.locator('.owner-rate button:has-text("Save")').click();
  // Decided 2026-11-30: saves answer with the big message at the top.
  await boss.locator('[data-testid=toast]:has-text("Saved")').first().waitFor();
  await boss.goto(`${W}/app/output`);
  await boss.locator('text=Latest output').waitFor();
  await boss.locator('select[aria-label="Employee"]').selectOption({ label: 'Mina Park' });
  // Decided 2026-11-28: an employee opens day by day; Efficiency is the next tab, by day first
  // (each day's products and what they brought in), the month one tap over.
  await boss.locator('[role=tab]:has-text("Efficiency")').click();
  const effDayLines = await boss
    .locator('[data-testid=eff-day] .eff-lines tr')
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => boss.locator('[data-testid=eff-day] .eff-lines tr').count(),
      () => 0,
    );
  await boss.locator('.tabs [role=tab]:has-text("Month")').click();
  const effTotal = await boss
    .locator('[data-testid=eff-total]')
    .waitFor({ timeout: 10000 })
    .then(
      () => boss.textContent('[data-testid=eff-total]'),
      () => '',
    );
  const laborShown = await boss
    .locator(`.eff-kpis:has-text("₩${rate.toLocaleString('en-US')}/h")`)
    .count();
  const minaHome = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  const myHours = await minaHome
    .locator('[data-testid=my-month-hours]')
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  await minaHome.context().close();
  log(
    '28 efficiency by day: product lines =',
    effDayLines,
    '| month:',
    effTotal,
    '| labor at the hourly cost:',
    laborShown === 1,
    '| My hours on home:',
    myHours,
  );
  if (!effDayLines || !effTotal || laborShown !== 1 || !myHours)
    throw new Error('Efficiency or My hours failed');

  // 29. Decided 2026-11-28. Tapping an employee's name on Output opens their output day by day,
  // with each day's numbers; Efficiency stays one tab over.
  await boss.goto(`${W}/app/output`);
  await boss.locator('button.name-link', { hasText: 'Mina Park' }).click();
  const dayCards = await boss
    .locator('[data-testid=output-day]')
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => boss.locator('[data-testid=output-day]').count(),
      () => 0,
    );
  const paceShown = await boss.locator('.day-summary .stat:has-text("Pace")').count();
  await boss.locator('[role=tab]:has-text("Efficiency")').click();
  const effAgain = await boss
    .locator('[data-testid=eff-day]')
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  log(
    '29 day by day: days shown =',
    dayCards,
    '| pace shown:',
    paceShown === 1,
    '| Efficiency tab:',
    effAgain,
  );
  if (!dayCards || paceShown !== 1 || !effAgain) throw new Error('Output day by day failed');

  // 30. Decided 2026-11-28. An employee's own output history (More → Output history): the
  // month's days with their products, searchable by product.
  const histPage = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await histPage.goto(`${W}/app/more`);
  await histPage.click('.page .card a:has-text("Output history")');
  const histDays = await histPage
    .locator('[data-testid=output-day]')
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => histPage.locator('[data-testid=output-day]').count(),
      () => 0,
    );
  const firstProduct = (await histPage.locator('.batch-list li span').first().innerText()).trim();
  await histPage.fill('input[type=search]', firstProduct.slice(0, 3));
  const searched = await histPage
    .locator('[data-testid=search-found]')
    .waitFor({ timeout: 5000 })
    .then(
      () => histPage.textContent('[data-testid=search-found]'),
      () => '',
    );
  await histPage.context().close();
  log(
    '30 output history: days shown =',
    histDays,
    `| search "${firstProduct.slice(0, 3)}":`,
    searched,
  );
  if (!histDays || !searched) throw new Error('Output history failed');

  // 31. Decided 2026-11-28. Tapping "On shift now" on Today lists who is on shift, since when
  // and for how long.
  await boss.goto(`${W}/app`);
  await boss.locator('button.kpi:has-text("On shift now")').click();
  const onShiftPanel = await boss
    .locator('[data-testid=on-shift-now]')
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  log('31 On shift now opens the list:', onShiftPanel);
  if (!onShiftPanel) throw new Error('On shift now did not open');

  // 32. Decided 2026-11-28. An ingredient card is Ask to order, Edit and ⋯. Edit changes the
  // price (and anything else) in one form; ⋯ → Price history shows it.
  await boss.goto(`${W}/app/ingredients`);
  const ingCard = boss.locator('.ing-card').first();
  await ingCard.waitFor();
  const cardButtons = await ingCard.locator('.ing-actions > button').count();
  await ingCard.locator('button:has-text("Edit")').click();
  const priceBox = ingCard.locator('label:has-text("Price per pack") input');
  const oldPrice = Number(await priceBox.inputValue()) || 1000;
  await priceBox.fill(String(oldPrice + 100));
  await ingCard.locator('.ing-edit button:has-text("Save")').click();
  await boss.locator('[data-testid=toast]:has-text("Saved")').first().waitFor();
  await ingCard.locator('.more-btn').click();
  await ingCard.locator('.more-list button:has-text("Price history")').click();
  const historyRows = await ingCard
    .locator('table.t tr')
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => ingCard.locator('table.t tr').count(),
      () => 0,
    );
  log(
    '32 ingredient card buttons:',
    cardButtons,
    '| price saved from Edit | history rows:',
    historyRows,
  );
  if (cardButtons > 2 || historyRows < 2) throw new Error('Ingredient card failed');
  // Decided 2026-11-28: what is thrown away per pack shows on the card; then back to none.
  // The price history was open: wait until Edit has really opened the form (click again if not).
  for (let tries = 0; tries < 3; tries += 1) {
    await ingCard.locator('button:has-text("Edit")').click();
    const opened = await ingCard
      .locator('.ing-edit')
      .waitFor({ timeout: 3000 })
      .then(
        () => true,
        () => false,
      );
    if (opened) break;
  }
  await ingCard.locator('label:has-text("Thrown away") input').fill('1');
  await ingCard.locator('.ing-edit button:has-text("Save")').click();
  const wasteShown = await ingCard
    .locator('text=thrown away')
    .first()
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  await ingCard.locator('button:has-text("Edit")').click();
  await ingCard.locator('label:has-text("Thrown away") input').fill('');
  await ingCard.locator('.ing-edit button:has-text("Save")').click();
  await ingCard.locator('.ing-edit').waitFor({ state: 'detached' });
  log('32 thrown away per pack shown on the card:', wasteShown);
  if (!wasteShown) throw new Error('Thrown away per pack failed');

  // 33. Decided 2026-11-28. Planned shifts can be hidden on Shifts (kept on the account), leaving
  // the punches; then shown again.
  await boss.goto(`${W}/app/shifts`);
  const planBox = boss.locator('.plan-toggle input');
  await planBox.waitFor();
  if (!(await planBox.isChecked())) await planBox.check();
  await boss.waitForTimeout(800);
  await planBox.uncheck();
  await boss.waitForTimeout(800);
  await boss.reload();
  await boss.locator('.plan-toggle input').waitFor();
  await boss.waitForTimeout(800);
  const keptOff = !(await boss.locator('.plan-toggle input').isChecked());
  const planLinesHidden = (await boss.locator('.plan-line').count()) === 0;
  await boss.locator('.plan-toggle input').check();
  await boss.waitForTimeout(800);
  log('33 plan hidden and kept after reload:', keptOff, '| no plan lines:', planLinesHidden);
  if (!keptOff || !planLinesHidden) throw new Error('Hiding planned shifts failed');

  // 34. Decided 2026-11-28. A private wall-screen link: the admin makes two, anyone with a link
  // opens it without signing in and picks how it looks (kept in that browser); deleting one link
  // stops only that one.
  // A fresh sign-in: earlier steps leave the first admin page in another state.
  const wallAdmin = await as(b, 'admin@sunrise.test');
  await wallAdmin.goto(`${W}/app/settings`);
  const wl = wallAdmin.locator('[data-testid="wall-links"]');
  await wl.waitFor();
  const makeLink = async (name) => {
    await wl.locator('input[aria-label="Link name"]').fill(name);
    await wl.locator('button:has-text("Create link")').click();
    const box = wl.locator('[data-testid="wall-link-url"]');
    await wallAdmin.waitForFunction(
      (n) => document.querySelector('.wall-made b')?.textContent?.includes(n),
      name,
    );
    return (await box.inputValue()).replace(/^http:\/\/localhost:3000/, W);
  };
  const stamp = Date.now().toString(36);
  const tvUrl = await makeLink(`Kitchen TV ${stamp}`);
  const hallUrl = await makeLink(`Hall ${stamp}`);
  const viewer = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await viewer.goto(tvUrl);
  await viewer.locator('.wall-head h1').waitFor();
  const faces = {};
  for (const f of ['Products', 'List', 'Matrix', 'Overview']) {
    await viewer.locator(`.wall-controls [role="tab"]:has-text("${f}")`).click();
    await viewer.waitForTimeout(300);
    faces[f] =
      (await viewer.locator(`[data-testid="face-${f.toLowerCase()}"]`).count()) +
      (await viewer.locator('.empty').count());
    await viewer.screenshot({ path: `${OUT}/34-wall-${f.toLowerCase()}.png` });
  }
  await viewer.reload();
  await viewer.locator('.wall-head h1').waitFor();
  const faceKept =
    (
      await viewer.locator('.wall-controls [role="tab"][aria-selected="true"]').innerText()
    ).trim() === 'Overview';
  const noMoney = !/₩|won|salary/i.test(await viewer.locator('main').innerText());
  // Delete the TV link: it stops at once; the hall link keeps working.
  const tvRow = wl.locator('[data-testid="wall-link"]', { hasText: `Kitchen TV ${stamp}` });
  await tvRow.locator('.more-btn').click();
  await tvRow.locator('.more-list button:has-text("Delete link")').click();
  await confirmInPage(wallAdmin);
  await tvRow.waitFor({ state: 'detached' });
  await viewer.reload();
  const tvGone = await viewer
    .locator('text=This screen link no longer works.')
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  await viewer.goto(hallUrl);
  const hallWorks = await viewer
    .locator('.wall-head h1')
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  // Tidy up the hall link too.
  const hallRow = wl.locator('[data-testid="wall-link"]', { hasText: `Hall ${stamp}` });
  await hallRow.locator('.more-btn').click();
  await hallRow.locator('.more-list button:has-text("Delete link")').click();
  await confirmInPage(wallAdmin);
  log(
    '34 wall link opens without account, faces:',
    JSON.stringify(faces),
    '| face kept:',
    faceKept,
    '| no money:',
    noMoney,
    '| deleted link stops:',
    tvGone,
    '| other link still works:',
    hallWorks,
  );
  if (Object.values(faces).some((n) => !n) || !faceKept || !noMoney || !tvGone || !hallWorks)
    throw new Error('Wall screen links failed');

  // 35. Decided 2026-11-29. Shifts on a phone: the page fits the screen, and names stay on the
  // left while the month's days scroll sideways.
  const phoneAdmin = await as(b, 'admin@sunrise.test', { width: 390, height: 844 });
  await phoneAdmin.goto(`${W}/app/shifts`);
  await phoneAdmin.locator('[role="tab"]:has-text("Month")').click();
  await phoneAdmin.locator('.cal > .cal-name').nth(1).waitFor();
  await phoneAdmin.waitForTimeout(1000);
  const pageWidth = await phoneAdmin.evaluate(() => document.documentElement.scrollWidth);
  const nameBefore = (await phoneAdmin.locator('.cal > .cal-name').nth(1).boundingBox()).x;
  await phoneAdmin.locator('.cal-scroll').evaluate((e) => (e.scrollLeft = 0));
  await phoneAdmin.locator('.cal-scroll').evaluate((e) => (e.scrollLeft = 400));
  await phoneAdmin.waitForTimeout(300);
  const nameAfter = (await phoneAdmin.locator('.cal > .cal-name').nth(1).boundingBox()).x;
  log(
    '35 phone month: page width',
    pageWidth,
    '| name stays:',
    Math.abs(nameAfter - nameBefore) < 2,
  );
  if (pageWidth > 390 || Math.abs(nameAfter - nameBefore) >= 2)
    throw new Error('Shifts on a phone failed');
  // 36. Decided 2026-11-29. The owner makes an API key for an outside bot in Settings; the bot
  // reads with it (no organization header), a read key cannot change anything, nothing can be
  // deleted, and a deleted key stops at once.
  const keyOwner = await as(b, 'admin@sunrise.test');
  await keyOwner.goto(`${W}/app/settings`);
  const ak = keyOwner.locator('[data-testid="agent-keys"]');
  await ak.waitFor();
  const keyName = `Grok ${Date.now().toString(36)}`;
  await ak.locator('input[aria-label="Key name"]').fill(keyName);
  await ak.locator('[role="radio"]:has-text("Read only")').click();
  await ak.locator('button:has-text("Create key")').click();
  const keyBox = ak.locator('[data-testid="agent-key-value"]');
  await keyBox.waitFor();
  const apiKey = await keyBox.inputValue();
  const bot = await (await b.newContext()).request;
  const asBot = { headers: { Authorization: `Bearer ${apiKey}` } };
  const who = await bot.get(`${W}/api/v1/agent/whoami`, asBot);
  const whoBody = await who.json();
  const products = await bot.get(`${W}/api/v1/products`, asBot);
  const write = await bot.post(`${W}/api/v1/ingredients`, {
    ...asBot,
    data: { name: 'Salt', source: 'Shop', packQuantity: 1, packUnit: 'kg', packPrice: 1000 },
  });
  const writeCode = (await write.json()).error?.code;
  const keyRow = ak.locator('[data-testid="agent-key"]', { hasText: keyName });
  await keyRow.locator('.more-btn').click();
  await keyRow.locator('.more-list button:has-text("Delete key")').click();
  await confirmInPage(keyOwner);
  await keyRow.waitFor({ state: 'detached' });
  const after = await bot.get(`${W}/api/v1/products`, asBot);
  log(
    '36 bot key: whoami',
    who.status(),
    whoBody.key?.access,
    '| products',
    products.status(),
    '| write with read key:',
    write.status(),
    writeCode,
    '| after delete:',
    after.status(),
  );
  if (
    who.status() !== 200 ||
    whoBody.key?.name !== keyName ||
    products.status() !== 200 ||
    writeCode !== 'AGENT_READ_ONLY' ||
    after.status() !== 401
  )
    throw new Error('API keys for bots failed');

  // 37. Decided 2026-11-29. Contractors have staff too: a new person finds City Cafe with the
  // organization search and applies; the cafe admin approves on People; the worker punches in
  // and sees no Orders; the cafe admin sees them on Shifts and adds an ingredient and a product.
  const cafeAdmin = await as(b, 'admin@citycafe.test');
  const barista = await b.newPage({ viewport: { width: 390, height: 844 } });
  const baristaName = `Cafe Barista ${Date.now() % 1000000}`;
  await barista.goto(`${W}/register`);
  await barista.fill('label:has-text("Your name") input', baristaName);
  await barista.fill('input[type=email]', `barista${Date.now()}@example.test`);
  await barista.locator('.password input').nth(0).fill('Password123!');
  await barista.locator('.password input').nth(1).fill('Password123!');
  await barista.click('button:has-text("Create account")');
  await barista.waitForURL('**/start');
  await barista.fill('label:has-text("Organization name") input', 'City Cafe');
  await barista.click('form button:has-text("Search")');
  await barista.locator('.card:has-text("City Cafe") button:has-text("Apply")').first().click();
  await barista.waitForSelector('text=Waiting for approval');
  await cafeAdmin.goto(`${W}/app/people`);
  await cafeAdmin
    .locator('section:has(h2:has-text("Applications"))')
    .locator(`:is(div, tr):has-text("${baristaName}")`)
    .last()
    .locator('button:has-text("Approve")')
    .click();
  await cafeAdmin
    .locator('section:has(h2:has-text("Members"))')
    .getByText(baristaName)
    .first()
    .waitFor();
  await barista.goto(`${W}/app`);
  await barista.locator('button:has-text("Start shift")').click();
  await barista.locator('button:has-text("Pause")').waitFor();
  const navText = await barista.locator('nav.tabbar').innerText();
  const noOrders = !/Orders/.test(navText);
  await cafeAdmin.goto(`${W}/app`);
  const onShift = await cafeAdmin
    .locator('.kpi:has-text("On shift now") b')
    .innerText()
    .then((n) => Number(n));
  const cafeIng = `Cafe milk ${Date.now() % 100000}`;
  await cafeAdmin.goto(`${W}/app/ingredients`);
  await cafeAdmin.click('button:has-text("New ingredient")');
  await cafeAdmin.fill('form label:has-text("Name") input', cafeIng);
  // Decided 2026-11-29: the place picker; Enter picks a matching place or adds a new one.
  const cafePlace = cafeAdmin.locator('form .src-picker input[aria-label="Where it is bought"]');
  await cafePlace.fill('Dairy');
  await cafePlace.press('Enter');
  await cafeAdmin.locator('form .src-box .src-chip').first().waitFor();
  await cafeAdmin.fill('form label:has-text("Pack size") input', '1');
  await cafeAdmin.fill('form label:has-text("Price per pack") input', '3000');
  await cafeAdmin.click('form button:has-text("Add ingredient")');
  await cafeAdmin.waitForSelector(`text=${cafeIng}`);
  const cafeProduct = `Latte ${Date.now() % 100000}`;
  await cafeAdmin.goto(`${W}/app/products`);
  await cafeAdmin.click('button:has-text("New product")');
  await cafeAdmin.fill('form label:has-text("Name") input', cafeProduct);
  await cafeAdmin.fill('label:has-text("Price per piece") input', '4500');
  await cafeAdmin.click('button:has-text("Add product")');
  await cafeAdmin.waitForSelector(`text=${cafeProduct}`);
  await barista.locator('button:has-text("End shift")').click();
  await confirmInPage(barista).catch(() => undefined);
  log(
    '37 contractor staff: applied and approved; punched in; no Orders for the worker:',
    noOrders,
    '| on shift at the cafe:',
    onShift,
    '| cafe ingredient and product added',
  );
  if (!noOrders || onShift < 1) throw new Error('Contractor staff failed');

  // 38. Decided 2026-11-29. The ▾ beside the organization's name lists the person's
  // organizations and switches with one tap. A new person makes a bakery and a contractor.
  const two = await b.newPage({ viewport: { width: 390, height: 844 } });
  const stamp38 = Date.now() % 100000;
  await two.goto(`${W}/register`);
  await two.fill('label:has-text("Your name") input', `Two Orgs ${stamp38}`);
  await two.fill('input[type=email]', `two${Date.now()}@example.test`);
  await two.locator('.password input').nth(0).fill('Password123!');
  await two.locator('.password input').nth(1).fill('Password123!');
  await two.click('button:has-text("Create account")');
  await two.waitForURL('**/start');
  await two.click('[role=tab]:has-text("Create an organization")');
  await two.fill('label:has-text("Organization name") input', `Pick Bakery ${stamp38}`);
  await two.click('form button.btn.big');
  await two.waitForURL('**/app');
  await two.goto(`${W}/app/settings`);
  await two.click('button:has-text("Create a new organization")');
  await two.fill('form label:has-text("Organization name") input', `Pick Mart ${stamp38}`);
  await two.click('form button:has-text("Create")');
  await two.waitForURL('**/app');
  await two.locator(`.topbar .brand-org:has-text("Pick Mart ${stamp38}")`).waitFor();
  // Decided 2026-12-07: Today loads again for the new organization at once, not at its
  // 30-second refresh (it kept showing the old organization's people on shift).
  const todayOrgs = [];
  two.on('request', (r) => {
    if (r.url().includes('/api/v1/dashboard/today')) {
      todayOrgs.push(r.headers()['x-organization-id']);
    }
  });
  await two.locator('.topbar .org-pick-btn').click();
  const choices = await two.locator('.org-pick-list [role="menuitemradio"]').count();
  todayOrgs.length = 0;
  await two
    .locator(`.org-pick-list [role="menuitemradio"]:has-text("Pick Bakery ${stamp38}")`)
    .click();
  const switched = await two
    .locator(`.topbar .brand-org:has-text("Pick Bakery ${stamp38}")`)
    .waitFor({ timeout: 8000 })
    .then(
      () => true,
      () => false,
    );
  await two.waitForTimeout(3000);
  const reloaded = todayOrgs.some(Boolean);
  log(
    '38 organization ▾: choices',
    choices,
    '| switched from the top bar:',
    switched,
    '| Today loaded for the new organization at once:',
    reloaded,
  );
  if (choices < 2 || !switched || !reloaded) {
    throw new Error('Organization switch in the top bar failed');
  }

  // 39. Decided 2026-11-29. Team output counts once. Two new workers at Sunrise: Aziz logs 20 of
  // a product as a team with Bek; Bek sees it under "Logged with you by teammates", logs 19 for
  // his own team with Aziz and is told it is already logged and Aziz was asked; Aziz changes it
  // to 19 from the question card; then Aziz logs 5 alone and is asked first.
  // The API with its own sign-in per person, apart from the pages' sessions.
  // Sign-in is rate-limited per minute (spec section 12): a refusal waits and tries again.
  const apiLogin = async (email) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const r = await fetch(`${W}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'Password123!' }),
      });
      if (r.ok) return (await r.json()).tokens.accessToken;
      await new Promise((done) => setTimeout(done, 15_000));
    }
    throw new Error(`Could not sign in as ${email}`);
  };
  const sunriseOrg = await apiLogin('admin@sunrise.test');
  const sunriseId = (
    await (
      await fetch(`${W}/api/v1/me`, { headers: { Authorization: `Bearer ${sunriseOrg}` } })
    ).json()
  ).memberships.find((m) => m.organization.name.startsWith('Sunrise')).organization.id;
  const callAs = async (token, method, path, body) => {
    const res = await fetch(`${W}/api/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Organization-Id': sunriseId,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res.status === 204 ? null : res.json();
  };
  const worker = async (label) => {
    const page = await b.newPage({ viewport: { width: 390, height: 844 } });
    // Shows why a page lost its session, if it ever does.
    page.on('response', (r) => {
      if ((r.url().includes('/api/v1') || r.url().includes('/session/')) && r.status() >= 400)
        log(`  ${label} page`, r.status(), r.request().method(), r.url().replace(W, ''));
    });
    const name = `${label} ${Date.now() % 100000}`;
    await page.goto(`${W}/register`);
    await page.fill('label:has-text("Your name") input', name);
    const email = `${label.toLowerCase()}${Date.now()}@example.test`;
    await page.fill('input[type=email]', email);
    await page.locator('.password input').nth(0).fill('Password123!');
    await page.locator('.password input').nth(1).fill('Password123!');
    await page.click('button:has-text("Create account")');
    await page.waitForURL('**/start');
    const token = await apiLogin(email);
    await page.fill('label:has-text("Organization name") input', 'Sunrise');
    await page.click('form button:has-text("Search")');
    await page.locator('.card:has-text("Sunrise") button:has-text("Apply")').first().click();
    await page.waitForSelector('text=Waiting for approval');
    const apps = await callAs(sunriseOrg, 'GET', '/applications');
    const mine = apps.items.find((x) => x.applicant?.name === name);
    await callAs(sunriseOrg, 'POST', `/applications/${mine.id}/approve`);
    await page.goto(`${W}/app`);
    await page.waitForURL('**/app');
    const me = await callAs(token, 'GET', '/me');
    return { page, name, id: me.id, token, email };
  };
  const aziz = await worker('Aziz');
  const bek = await worker('Bek');
  const product = (await callAs(sunriseOrg, 'GET', '/products')).items[0];
  for (const w39 of [aziz, bek])
    await callAs(sunriseOrg, 'PUT', `/employees/${w39.id}/products`, {
      productIds: [product.id],
    });
  const team39 = await callAs(aziz.token, 'POST', '/teams', { name: 'Pair', memberIds: [bek.id] });
  await callAs(bek.token, 'POST', '/teams', { name: 'Duo', memberIds: [aziz.id] });
  const day39 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  await callAs(aziz.token, 'PUT', `/output/${day39}`, {
    lines: [{ productId: product.id, quantity: 20, teamId: team39.id }],
  });
  await bek.page.goto(`${W}/app/output`);
  const shared = await bek.page
    .locator('[data-testid=from-teammates]')
    .innerText({ timeout: 10000 });
  await bek.page.locator('[role=tab]:has-text("Team Duo")').click();
  await bek.page.locator(`input[aria-label="${product.name} made"]`).fill('19');
  await bek.page.locator('button:has-text("Save output")').click();
  const told = await bek.page.locator('[data-testid=output-notices]').innerText({ timeout: 10000 });
  await aziz.page.goto(`${W}/app/output`);
  const question = aziz.page.locator('[data-testid=team-questions]');
  await question.locator('button:has-text("Change to 19")').click();
  await question.waitFor({ state: 'detached', timeout: 10000 });
  await aziz.page.locator('[role=tab]:has-text("Just me")').click();
  await aziz.page.locator(`input[aria-label="${product.name} made"]`).fill('5');
  await aziz.page.locator('button:has-text("Save output")').click();
  const aloneAsked = await aziz.page.locator('.confirm-box').innerText({ timeout: 10000 });
  await confirmInPage(aziz.page);
  await aziz.page
    .locator('[data-testid=toast]:has-text("Output saved")')
    .waitFor({ timeout: 10000 });
  const azizDay = (await callAs(aziz.token, 'GET', `/output?from=${day39}&to=${day39}`)).days[0];
  const bekDay = (await callAs(bek.token, 'GET', `/output?from=${day39}&to=${day39}`)).days[0];
  const admin39 = await as(b, 'admin@sunrise.test');
  await admin39.goto(`${W}/app/output`);
  await admin39.locator('[role=tab]:has-text("By day")').click();
  const byTeam = await admin39.locator('[data-testid=team-lines]').innerText({ timeout: 10000 });
  const pairRow =
    byTeam.split('\n').find((x) => x.includes(aziz.name) && x.includes(bek.name)) ?? '';
  const ok39 =
    /19/.test(byTeam) &&
    Boolean(pairRow) &&
    shared.includes('20') &&
    told.includes('We asked') &&
    /alone/.test(aloneAsked) &&
    azizDay.team[0]?.quantity === 19 &&
    bekDay.team.length === 1 &&
    azizDay.creditedQuantity === 14.5 &&
    bekDay.creditedQuantity === 9.5;
  log(
    '39 team output once: shared seen by Bek; Bek told:',
    told.replace(/\s+/g, ' ').slice(0, 90),
    '| Aziz changed to 19; alone asked:',
    /alone/.test(aloneAsked),
    '| admin By team shows the pair once:',
    Boolean(pairRow),
    '| credited Aziz',
    azizDay.creditedQuantity,
    'Bek',
    bekDay.creditedQuantity,
  );
  if (!ok39) throw new Error('Team output counted once failed');

  // 40. Decided 2026-11-29. Places ingredients are bought: a new ingredient gets two places
  // (one added by typing it); "New ingredient" opens empty again; the card shows coloured places;
  // the list filters by place and searches; a place is renamed and recoloured in Manage places.
  const ingAdmin = await as(b, 'admin@sunrise.test', { width: 390, height: 844 });
  await ingAdmin.goto(`${W}/app/ingredients`);
  const stamp40 = Date.now() % 100000;
  const ingName = `Sesame ${stamp40}`;
  const placeName = `Costco ${stamp40}`;
  await ingAdmin.click('button:has-text("New ingredient")');
  const newForm = ingAdmin.locator('form:has(h2:has-text("New ingredient"))');
  await newForm.locator('label:has-text("Name") input').first().fill(ingName);
  const picker = newForm.locator('.src-picker input[aria-label="Where it is bought"]');
  await picker.fill(placeName);
  await newForm.locator(`.src-add:has-text("${placeName}")`).click();
  await picker.fill('Seoul');
  await newForm.locator('.src-menu button[role=option]').first().click();
  const chosen = await newForm.locator('.src-box .src-chip').count();
  await newForm.locator('label:has-text("Price per pack") input').fill('7000');
  await newForm.locator('button:has-text("Add ingredient")').click();
  const card40 = ingAdmin.locator('section.ing-card', { hasText: ingName });
  await card40.waitFor();
  const cardPlaces = await card40.locator('.src-chip').count();
  // Decided 2026-11-30: the form stays open and empty for the next ingredient.
  const added40 = await ingAdmin
    .locator('[data-testid=toast]:has-text("Ingredient added")')
    .first()
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  const reopened = added40
    ? await ingAdmin
        .locator('form:has(h2:has-text("New ingredient")) label:has-text("Name") input')
        .first()
        .inputValue()
    : 'no message';
  await ingAdmin
    .locator('form:has(h2:has-text("New ingredient")) button:has-text("Close")')
    .click();
  await ingAdmin.locator('button:has-text("Filter")').click();
  await ingAdmin
    .locator(`[data-testid=ingredient-filters] .src-filter:has-text("${placeName}")`)
    .click();
  await ingAdmin.waitForTimeout(300);
  const shownByPlace = await ingAdmin.locator('section.ing-card').count();
  await ingAdmin
    .locator('[data-testid=ingredient-filters] button:has-text("Clear filters")')
    .click();
  await ingAdmin.locator('input[type=search]').fill(ingName);
  const shownBySearch = await ingAdmin.locator('section.ing-card').count();
  // Rename and recolour the place from Edit → Manage places.
  await card40.locator('button:has-text("Edit")').click();
  await card40.locator('button:has-text("Manage places")').click();
  const manage = card40.locator('[data-testid=manage-places]');
  const row = manage.locator('.src-row', { has: ingAdmin.locator(`input[value="${placeName}"]`) });
  await row.locator('.src-swatch').first().click();
  await row.locator('.src-palette .src-swatch').nth(5).click();
  const nameBox = row.locator('input.input');
  await nameBox.fill(`${placeName} Hanam`);
  await nameBox.press('Enter');
  const renamed = await ingAdmin
    .locator('section.ing-card', { hasText: ingName })
    .locator(`.src-chip:has-text("${placeName} Hanam")`)
    .first()
    .waitFor({ timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  log(
    '40 places: chosen',
    chosen,
    '| on card',
    cardPlaces,
    '| new form empty again:',
    reopened === '',
    '| filter by place shows',
    shownByPlace,
    '| search shows',
    shownBySearch,
    '| renamed everywhere:',
    renamed,
  );
  if (
    chosen !== 2 ||
    cardPlaces !== 2 ||
    reopened !== '' ||
    shownByPlace !== 1 ||
    shownBySearch !== 1 ||
    !renamed
  )
    throw new Error('Ingredient places failed');

  // 41. Decided 2026-11-29. Start shift only at the bakery: a new worker far away is told how far
  // they are and nothing starts; at the bakery it starts. Pause and End need no position.
  const sunriseLoc = await (
    await fetch(`${W}/api/v1/organization/location`, {
      headers: { Authorization: `Bearer ${sunriseOrg}`, 'X-Organization-Id': sunriseId },
    })
  ).json();
  const bakeryAt = {
    latitude: sunriseLoc.latitude ?? 37.5665,
    longitude: sunriseLoc.longitude ?? 126.978,
  };
  if (!sunriseLoc.punchNeedsLocation || sunriseLoc.latitude === null)
    await fetch(`${W}/api/v1/organization/location`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${sunriseOrg}`,
        'X-Organization-Id': sunriseId,
        'Content-Type': 'application/json',
        'If-Match': String(sunriseLoc.version),
      },
      body: JSON.stringify({ ...bakeryAt, punchNeedsLocation: true }),
    });
  const dil = await worker('Dilshod');
  await dil.page.context().grantPermissions(['geolocation'], { origin: W });
  await dil.page.context().setGeolocation({ ...bakeryAt, latitude: bakeryAt.latitude + 0.01 });
  await dil.page.goto(`${W}/app`);
  // A just-approved worker's home can take a moment to load its punch card.
  const cardShown = await dil.page
    .locator('button:has-text("Start shift")')
    .waitFor({ timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  if (!cardShown) {
    log('  41: the new worker page showed no punch card at', dil.page.url(), '- signing in again');
    await signIn(dil.page, W, dil.email);
  }
  await dil.page.locator('button:has-text("Start shift")').click();
  const tooFar = await dil.page
    .locator('text=/not at the bakery/')
    .first()
    .innerText({ timeout: 15000 });
  await dil.page.context().setGeolocation({ ...bakeryAt, accuracy: 10 });
  await dil.page.locator('button:has-text("Start shift")').click();
  const started = await dil.page
    .locator('button:has-text("Pause")')
    .waitFor({ timeout: 15000 })
    .then(
      () => true,
      () => false,
    );
  // Ended away from the bakery: recorded, flagged, and "Forgot to end shift?" is offered.
  await dil.page.context().setGeolocation({ ...bakeryAt, latitude: bakeryAt.latitude + 0.01 });
  await dil.page.locator('button:has-text("End shift")').click();
  await confirmInPage(dil.page);
  // Decided 2026-12-02: no output yet, so End shift pauses (marked outside) and opens Output.
  await dil.page.waitForURL('**/app/output?date=*&end=1', { timeout: 15000 });
  await dil.page.goto(`${W}/app`);
  const notice = await dil.page
    .locator('[data-testid=outside-notice]')
    .innerText({ timeout: 15000 });
  // "Forgot to pause?" here: End shift became a pause while the output was missing.
  await dil.page.locator('[data-testid=outside-notice] a').click();
  await dil.page.waitForURL('**/app/shifts?correct=*');
  const correctBox = dil.page.locator('#ask-correction');
  await correctBox.waitFor();
  const askDate = await correctBox.locator('input[type=date]').inputValue();
  log(
    '41 start shift at the bakery: far ->',
    tooFar.slice(0, 60),
    '| at the bakery started:',
    started,
    '| ended outside noticed:',
    /outside the bakery/.test(notice),
    '| correction opened for',
    askDate,
  );
  if (
    !/about [\d.]+ k?m/.test(tooFar) ||
    !started ||
    !/outside the bakery/.test(notice) ||
    !askDate
  )
    throw new Error('Start shift at the bakery failed');

  // 42. Decided 2026-11-29. End shift needs the day's output: with products and nothing logged,
  // End shift pauses and opens Output. Decided 2026-12-03: there the button is "Save output and
  // end shift", and one press saves the output and ends the shift, saying so.
  await callAs(sunriseOrg, 'PUT', `/employees/${dil.id}/products`, { productIds: [product.id] });
  await dil.page.context().setGeolocation({ ...bakeryAt, accuracy: 10 });
  await dil.page.goto(`${W}/app`);
  // Still paused from step 41 (no output yet); otherwise start a new shift.
  await dil.page.locator('button:has-text("End shift")').waitFor({ timeout: 15000 });
  if (await dil.page.locator('button:has-text("Start shift")').count())
    await dil.page.locator('button:has-text("Start shift")').click();
  await dil.page.locator('button:has-text("End shift")').click();
  const askOutput = await dil.page.locator('.confirm-box').innerText();
  await confirmInPage(dil.page);
  await dil.page.waitForURL('**/app/output?date=*&end=1', { timeout: 15000 });
  const pausedCard = await callAs(dil.token, 'GET', '/punch/card');
  await dil.page.locator(`input[aria-label="${product.name} made"]`).fill('6');
  await dil.page.locator('[data-testid=save-output]:has-text("Save output and end shift")').click();
  await dil.page.locator('[data-testid=toast]:has-text("Shift ended")').first().waitFor();
  await dil.page.waitForURL(`${W}/app`, { timeout: 15000 });
  const endedCard = await callAs(dil.token, 'GET', '/punch/card');
  log(
    '42 End shift without output: asked:',
    /not logged your output/.test(askOutput),
    '| paused:',
    pausedCard.status,
    '| after "Save output and end shift":',
    endedCard.status,
  );
  if (
    !/not logged your output/.test(askOutput) ||
    pausedCard.status !== 'paused' ||
    endedCard.status !== 'off'
  )
    throw new Error('End shift waits for output failed');

  // 42b. Decided 2026-11-29. "I made nothing" from End shift saves an empty day and ends it.
  const nod = await worker('Nodira');
  await callAs(sunriseOrg, 'PUT', `/employees/${nod.id}/products`, { productIds: [product.id] });
  await nod.page.context().grantPermissions(['geolocation'], { origin: W });
  await nod.page.context().setGeolocation({ ...bakeryAt, accuracy: 10 });
  await nod.page.goto(`${W}/app`);
  await nod.page.locator('button:has-text("Start shift")').click({ timeout: 30000 });
  await nod.page.locator('button:has-text("End shift")').waitFor({ timeout: 15000 });
  await nod.page.locator('button:has-text("End shift")').click();
  await confirmInPage(nod.page);
  await nod.page.waitForURL('**/app/output?date=*&end=1', { timeout: 15000 });
  await nod.page.locator('[data-testid=made-nothing]').click();
  await confirmInPage(nod.page);
  await nod.page.waitForURL(`${W}/app`, { timeout: 15000 });
  const nodCard = await callAs(nod.token, 'GET', '/punch/card');
  // Decided 2026-12-03: the admins are told.
  const told42 = (await callAs(sunriseOrg, 'GET', '/notifications')).items.some(
    (n) => n.type === 'output.nothing' && n.payload.byId === nod.id,
  );
  log('42b "I made nothing" from End shift: shift', nodCard.status, '| admin told:', told42);
  if (nodCard.status !== 'off' || !told42) throw new Error('"I made nothing" failed');
  // 43. Decided 2026-11-29. Order change history: a rejected change shows who rejected it and
  // can be accepted later; with "accept automatically" on, a change is applied at once.
  const cafeTok = await apiLogin('admin@citycafe.test');
  const cafeId = (
    await (
      await fetch(`${W}/api/v1/me`, { headers: { Authorization: `Bearer ${cafeTok}` } })
    ).json()
  ).memberships.find((m) => m.organization.name === 'City Cafe').organization.id;
  const cafeCall = async (method, path, body) => {
    const r = await fetch(`${W}/api/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${cafeTok}`,
        'X-Organization-Id': cafeId,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return r.json();
  };
  const today43 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  const in30 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() + 30 * 86_400_000),
  );
  // An order not delivered yet: a recorded delivery is corrected on Deliveries instead.
  const doneDays = new Set(
    (await cafeCall('GET', `/deliveries?from=${today43}&to=${in30}`)).items
      .filter((d) => d.status !== 'draft' && d.status !== 'not_started')
      .map((d) => d.deliveryDate),
  );
  const cafeOrders = (await cafeCall('GET', `/orders?from=${today43}&to=${in30}`)).items.filter(
    (o) => o.status === 'placed' && !doneDays.has(o.deliveryDate),
  );
  // None left from the demo data: City Cafe places one on the first free day after a month.
  for (let days = 31; !cafeOrders.length && days < 400; days += 1) {
    const placed = await cafeCall('POST', '/orders', {
      providerId: sunriseId,
      deliveryDate: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
        new Date(Date.now() + days * 86_400_000),
      ),
      lines: [{ productId: product.id, quantity: 10 }],
    });
    if (placed.id) cafeOrders.push(placed);
  }
  if (!cafeOrders.length)
    throw new Error('No undelivered City Cafe order and none could be placed.');
  const target = cafeOrders.at(-1);
  const line43 = target.lines[0];
  const askChange = (q) =>
    cafeCall('POST', `/orders/${target.id}/change-requests`, {
      lines: target.lines.map((l) => ({
        productId: l.productId,
        quantity: l.productId === line43.productId ? q : l.quantity,
      })),
    });
  // Start with "accept automatically" off, whatever an earlier run left.
  const setting43 = await callAs(sunriseOrg, 'GET', '/organization/order-changes');
  if (setting43.autoAccept)
    await fetch(`${W}/api/v1/organization/order-changes`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${sunriseOrg}`,
        'X-Organization-Id': sunriseId,
        'Content-Type': 'application/json',
        'If-Match': String(setting43.version),
      },
      body: JSON.stringify({ autoAccept: false }),
    });
  await askChange(line43.quantity + 3);
  const boss43 = await as(b, 'admin@sunrise.test');
  await boss43.goto(`${W}/app/orders`);
  const waiting43 = boss43
    .locator('section:has(h2:has-text("Order changes waiting")) .row', {
      hasText: `${line43.productName}: ${line43.quantity} → ${line43.quantity + 3}`,
    })
    .first();
  await waiting43.locator('button:has-text("Reject")').click();
  await waiting43.waitFor({ state: 'detached', timeout: 10000 });
  await boss43.reload();
  // Decided 2026-12-04: the history shows the day on the page; pick the order's day.
  await boss43.locator('.date-bar input[type=date]').fill(target.deliveryDate);
  const hist = boss43.locator('[data-testid=change-history]');
  await hist.locator('summary').click();
  await hist.locator('.change-entry').first().waitFor();
  const days43 = new Set(
    (await hist.locator('.change-entry > .row:first-child b').allInnerTexts()).map((x) =>
      x.split(' · ').at(-1),
    ),
  );
  if (days43.size !== 1) throw new Error(`History shows other days: ${[...days43].join(', ')}`);
  const rejectedRow = hist
    .locator('[data-testid=change-item]', {
      hasText: `${line43.productName}: ${line43.quantity} → ${line43.quantity + 3}`,
    })
    .first();
  const rejectedText = await rejectedRow.innerText();
  await rejectedRow.locator('button:has-text("Accept now")').click();
  await confirmInPage(boss43);
  await rejectedRow.locator('.pill.ok:has-text("Accepted")').waitFor({ timeout: 10000 });
  const afterUndo = (await cafeCall('GET', `/orders/${target.id}`)).lines.find(
    (l) => l.productId === line43.productId,
  ).quantity;
  // Switch "accept automatically" on, change again, then switch it back off.
  await boss43.goto(`${W}/app/settings`);
  const autoSwitch = boss43.locator('[data-testid=order-change-settings] input[role=switch]');
  // The switch flips once the server has saved it.
  await autoSwitch.click();
  await boss43.waitForFunction(
    () => document.querySelector('[data-testid=order-change-settings] input[role=switch]')?.checked,
  );
  await askChange(line43.quantity + 5);
  const afterAuto = (await cafeCall('GET', `/orders/${target.id}`)).lines.find(
    (l) => l.productId === line43.productId,
  ).quantity;
  await autoSwitch.click();
  await boss43.waitForFunction(
    () =>
      !document.querySelector('[data-testid=order-change-settings] input[role=switch]')?.checked,
  );
  log(
    '43 order change history: rejected shown with who:',
    /Rejected[\s\S]*by /.test(rejectedText),
    '| accepted later ->',
    afterUndo,
    '| accepted automatically ->',
    afterAuto,
  );
  if (
    !/Rejected[\s\S]*by /.test(rejectedText) ||
    afterUndo !== line43.quantity + 3 ||
    afterAuto !== line43.quantity + 5
  )
    throw new Error('Order change history failed');

  // 44. Decided 2026-11-29: a new application shows on the bell, and its notice opens the
  // Applications card; the punch editor calls a start after a pause "Resume"; Efficiency moves a
  // night shift's output to the day the shift started.
  const applicant44 = `Applicant ${Date.now() % 100000}`;
  const applicant44Email = `applicant${Date.now()}@example.test`;
  const reg = await (
    await fetch(`${W}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: applicant44,
        email: applicant44Email,
        password: 'Password123!',
      }),
    })
  ).json();
  await fetch(`${W}/api/v1/organizations/${sunriseId}/applications`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${reg.tokens.accessToken}` },
  });
  await boss43.goto(`${W}/app`);
  const bell = await boss43
    .locator('[data-testid=bell-count]')
    .first()
    .waitFor({ timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  await boss43.goto(`${W}/app/notifications`);
  await boss43
    .locator('[data-testid=notification]', { hasText: applicant44 })
    .first()
    .locator('.notice-open')
    .click();
  await boss43.waitForURL('**/app/people**', { timeout: 15000 });
  const appCard = boss43.locator('[data-testid=applications]');
  const listed = await appCard
    .locator(`text=${applicant44}`)
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  const approveShown = (await appCard.locator('button:has-text("Approve")').count()) > 0;
  const pending = (await callAs(sunriseOrg, 'GET', '/applications')).items.find(
    (x) => x.applicant?.name === applicant44,
  );
  if (pending) await callAs(sunriseOrg, 'POST', `/applications/${pending.id}/reject`);

  // A shift three days ago with a pause and a resume, added by the admin.
  const seoulDay = (n) =>
    new Date(Date.now() + 9 * 3600000 - n * 86400000).toISOString().slice(0, 10);
  const d3 = seoulDay(3);
  const d2 = seoulDay(2);
  for (const [eventType, time] of [
    ['start', '22:00'],
    ['pause', '23:30'],
  ])
    await callAs(sunriseOrg, 'POST', '/punch-events', {
      employeeId: aziz.id,
      eventType,
      occurredAt: new Date(`${d3}T${time}:00+09:00`).toISOString(),
    });
  for (const [eventType, time] of [
    ['start', '00:15'],
    ['end', '06:00'],
  ])
    await callAs(sunriseOrg, 'POST', '/punch-events', {
      employeeId: aziz.id,
      eventType,
      occurredAt: new Date(`${d2}T${time}:00+09:00`).toISOString(),
    });
  await boss43.goto(`${W}/app/shifts`);
  await boss43.selectOption('#punch-editor select[aria-label="Employee"]', { label: aziz.name });
  await boss43.fill('#punch-editor input[aria-label="Shift date"]', d3);
  const resumeShown = await boss43
    .locator('#punch-editor input[aria-label="Resume time"]')
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);

  // The night shift's output logged on the morning after; Efficiency offers to move it.
  let moved = 'skipped (month boundary)';
  if (d2.slice(0, 7) === seoulDay(0).slice(0, 7) && d3.slice(0, 7) === d2.slice(0, 7)) {
    await callAs(sunriseOrg, 'PUT', `/output/${d3}?employee_id=${aziz.id}`, { lines: [] });
    await callAs(sunriseOrg, 'PUT', `/output/${d2}?employee_id=${aziz.id}`, {
      lines: [{ productId: product.id, quantity: 7, teamId: null }],
    });
    await boss43.goto(`${W}/app/output`);
    await boss43.locator('select[aria-label="Employee"]').selectOption({ label: aziz.name });
    await boss43.locator('[role=tab]:has-text("Efficiency")').click();
    const moveBtn = boss43.locator('[data-testid=eff-day] button:has-text("Move output to")');
    const offered = await moveBtn
      .first()
      .waitFor({ timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    if (offered) {
      await moveBtn.first().click();
      await confirmInPage(boss43);
      await boss43.waitForTimeout(1500);
    }
    const after = (
      await callAs(sunriseOrg, 'GET', `/output?from=${d3}&to=${d2}&employee_id=${aziz.id}`)
    ).days;
    moved = `${offered} -> ${after[0].creditedQuantity} on ${d3}, ${after[1].creditedQuantity} on ${d2}`;
    if (!offered || after[0].creditedQuantity !== 7 || after[1].creditedQuantity !== 0)
      throw new Error(`Move output failed: ${moved}`);
  }
  log(
    '44 bell count:',
    bell,
    '| notice opens Applications:',
    listed && approveShown,
    '| punch editor shows Resume:',
    resumeShown,
    '| move night output:',
    moved,
  );
  if (!bell || !listed || !approveShown || !resumeShown)
    throw new Error('Notifications or Resume label failed');

  // 45. Decided 2026-11-30: a save answers with a big message; Output's boxes empty after saving
  // and the next numbers are added to the saved ones; saving empty boxes says so.
  const p45 = bek.page;
  await p45.goto(`${W}/app/output`);
  await p45.locator('[role=tab]:has-text("Just me")').click();
  const box45 = p45.locator(`input[aria-label="${product.name} made"]`);
  const before45 =
    (await callAs(bek.token, 'GET', `/output?from=${day39}&to=${day39}`)).days[0].personal.find(
      (l) => l.productId === product.id,
    )?.quantity ?? 0;
  for (const n of ['5', '3']) {
    await box45.fill(n);
    await p45.locator('[data-testid=save-output]').click();
    // Answer the "alone as well?" question when the product was also made in a team.
    await p45
      .locator('.confirm-box')
      .waitFor({ timeout: 3000 })
      .then(() => confirmInPage(p45))
      .catch(() => undefined);
    // The box empties once the save is done.
    await p45.waitForFunction(
      (label) => document.querySelector(`input[aria-label="${label}"]`)?.value === '',
      `${product.name} made`,
      { timeout: 10000 },
    );
    await p45.locator('[data-testid=saved-today]').waitFor();
  }
  const emptied = await p45
    .waitForFunction(
      (label) => document.querySelector(`input[aria-label="${label}"]`)?.value === '',
      `${product.name} made`,
      { timeout: 10000 },
    )
    .then(() => true)
    .catch(() => false);
  await p45.locator('[data-testid=save-output]').click();
  const nothing = await p45
    .locator('[data-testid=toast]:has-text("Nothing to save")')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  const after45 =
    (await callAs(bek.token, 'GET', `/output?from=${day39}&to=${day39}`)).days[0].personal.find(
      (l) => l.productId === product.id,
    )?.quantity ?? 0;
  log(
    '45 output boxes empty after save:',
    emptied,
    '| added up:',
    before45,
    '+5 +3 ->',
    after45,
    '| empty save told:',
    nothing,
  );
  if (!emptied || after45 !== before45 + 8 || !nothing) throw new Error('Output adding failed');

  // 46. Decided 2026-11-30: the weekly plan editor says when changes are not saved, and asks
  // before another person is chosen; notifications have "Mark all read" and a read/unread switch.
  await boss43.goto(`${W}/app/shifts`);
  const planCard = boss43.locator('section.card:has(h2:has-text("Weekly plan"))');
  const planSelect = planCard.locator('select[aria-label="Employee"]');
  await planSelect.selectOption({ label: 'Mina Park' });
  const saveBar = planCard.locator('[data-testid=plan-save-bar]');
  const cleanText = await saveBar.innerText();
  await planCard.locator('label.row:has-text("Sun") input[type=checkbox]').click();
  const dirtyText = await saveBar.innerText();
  await planSelect.selectOption({ label: 'Joon Kim' });
  const asked = await boss43
    .locator('.confirm-box')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (asked) await boss43.locator('.confirm-box button.ghost').click();
  const stillMina = (await planSelect.locator('option:checked').innerText()).includes('Mina');
  await saveBar.locator('button:has-text("Undo changes")').click();
  const backClean = /saved plan/.test(await saveBar.innerText());

  await boss43.goto(`${W}/app/notifications`);
  const readAll = boss43.locator('[data-testid=read-all]');
  await boss43.locator('[data-testid=read-switch]').first().waitFor({ timeout: 10000 });
  await boss43.waitForTimeout(500);
  if (await readAll.count()) await readAll.click();
  await readAll.waitFor({ state: 'detached', timeout: 10000 });
  const bellGone = await boss43
    .locator('[data-testid=bell-count]')
    .first()
    .waitFor({ state: 'detached', timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  const firstSwitch = boss43.locator('[data-testid=read-switch]').first();
  await firstSwitch.click();
  const oneUnread = await boss43
    .locator('[data-testid=bell-count]:has-text("1")')
    .first()
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  await firstSwitch.click();
  log(
    '46 plan editor: saved shown:',
    /saved plan/.test(cleanText),
    '| change marked not saved:',
    /Not saved yet/.test(dirtyText),
    '| asked before switching:',
    asked,
    '| kept:',
    stillMina,
    '| undo:',
    backClean,
    '| mark all read:',
    bellGone,
    '| one back to unread:',
    oneUnread,
  );
  if (
    !/saved plan/.test(cleanText) ||
    !/Not saved yet/.test(dirtyText) ||
    !asked ||
    !stillMina ||
    !backClean ||
    !bellGone ||
    !oneUnread
  )
    throw new Error('Unsaved plan warning or notification switches failed');

  // 47. Decided 2026-11-30: recipes. The admin writes a product's recipe with a photo, a rule and
  // steps with timers (one runs on its own); an employee cooks it twice at once on the kitchen
  // screen, a timer rings and is stopped, and a cook is finished.
  // Start from a product without a recipe (earlier runs leave theirs behind).
  const recipes47 = (await callAs(sunriseOrg, 'GET', '/recipes')).items;
  const products47 = (await callAs(sunriseOrg, 'GET', '/products')).items;
  let free47 = products47.find((p) => !recipes47.some((r) => r.productId === p.id));
  if (!free47) {
    const old = recipes47.find((r) => r.title.startsWith('Test recipe'));
    if (old) await callAs(sunriseOrg, 'DELETE', `/recipes/${old.id}`);
    free47 = products47.find((p) => p.id === old?.productId) ?? products47[0];
  }
  const boss47 = await as(b, 'admin@sunrise.test', { width: 390, height: 844 });
  await boss47.goto(`${W}/app/recipes/edit?product=${free47.id}`);
  const title47 = `Test recipe ${Date.now() % 100000}`;
  await boss47.locator('label:has-text("Recipe name") input').fill(title47);
  await boss47.locator('label:has-text("Pieces one batch makes") input').fill('12');
  // A photo for the recipe.
  const png47 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  await boss47
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png47 });
  await boss47.locator('.recipe-media-item img').first().waitFor({ timeout: 15000 });
  await boss47.locator('button:has-text("Add an ingredient")').click();
  await boss47.locator('.ing-row input[aria-label="Name"]').fill('Flour');
  await boss47.locator('.ing-row input[aria-label="Amount"]').fill('500');
  await boss47.locator('.ing-row input[aria-label="Unit"]').fill('g');
  await boss47.locator('button:has-text("Add a rule")').click();
  await boss47.locator('input[aria-label="Rule"]').fill('Oven at 220 °C');
  const steps47 = boss47.locator('[data-testid=step-edit]');
  await steps47.nth(0).locator('input[aria-label="Step name"]').fill('Mix');
  await boss47.locator('button:has-text("Add a step")').click();
  await steps47.nth(1).locator('input[aria-label="Step name"]').fill('Proof');
  await steps47.nth(1).locator('input[aria-label="Seconds"]').fill('4');
  await steps47.nth(1).locator('label:has-text("Runs on its own") input').check();
  await boss47.locator('button:has-text("Add a step")').click();
  await steps47.nth(2).locator('input[aria-label="Step name"]').fill('Bake');
  await steps47.nth(2).locator('input[aria-label="Minutes"]').fill('20');
  await boss47.locator('[data-testid=save-recipe]').click();
  await boss47.locator('[data-testid=toast]:has-text("Recipe added")').waitFor({ timeout: 10000 });
  const saved47 = (await callAs(sunriseOrg, 'GET', '/recipes')).items.find(
    (r) => r.title === title47,
  );
  // Shown on the product's row.
  await boss47.goto(`${W}/app/products`);
  const onProducts47 = await boss47
    .locator('[data-testid=product-recipe]')
    .first()
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);

  // An employee cooks it twice at once.
  const mina47 = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await mina47.goto(`${W}/app/recipes/${saved47.id}`);
  await mina47.locator('button[aria-label="More batches"]').click();
  await mina47.locator('[data-testid=start-cooking]').click();
  await mina47.waitForURL('**/app/recipes/cook', { timeout: 15000 });
  await mina47.locator('[data-testid=run-card]').first().waitFor({ timeout: 10000 });
  await mina47.locator('select[aria-label="Recipe"]').selectOption(saved47.id);
  await mina47.locator('.start-cook button:has-text("Start")').click();
  await mina47.waitForFunction(
    () => document.querySelectorAll('[data-testid=run-card]').length >= 2,
    null,
    { timeout: 10000 },
  );
  const cards47 = await mina47.locator('[data-testid=run-card]').count();
  // Next on the first: the Proof timer (4 s) starts, then rings.
  await mina47.locator('[data-testid=run-card]').first().locator('[data-testid=next-step]').click();
  await mina47.locator('[data-testid=timer]').first().waitFor({ timeout: 10000 });
  const rang47 = await mina47
    .locator('.timer.ring')
    .first()
    .waitFor({ timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  const upNext47 = await mina47.locator('[data-testid=up-next]').innerText();
  await mina47.screenshot({ path: require('node:path').join(OUT, 'flow-kitchen.png') });
  await mina47.locator('.timer.ring button:has-text("Stop alarm")').first().click();
  await mina47.locator('.timer.ring').first().waitFor({ state: 'detached', timeout: 10000 });
  // Stop both cooks so the next run starts clean.
  for (const run of (await callAs(await apiLogin('mina@sunrise.test'), 'GET', '/recipe-runs'))
    .items)
    if (run.status === 'cooking') await callAs(sunriseOrg, 'POST', `/recipe-runs/${run.id}/stop`);
  log(
    '47 recipe saved with photo:',
    Boolean(saved47),
    '| on Products:',
    onProducts47,
    '| cooking at once:',
    cards47,
    '| timer rang:',
    rang47,
    '| up next:',
    upNext47.slice(0, 60),
  );
  if (!saved47 || !onProducts47 || cards47 < 2 || !rang47 || !/done/.test(upNext47))
    throw new Error('Recipes failed');

  // 48. Decided 2026-11-30: a repeating task can be edited (name, who, how often).
  const today48 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  const name48 = `Clean the oven ${Date.now() % 100000}`;
  await callAs(sunriseOrg, 'POST', '/recurring-tasks', {
    title: name48,
    forAll: true,
    frequency: 'weekly',
    weekdays: [0, 2],
    startDate: today48,
  });
  await boss47.goto(`${W}/app/tasks`);
  await boss47.locator('[role=tab]:has-text("Repeating")').click();
  const card48 = boss47.locator('section.card', { hasText: name48 });
  await card48.locator('button:has-text("Edit")').click();
  await card48
    .locator('[data-testid=task-form] label:has-text("Title") input')
    .fill(`${name48} well`);
  await card48
    .locator('[data-testid=task-form] label:has-text("Repeat") select')
    .selectOption('daily');
  await card48.locator('[data-testid=task-form] button:has-text("Save")').click();
  await boss47
    .locator('[data-testid=toast]:has-text("Repeating task saved")')
    .waitFor({ timeout: 10000 });
  const rule48 = (await callAs(sunriseOrg, 'GET', '/recurring-tasks')).items.find((r) =>
    r.title.startsWith(name48),
  );
  // Pause it so test runs do not pile up tasks.
  await fetch(`${W}/api/v1/recurring-tasks/${rule48.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${sunriseOrg}`,
      'Content-Type': 'application/json',
      'X-Organization-Id': sunriseId,
      'If-Match': String(rule48.version),
    },
    body: JSON.stringify({ active: false, endDate: today48 }),
  });
  log('48 repeating task edited ->', rule48?.title, '|', rule48?.frequency);
  if (rule48?.title !== `${name48} well` || rule48?.frequency !== 'daily')
    throw new Error('Editing a repeating task failed');

  // 49. Decided 2026-11-30: an employee's tasks stay pinned on Output; one not done by its day is
  // flagged red, and "Do it" opens it on Tasks.
  const minaId49 = (await callAs(await apiLogin('mina@sunrise.test'), 'GET', '/me')).id;
  const yesterday49 = new Date(Date.now() + 9 * 3600000 - 86400000).toISOString().slice(0, 10);
  const task49 = await callAs(sunriseOrg, 'POST', '/tasks', {
    title: `Wash trays ${Date.now() % 100000}`,
    assigneeIds: [minaId49],
    dueDate: yesterday49,
  });
  const mina49 = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await mina49.goto(`${W}/app/output`);
  const pinned49 = mina49.locator('[data-testid=pinned-tasks]');
  // At most three are pinned (today's first, then the latest missed); older ones are on Tasks.
  const shown49 = await pinned49
    .locator('li', { hasText: task49.title })
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!shown49) {
    await pinned49.locator('[data-testid=pinned-more]').click();
    await mina49.waitForURL('**/app/tasks', { timeout: 10000 });
  }
  const row49 = shown49
    ? pinned49.locator('li', { hasText: task49.title })
    : mina49.locator(`#task-${task49.id}`);
  const flagged49 = await row49
    .locator(shown49 ? '.flag-text' : '.pill.bad')
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  if (shown49) {
    await row49.locator('a:has-text("Do it")').click();
    await mina49.waitForURL(`**/app/tasks#task-${task49.id}`, { timeout: 10000 });
  }
  const opened49 = await mina49
    .locator(`#task-${task49.id}.task-overdue`)
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  // Move it far ahead so test runs do not pile up late tasks.
  await fetch(`${W}/api/v1/tasks/${task49.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${sunriseOrg}`,
      'Content-Type': 'application/json',
      'X-Organization-Id': sunriseId,
      'If-Match': String(task49.version),
    },
    body: JSON.stringify({ dueDate: '2099-12-31' }),
  });
  log(
    '49 pinned task flagged on Output:',
    flagged49,
    '| among the three:',
    shown49,
    '| opens on Tasks:',
    opened49,
  );
  if (!flagged49 || !opened49) throw new Error('Pinned tasks failed');

  // 50. Decided 2026-11-30: with location refused, Start shift says so at once and offers
  // "Turn on location" instead of freezing.
  const noLoc = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await signIn(noLoc, W, dil.email);
  await noLoc.goto(`${W}/app`);
  await noLoc.locator('button:has-text("Start shift")').click();
  const off50 = await noLoc
    .locator('[data-testid=location-off] button:has-text("Turn on location")')
    .waitFor({ timeout: 25000 })
    .then(() => true)
    .catch(() => false);
  const stuck50 = await noLoc.locator('[data-testid=locating]').count();
  log('50 location refused -> told with a button:', off50, '| still checking:', stuck50 > 0);
  if (!off50 || stuck50) throw new Error('Location refused handling failed');

  // 51. Decided 2026-12-01: an admin deletes a punch an admin added by mistake.
  const boss51 = await as(b, 'admin@sunrise.test');
  await boss51.goto(`${W}/app/shifts`);
  const day51 = new Date(Date.now() + 9 * 3600000 - 4 * 86400000).toISOString().slice(0, 10);
  await boss51.selectOption('#punch-editor select[aria-label="Employee"]', { label: 'Mina Park' });
  await boss51.fill('#punch-editor input[aria-label="Shift date"]', day51);
  await boss51.waitForTimeout(1000);
  const before51 = await boss51.locator('#punch-editor [data-testid=delete-punch]').count();
  await boss51.selectOption('#punch-editor select[aria-label="Punch type"]', 'start');
  await boss51.fill('#punch-editor input[aria-label="Punch time"]', `${day51}T20:35`);
  await boss51.click('#punch-editor button:has-text("Add")');
  await boss51.locator('[data-testid=toast]:has-text("Punch added.")').first().waitFor();
  // Decided 2026-12-02: once added, choosing another day asks nothing (nothing is unsaved).
  await boss51.fill('#punch-editor input[aria-label="Shift date"]', day51.replace(/\d\d$/, '01'));
  const asked51 = await boss51
    .locator('.confirm-box')
    .waitFor({ timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (asked51) await boss51.locator('.confirm-box button.ghost').click();
  await boss51.fill('#punch-editor input[aria-label="Shift date"]', day51);
  await boss51.waitForTimeout(1000);
  await boss51.waitForFunction(
    (n) => document.querySelectorAll('#punch-editor [data-testid=delete-punch]').length > n,
    before51,
    { timeout: 10000 },
  );
  await boss51.locator('#punch-editor [data-testid=delete-punch]').last().click();
  await confirmInPage(boss51);
  await boss51.locator('[data-testid=toast]:has-text("Punch deleted.")').first().waitFor();
  const after51 = await boss51
    .waitForFunction(
      (n) => document.querySelectorAll('#punch-editor [data-testid=delete-punch]').length === n,
      before51,
      { timeout: 10000 },
    )
    .then(() => true)
    .catch(() => false);
  log('51 added punch deleted:', after51, '| asked about unsaved changes after adding:', asked51);
  if (!after51 || asked51) throw new Error('Deleting an added punch failed');

  // 52. Decided 2026-12-02: any employee logs a voluntary task with a camera photo; it shows on
  // Done for today with a Voluntary pill, the admin is told who did what, and Done steps day by
  // day. A voluntary task whose camera was closed is removed with Cancel.
  // A title of its own each run: earlier runs' tasks stay in the database.
  const title52 = `Polished the display glass ${Date.now() % 100000}`;
  const mina52 = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await mina52.goto(`${W}/app/tasks`);
  await mina52.click('[data-testid=add-voluntary]');
  await mina52.fill('[data-testid=voluntary-form] input', title52);
  const [chooser52] = await Promise.all([
    mina52.waitForEvent('filechooser'),
    mina52.click('[data-testid=voluntary-form] button:has-text("Take photo and log it")'),
  ]);
  await chooser52.setFiles(require('node:path').join(__dirname, '../public/logo.png'));
  await mina52.locator('[data-testid=toast]:has-text("Logged with a photo")').first().waitFor();
  const card52 = mina52.locator('[data-testid=task-card]', {
    hasText: title52,
  });
  await card52.locator('.pill:has-text("Voluntary")').waitFor({ timeout: 10000 });
  await card52.locator('img.photo').waitFor();
  const onDone52 = await mina52.locator('[role=tab][aria-selected=true]').innerText();
  // The camera closed without a picture: the task waits, and Cancel removes it.
  await mina52.click('[data-testid=add-voluntary]');
  await mina52.fill('[data-testid=voluntary-form] input', 'Oops typo');
  await Promise.all([
    mina52.waitForEvent('filechooser'),
    mina52.click('[data-testid=voluntary-form] button:has-text("Take photo and log it")'),
  ]);
  await mina52.locator('text=Saved without a photo yet').waitFor();
  await mina52.click('[data-testid=voluntary-form] button:has-text("Cancel")');
  await mina52.locator('[data-testid=voluntary-form]').waitFor({ state: 'detached' });
  await mina52.click('[role=tab]:has-text("Open")');
  await mina52.waitForTimeout(1500);
  const leftover52 = await mina52.locator('h2:has-text("Oops typo")').count();
  // The admin: told who did it; Done today lists it; ‹ goes back to an earlier day with done tasks.
  const boss52 = await as(b, 'admin@sunrise.test');
  await boss52.goto(`${W}/app/notifications`);
  const notice52 = await boss52
    .locator(`text=Mina Park did on their own: ${title52}`)
    .first()
    .waitFor({ timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  await boss52.goto(`${W}/app/tasks`);
  await boss52.click('[role=tab]:has-text("Done")');
  await boss52.locator(`h2:has-text("${title52}")`).waitFor();
  const count52 = await boss52.locator('[data-testid=done-day] .muted').innerText();
  const back52 = boss52.locator(
    '[data-testid=done-day] button[aria-label="Earlier day with done tasks"]',
  );
  const canGoBack52 = await back52.isEnabled();
  if (canGoBack52) {
    await back52.click();
    await boss52.locator('[data-testid=done-day] b:not(:has-text("Today"))').waitFor();
  }
  await boss52.screenshot({ path: require('node:path').join(OUT, 'flow-done-by-day.png') });
  log(
    '52 voluntary logged; tab after:',
    onDone52,
    '| leftover after cancel:',
    leftover52,
    '| admin notice:',
    notice52,
    '| done today:',
    count52,
    '| earlier day:',
    canGoBack52,
  );
  if (!onDone52.includes('Done') || leftover52 || !notice52)
    throw new Error('Voluntary task flow failed');

  // 53. Decided 2026-12-03: a bakery admin connects a Telegram group for one contractor in
  // Settings; /connect sent in the group (here posted to the webhook as Telegram would) shows it in
  // the list; Disconnect removes it. Needs an API started with a bot token and webhook secret
  // (TELEGRAM_WEBHOOK_SECRET in this run's environment); otherwise the step only checks the section.
  const boss53 = await as(b, 'admin@sunrise.test');
  await boss53.goto(`${W}/app/settings`);
  const tg53 = boss53.locator('[data-testid=telegram-groups]');
  await tg53.waitFor();
  const secret53 = process.env.TELEGRAM_WEBHOOK_SECRET;
  let listed53 = 'skipped (no bot on this API)';
  let gone53 = true;
  if (secret53 && (await tg53.locator('button:has-text("Make a connect code")').count())) {
    const select53 = tg53.locator('[data-testid=telegram-group-contractor]');
    // The contractors load after the section; wait for them so a contractor's group is made.
    await select53
      .locator('option:nth-child(2)')
      .waitFor({ state: 'attached', timeout: 10000 })
      .catch(() => {});
    const options53 = await select53.locator('option').count();
    if (options53 > 1) await select53.selectOption({ index: 1 });
    await tg53.locator('button:has-text("Make a connect code")').click();
    const command53 = await tg53.locator('[data-testid=telegram-group-command]').inputValue();
    const title53 = `E2E orders ${Date.now() % 100000}`;
    const hook53 = await fetch(`${W}/api/v1/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret53 },
      body: JSON.stringify({
        update_id: Date.now() % 1000000,
        message: {
          message_id: 1,
          text: command53,
          chat: { id: -100000 - (Date.now() % 100000), type: 'supergroup', title: title53 },
          from: { id: 42, username: 'e2e' },
        },
      }),
    });
    if (!hook53.ok) throw new Error(`Telegram webhook answered ${hook53.status}`);
    await boss53.reload();
    const row53 = boss53.locator('[data-testid=telegram-group]', { hasText: title53 });
    listed53 = await row53.innerText({ timeout: 10000 });
    await boss53.screenshot({ path: require('node:path').join(OUT, 'flow-telegram-groups.png') });
    await row53.locator('.more-btn').click();
    await row53.locator('.more-list button:has-text("Disconnect")').click();
    await confirmInPage(boss53);
    gone53 = await row53
      .waitFor({ state: 'detached', timeout: 10000 })
      .then(() => true)
      .catch(() => false);
  }
  log('53 telegram group:', listed53.replace(/\s+/g, ' '), '| disconnected:', gone53);
  if (!gone53) throw new Error('Telegram group flow failed');

  // 54. Decided 2026-12-03: Output starts with the product boxes, the day's numbers sit under
  // them; the look is chosen in Settings, stays after a reload, and Modern is the default
  // (decided 2026-12-03; Classic was the default before).
  const p54 = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await p54.goto(`${W}/app/output`);
  const form54 = await p54.locator('#output-form').boundingBox({ timeout: 10000 });
  const sum54 = p54.locator('[data-testid=output-summary]');
  const summaryBelow54 =
    !(await sum54.count()) || (await sum54.boundingBox()).y > form54.y + form54.height;
  const pinned54 = await p54.locator('.pinned-list li').count();
  await p54.goto(`${W}/app/settings`);
  const default54 = await p54.evaluate(() => document.documentElement.dataset.theme ?? 'classic');
  await p54.locator('[data-testid=theme-picker] [data-theme-id=night]').click();
  await p54.reload();
  await p54.locator('[data-testid=theme-picker]').waitFor();
  const kept54 = await p54.evaluate(() => document.documentElement.dataset.theme);
  const bg54 = await p54.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await p54.screenshot({ path: require('node:path').join(OUT, 'flow-theme-night.png') });
  await p54.locator('[data-testid=theme-picker] [data-theme-id=modern]').click();
  await p54.reload();
  await p54.locator('[data-testid=theme-picker]').waitFor();
  const back54 = await p54.evaluate(() => document.documentElement.dataset.theme ?? 'classic');
  log(
    '54 output order ok:',
    summaryBelow54,
    '| pinned:',
    pinned54,
    '| theme',
    default54,
    '→',
    kept54,
    bg54,
    '→',
    back54,
  );
  if (
    !summaryBelow54 ||
    pinned54 > 3 ||
    default54 !== 'modern' ||
    kept54 !== 'night' ||
    back54 !== 'modern'
  )
    throw new Error('Output order or theme flow failed');

  // 55. Decided 2026-12-03: ingredient orders have their own page (More), apart from Tasks.
  // Mina asks for an ingredient; asking again is refused, so she changes the amount instead; the
  // Today tile carries a red mark and opens the page; the admin buys it, Mina is told and confirms
  // it arrived; "Remind again" waits an hour; Tasks does not list ingredient orders.
  const mina55 = await apiLogin('mina@sunrise.test');
  const busy55 = new Set(
    (await callAs(sunriseOrg, 'GET', '/ingredient-orders?status=requested')).items.map(
      (o) => o.ingredient.id,
    ),
  );
  const ing55 = (await callAs(sunriseOrg, 'GET', '/ingredients')).items.find(
    (i) => !busy55.has(i.id),
  );
  if (!ing55) throw new Error('Every ingredient already has an open order');
  const note55 = `e2e ${Date.now() % 100000}`;
  const asked55 = await callAs(mina55, 'POST', '/ingredient-orders', {
    ingredientId: ing55.id,
    quantity: 2,
    note: note55,
  });
  if (!asked55.id) throw new Error(`Ingredient order not created: ${JSON.stringify(asked55)}`);
  const twice55 = await callAs(mina55, 'POST', '/ingredient-orders', {
    ingredientId: ing55.id,
    quantity: 1,
  });
  const boss55 = await as(b, 'admin@sunrise.test');
  await boss55.goto(`${W}/app`);
  const tile55 = boss55.locator('a.kpi[href="/app/ingredient-orders"]');
  const mark55 = await tile55.locator('[data-testid=kpi-mark]').innerText();
  await tile55.click();
  await boss55.waitForURL(/\/app\/ingredient-orders$/);
  const p55 = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await p55.goto(`${W}/app/more`);
  await p55.locator('a[href="/app/ingredient-orders"]:visible').first().click();
  await p55.waitForURL(/\/app\/ingredient-orders$/);
  const mine55 = p55.locator(`[data-testid=ing-order]:has-text("${note55}")`);
  const remindWaits55 = await mine55.locator('[data-testid=io-remind]').isDisabled();
  await mine55.locator('button:has-text("Change amount")').click();
  await mine55.locator('input.qty').fill('3');
  await mine55.locator('button:has-text("Save")').click();
  await mine55.locator('text=3 packs').waitFor();
  await boss55.reload();
  const row55 = boss55.locator(`[data-testid=ing-order]:has-text("${note55}")`);
  await boss55
    .locator(`[data-testid=ing-to-buy] [data-testid=ing-order]:has-text("${note55}")`)
    .waitFor();
  await row55.locator('button:has-text("Bought")').click();
  await boss55
    .locator(`[data-testid=ing-bought] [data-testid=ing-order]:has-text("${note55}")`)
    .waitFor();
  await boss55.screenshot({ path: require('node:path').join(OUT, 'flow-ingredient-orders.png') });
  const told55 = (await callAs(mina55, 'GET', '/notifications?unread=true')).items.some(
    (n) => n.type === 'ingredient.fulfilled' && n.payload.ingredientOrderId === asked55.id,
  );
  await p55.reload();
  await p55
    .locator(`[data-testid=ing-bought] [data-testid=ing-order]:has-text("${note55}")`)
    .locator('button:has-text("Arrived and checked")')
    .click();
  await p55
    .locator(`[data-testid=ing-bought] [data-testid=ing-order]:has-text("${note55}")`)
    .waitFor({ state: 'detached' });
  await p55.screenshot({
    path: require('node:path').join(OUT, 'flow-ingredient-orders-phone.png'),
    fullPage: true,
  });
  const final55 = (await callAs(sunriseOrg, 'GET', '/ingredient-orders')).items.find(
    (o) => o.id === asked55.id,
  );
  await boss55.goto(`${W}/app/tasks`);
  await boss55.locator('.page h1').waitFor();
  await boss55.waitForLoadState('networkidle');
  const inTasks55 = await boss55.locator(`text=packs of ${ing55.name}`).count();
  log(
    '55 ingredient orders:',
    ing55.name,
    '| asked twice:',
    twice55.error?.code,
    '| red mark:',
    mark55,
    '| remind waits:',
    remindWaits55,
    '| told bought:',
    told55,
    '| final:',
    final55?.status,
    final55?.quantity,
    final55?.checkedBy?.name,
    '| in tasks:',
    inTasks55,
  );
  if (
    twice55.error?.code !== 'ALREADY_ORDERED' ||
    !(Number(mark55) >= 1) ||
    !remindWaits55 ||
    !told55 ||
    final55?.status !== 'checked' ||
    final55?.quantity !== 3 ||
    inTasks55
  )
    throw new Error('Ingredient orders flow failed');

  // 56. Decided 2026-12-03: a back arrow at the top left of every page. On a phone, an accidental
  // tap on Orders is undone with it; with no page before (opened directly) it goes one level up.
  const p56 = await as(b, 'admin@sunrise.test', { width: 390, height: 844 });
  await p56.goto(`${W}/app`);
  await p56.locator('.page-head h1').waitFor();
  const onHome56 = await p56.locator('.topbar [data-testid=back]').count();
  await p56.locator('.tabbar a[href="/app/orders"]').click();
  await p56.waitForURL(/\/app\/orders$/);
  await p56.locator('.topbar [data-testid=back]').click();
  await p56.waitForURL(/\/app$/);
  // A bakery admin's New order page has no title (contractors place orders); the arrow is there.
  await p56.goto(`${W}/app/orders/new`);
  await p56.locator('.topbar [data-testid=back]').click();
  await p56.waitForURL(/\/app\/orders$/);
  const d56 = await as(b, 'admin@sunrise.test');
  await d56.goto(`${W}/app/deliveries`);
  const desk56 = await d56
    .locator('.page-head [data-testid=back]')
    .waitFor({ timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  log(
    '56 back arrow: on fresh home',
    onHome56,
    '| phone back ok | wide screen beside title:',
    desk56,
  );
  if (onHome56 || !desk56) throw new Error('Back arrow failed');

  // 57. Decided 2026-12-04: the top message is smaller and can be swiped away (up or sideways)
  // or tapped closed before it goes by itself.
  const refuse57 = (m) =>
    p56.evaluate((msg) => {
      window.dispatchEvent(
        new CustomEvent('manorg:api-refused', { detail: { message: msg, status: 400 } }),
      );
    }, m);
  const swipe57 = async (m, dx, dy) => {
    await refuse57(m);
    const t57 = p56.locator(`[data-testid=toast]:has-text("${m}")`);
    await t57.waitFor();
    const r = await t57.boundingBox();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    await p56.mouse.move(x, y);
    await p56.mouse.down();
    for (let i = 1; i <= 6; i++) await p56.mouse.move(x + (dx * i) / 6, y + (dy * i) / 6);
    await p56.mouse.up();
    // Errors stay 7 s by themselves; gone well before that means the swipe took it.
    await t57.waitFor({ state: 'detached', timeout: 2000 });
    return Math.round(r.height);
  };
  const tall57 = await swipe57('Swipe up test', 0, -80);
  await swipe57('Swipe side test', 120, 0);
  await refuse57('Small drag test');
  const k57 = p56.locator('[data-testid=toast]:has-text("Small drag test")');
  const box57 = await k57.boundingBox();
  await p56.mouse.move(box57.x + 40, box57.y + 20);
  await p56.mouse.down();
  await p56.mouse.move(box57.x + 55, box57.y + 20);
  await p56.mouse.up();
  await p56.waitForTimeout(500);
  const stays57 = await k57.isVisible();
  await k57.click();
  await k57.waitFor({ state: 'detached', timeout: 2000 });
  log(
    '57 top message: height',
    tall57,
    '| swipe up/side closes | small drag springs back:',
    stays57,
    '| tap closes',
  );
  if (tall57 > 72 || !stays57) throw new Error('Top message swipe failed');

  // 58. Decided 2026-12-04: who did a task is big and bold; the admin reacts and comments, the
  // person who did it is told, opens the task from the notice and answers.
  const mina58 = await apiLogin('mina@sunrise.test');
  const minaId58 = (
    await (await fetch(`${W}/api/v1/me`, { headers: { Authorization: `Bearer ${mina58}` } })).json()
  ).id;
  const day58 = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const title58 = `Wash the trays ${Date.now() % 100000}`;
  const task58 = await callAs(sunriseOrg, 'POST', '/tasks', {
    title: title58,
    assigneeId: minaId58,
    dueDate: day58,
  });
  const tok58 = await callAs(mina58, 'POST', `/tasks/${task58.id}/capture-token`);
  const form58 = new FormData();
  form58.append('captureToken', tok58.captureToken);
  form58.append(
    'photo',
    new Blob(
      [require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/logo.png'))],
      {
        type: 'image/png',
      },
    ),
    'camera.png',
  );
  const done58 = await fetch(`${W}/api/v1/tasks/${task58.id}/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${mina58}`, 'X-Organization-Id': sunriseId },
    body: form58,
  });
  if (!done58.ok) throw new Error(`Task 58 not done: ${done58.status}`);
  const card58 = (p) => p.locator(`#task-${task58.id}`);
  await p56.goto(`${W}/app/tasks?done=${day58}#task-${task58.id}`);
  await card58(p56).locator('[data-testid=done-by]').waitFor();
  const look58 = await card58(p56)
    .locator('[data-testid=done-by] b')
    .evaluate((el) => {
      const c = getComputedStyle(el);
      return { size: parseFloat(c.fontSize), weight: Number(c.fontWeight), text: el.textContent };
    });
  await card58(p56).locator('[data-testid=react-clap]').click();
  await card58(p56).locator('[data-testid=react-clap][aria-pressed=true]').waitFor();
  await card58(p56).locator('[data-testid=task-comment-open]').click();
  await card58(p56).locator('.tfb-form input').fill('Corners next time, please.');
  await card58(p56).locator('.tfb-form button').click();
  await card58(p56).locator('[data-testid=task-comment]').first().waitFor();
  const minaPage58 = await as(b, 'mina@sunrise.test', { width: 390, height: 844 });
  await minaPage58.goto(`${W}/app/notifications`);
  const notice58 = minaPage58.locator(`[data-testid=notification]:has-text("${title58}")`);
  await notice58.first().waitFor();
  const notices58 = await notice58.allInnerTexts();
  await minaPage58
    .locator(`[data-testid=notification]:has-text("commented on ${title58}")`)
    .first()
    .click();
  await minaPage58.waitForURL(new RegExp(`/app/tasks\\?done=${day58}#task-${task58.id}`));
  await card58(minaPage58).locator('[data-testid=task-comment]').first().waitFor();
  const reacted58 = await card58(minaPage58).locator('[data-testid=reacted-by]').innerText();
  await card58(minaPage58).locator('.tfb-form input').fill('OK, will do.');
  await card58(minaPage58).locator('.tfb-form button').click();
  await card58(minaPage58).locator('[data-testid=task-comment]').nth(1).waitFor();
  const adminInbox58 = await callAs(sunriseOrg, 'GET', '/notifications');
  const replyTold58 = adminInbox58.items.some(
    (n) => n.type === 'task.comment' && n.payload.taskId === task58.id,
  );
  log(
    '58 task feedback: done by',
    look58.text,
    `${look58.size}px/${look58.weight}`,
    '| mina told:',
    notices58.length,
    '| she sees:',
    reacted58,
    '| reply reached admin:',
    replyTold58,
  );
  await minaPage58.screenshot({ path: require('node:path').join(OUT, 'flow-task-feedback.png') });
  if (
    look58.size < 17 ||
    look58.weight < 700 ||
    notices58.length < 2 ||
    !reacted58.includes('👏') ||
    !replyTold58
  )
    throw new Error('Task feedback failed');

  // 59. Decided 2026-12-04: the bell opens Notifications; tapped again it closes them and goes
  // back to the page before (Today when there is none).
  await p56.goto(`${W}/app/orders`);
  await p56.locator('.page-head h1').waitFor();
  await p56.locator('.topbar [data-testid=bell]').click();
  await p56.waitForURL(/\/app\/notifications$/);
  const pressed59 = await p56.locator('.topbar [data-testid=bell]').getAttribute('aria-current');
  await p56.locator('.topbar [data-testid=bell]').click();
  await p56.waitForURL(/\/app\/orders$/);
  await p56.goto(`${W}/app/notifications`);
  await p56.locator('.page-head h1').waitFor();
  await p56.locator('.topbar [data-testid=bell]').click();
  await p56.waitForURL(/\/app$/);
  log(
    '59 bell: opens notifications, shown open:',
    pressed59,
    '| again: back to Orders | direct visit: to Today',
  );
  if (pressed59 !== 'page') throw new Error('Bell not shown open');
  await b.close();
})().catch((e) => {
  console.error('FAILED', e.message.slice(0, 400));
  process.exit(1);
});
