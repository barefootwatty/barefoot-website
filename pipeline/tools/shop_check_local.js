// DRAFT shop checks, saved from the 1 Dec 2026 Walkabout job (Founding sold out, Christmas order-by wording).
// NOT wired into prelaunch_audit.py or the Site check yet, and the expected words below are typed in by hand:
// the next job is to turn this into a proper tool that reads the expected words from the shop settings.
// It only ever talks to a local copy of the site: every outside request (Meta pixel, YouTube, the live checkout)
// is blocked, and the checkout's answer is fed in from a saved file.
//
// Run from the repo root (needs Node and Playwright with Chromium):
//   mkdir -p /tmp/shopcheck
//   curl -s https://barefootfishingsafaris.com.au/api/walkabout-checkout -o /tmp/shopcheck/live-answer.json
//   python3 -m http.server 8765 --bind 127.0.0.1 &
//   node pipeline/tools/shop_check_local.js http://127.0.0.1:8765 . /tmp/shopcheck
// Screenshots land in the out-dir. Gotchas learned the hard way are marked "NB" below.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2], REPO = process.argv[3], OUT = process.argv[4];
// The live shop's real answer, read from the live site (read-only) on 1 Dec 2026.
const LIVE = JSON.parse(fs.readFileSync(path.join(OUT, 'live-answer.json'), 'utf8'));

let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra && !cond ? '\n        ' + extra : '')); };

// Watches what a visitor could see, from first paint on. Stores every distinct value.
const WATCH = () => {
  window.__seen = {};
  const vis = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hidden) return false; return true; };
  const snap = () => {
    if (!document.body) return;
    const put = (k, v) => { (window.__seen[k] = window.__seen[k] || {})[v] = 1; };
    document.querySelectorAll('[data-price]').forEach(el => put('price:' + el.getAttribute('data-price'), el.textContent));
    document.querySelectorAll('[data-note]').forEach(el => put('note:' + el.getAttribute('data-note'), el.textContent));
    document.querySelectorAll('[data-buy-label]').forEach(el => put('label', el.textContent));
    document.querySelectorAll('[data-after-heading]').forEach(el => put('heading', vis(el) ? el.textContent : '(hidden)'));
    document.querySelectorAll('[data-founding-only]').forEach(el => put('foundingBlocks', vis(el) ? 'SHOWING' : 'hidden'));
    document.querySelectorAll('[data-after-founding]').forEach(el => put('afterBlocks', vis(el) ? 'showing' : 'HIDDEN'));
    const post = document.getElementById('cart-post'); if (post) put('postage', post.textContent);
    // every visible line that mentions Founding
    (document.body.innerText || '').split('\n').forEach(line => { if (/founding/i.test(line)) put('foundingLines', line.trim()); });
  };
  new MutationObserver(snap).observe(document, {subtree: true, childList: true, characterData: true, attributes: true});
  document.addEventListener('readystatechange', snap);
  document.addEventListener('DOMContentLoaded', snap);
  window.__snap = snap;
};

async function newPage(browser, opts = {}, api, files) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 } }, opts));
  const page = await ctx.newPage();
  // Nothing leaves this machine: no pixel, no YouTube, no live checkout.
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(BASE).origin) return route.abort();
    if (u.pathname === '/api/walkabout-checkout') return api(route);
    if (files && files[u.pathname] != null) return route.fulfill({ status: 200, contentType: u.pathname.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: files[u.pathname] });
    return route.continue();
  });
  return { ctx, page };
}
const answer = (body, delay = 0) => async (route) => { if (delay) await new Promise(r => setTimeout(r, delay)); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }); };
const fail = () => (route) => route.abort();
const seen = async (page) => { await page.evaluate(() => window.__snap()); const s = await page.evaluate(() => window.__seen); const o = {}; for (const k in s) o[k] = Object.keys(s[k]); return o; };
const BAD = /\$295|\$550|founding price|founding rods|first hundred are founding|every founding rod|free \(founding/i;
const flashReport = (s) => {
  const bad = [];
  for (const k in s) for (const v of s[k]) if (BAD.test(v) || v === 'SHOWING' || v === 'HIDDEN') bad.push(k + ' = "' + v + '"');
  const other = (s.foundingLines || []).filter(l => l !== 'The Founding hundred have sold.');
  other.forEach(l => { if (!bad.some(b => b.includes(l))) bad.push('visible line: "' + l + '"'); });
  return bad;
};

(async () => {
  const browser = await chromium.launch();

  // ---------- 0. The check itself: the page as it was before 1 Dec 2026 (commit cbcc99a) must be caught flashing ----------
  // NB needs that commit in the clone (a shallow clone may not have it: git fetch --deepen).
  {
    const base = {
      '/walkabout.html': execFileSync('git', ['-C', REPO, 'show', 'cbcc99a:walkabout.html'], { maxBuffer: 1 << 26 }).toString(),
      '/assets/walkabout-shop.js': execFileSync('git', ['-C', REPO, 'show', 'cbcc99a:assets/walkabout-shop.js']).toString(),
    };
    const { ctx, page } = await newPage(browser, {}, answer(LIVE, 1200), base);
    await page.addInitScript(WATCH);
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    const bad = flashReport(await seen(page));
    ok(bad.length > 0, '0. Control: the page before this change IS caught showing Founding lines while it loads (' + bad.length + ' found)');
    console.log('        e.g. ' + bad.slice(0, 4).join(' | '));
    await ctx.close();
  }

  // ---------- 1. No script at all ----------
  {
    const { ctx, page } = await newPage(browser, { javaScriptEnabled: false }, fail());
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    const t = async (sel) => (await page.locator(sel).first().textContent()).trim();
    ok(await t('[data-price="rod-spin"]') === '$350' && await t('[data-price="pair"]') === '$650' && await t('[data-price="kit"]') === '$750', '1. No script: prices read $350 / $650 / $750');
    const labels = await page.locator('[data-buy-label]').allTextContents();
    ok(labels.length === 2 && labels.every(l => l === 'Get a Walkabout'), '1. No script: header and menu buttons read "Get a Walkabout"', JSON.stringify(labels));
    ok(await t('[data-after-heading]') === 'Get one in time for Christmas.', '1. No script: heading reads "Get one in time for Christmas."');
    const body = await page.locator('body').innerText();
    const lines = body.split('\n').filter(l => /founding/i.test(l)).map(l => l.trim());
    ok(lines.length === 1 && lines[0] === 'The Founding hundred have sold.', '1. No script: the only visible Founding line is "The Founding hundred have sold."', JSON.stringify(lines));
    ok(!/\$295|\$550/.test(body), '1. No script: no $295 or $550 anywhere visible');
    await ctx.close();
  }

  // ---------- 2. No flash: slow answer, failed answer, shop switched off ----------
  for (const [name, api, settle] of [
    ['shop answers slowly (2.5 s)', answer(LIVE, 2500), (p) => p.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 15000 })],
    ['shop does not answer', fail(), (p) => p.waitForTimeout(2500)],
    ['shop says it is closed', answer({ ok: true, open: false, message: 'The checkout is having a moment. Please try again shortly.' }), (p) => p.waitForTimeout(2500)],
  ]) {
    const { ctx, page } = await newPage(browser, {}, api);
    await page.addInitScript(WATCH);
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await settle(page);
    const s = await seen(page);
    const bad = flashReport(s);
    ok(bad.length === 0, '2. No Founding flash when the ' + name, bad.join(' | '));
    ok(JSON.stringify(s['price:rod-spin']) === '["$350"]' && JSON.stringify(s['price:pair']) === '["$650"]' && JSON.stringify(s['price:kit']) === '["$750"]', '   prices only ever read $350 / $650 / $750', JSON.stringify([s['price:rod-spin'], s['price:pair'], s['price:kit']]));
    ok(JSON.stringify(s.label) === '["Get a Walkabout"]' && JSON.stringify(s.heading) === '["Get one in time for Christmas."]', '   buttons and heading never change', JSON.stringify([s.label, s.heading]));
    await ctx.close();
  }

  // ---------- 3. Settled state with the shop's real answer ----------
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    const t = async (sel) => (await page.locator(sel).first().textContent()).trim();
    ok(await t('[data-after-heading]') === 'Get one in time for Christmas.', '3. Heading above the cards: "Get one in time for Christmas."');
    const lis = await page.locator('[data-after-heading] + ul.checklist li').allTextContents();
    ok(JSON.stringify(lis) === JSON.stringify(['The Founding hundred have sold.', 'The Walkabout is still on sale.', 'Every rod comes with a spare tip.', 'Every section can be replaced, so you buy it once and you’ve got it for life.']), '3. Lines under it: Founding line first, the other three unchanged', JSON.stringify(lis));
    const notes = await page.locator('[data-note]').allTextContents();
    ok(notes.length === 3 && notes.every(n => n === 'Order by Monday 7 December for Christmas.'), '3. Note under each of the 3 price cards', JSON.stringify(notes));
    ok(await t('[data-price="rod-spin"]') === '$350' && await t('[data-price="pair"]') === '$650' && await t('[data-price="kit"]') === '$750', '3. Prices $350 / $650 / $750');
    const faq = async (q) => (await page.locator('details', { has: page.locator('summary', { hasText: q }) }).locator('p').innerHTML()).trim();
    ok(await faq('postage') === 'Australia: $25, or $30 Express.<br>New Zealand: $45.<br>Papua New Guinea: $75.<br>Rest of the world: $80. The buyer pays any import taxes.', '3. FAQ postage answer', await faq('postage'));
    ok(await faq('When does it ship') === 'The rods are in Darwin and every one is checked before it ships.<br>Order by Monday 7 December for Parcel Post before Christmas.<br>Orders post between 8 and 10 December.', '3. FAQ shipping answer', await faq('When does it ship'));
    const clockTxt = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ');
    const headTxt = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ');
    ok(/^Order in the next \d+ days? \d\d hrs \d\d min \d\d sec for Parcel Post before Christmas\.$/.test(clockTxt), '3. Countdown line above the cards still shows', clockTxt);
    ok(/ORDER IN THE NEXT/i.test(headTxt) && /FOR PARCEL POST BEFORE CHRISTMAS/i.test(headTxt), '3. Countdown strip in the header still shows', headTxt);
    const a = await page.locator('#founding-clock').innerText(); await page.waitForTimeout(1300); const b = await page.locator('#founding-clock').innerText();
    ok(a !== b, '3. Countdown is ticking');
    const body = await page.locator('body').innerText();
    const lines = body.split('\n').filter(l => /founding/i.test(l)).map(l => l.trim());
    ok(lines.length === 1 && lines[0] === 'The Founding hundred have sold.', '3. Only visible Founding line on the whole page: "The Founding hundred have sold."', JSON.stringify(lines));
    await page.locator('[data-add="rod-spin"]').click();
    const cart = (await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ');
    ok(/\$350/.test(cart) && /Postage \$25 \(Express \$30 at checkout\)/.test(cart) && /Total \$375/.test(cart), '3. Order box: one Spin = $350 + $25 postage = $375', cart.slice(0, 260));
    ok(!(await page.locator('#cart-go').isDisabled()), '3. Go to checkout button is live (not pressed)');
    await ctx.close();
  }

  // ---------- 4. Clock run-out (item 6) ----------
  for (const [when, expectShown] of [['2026-12-07T23:50:00+09:30', true], ['2026-12-08T00:00:30+09:30', false]]) {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date(when) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('#shop-extras').children.length > 0);
    await page.waitForTimeout(600);
    const head = await page.locator('#head-clock').isVisible(), line = await page.locator('#founding-clock').isVisible();
    ok(head === expectShown && line === expectShown, '4. Darwin time ' + when.slice(0, 16).replace('T', ' ') + ': countdown strip and line are ' + (expectShown ? 'showing' : 'gone'), JSON.stringify({ head, line }));
    if (!expectShown) {
      ok(await page.locator('.headbuy').isVisible() && (await page.locator('.headbuy').textContent()) === 'Get a Walkabout', '4. After run-out the header still has the "Get a Walkabout" button');
      const stay = [await page.locator('[data-after-heading]').textContent(), await page.locator('[data-note="pair"]').textContent()];
      console.log('        still on the page after run-out: ' + JSON.stringify(stay));
      await page.screenshot({ path: path.join(OUT, 'after-clock-runs-out-header.png'), clip: { x: 0, y: 0, width: 1440, height: 420 } });
    }
    await ctx.close();
  }
  // ... and the moment it ticks over with the page already open
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date('2026-12-07T23:59:50+09:30') });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    await page.clock.runFor(15000);
    ok(!(await page.locator('#head-clock').isVisible()) && !(await page.locator('#founding-clock').isVisible()), '4. Page left open over midnight Mon 7 Dec: countdown takes itself down');
    await ctx.close();
  }

  // ---------- 5. Widths ----------
  for (const [name, opts] of [['phone-375', { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['laptop-1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }]]) {
    const { ctx, page } = await newPage(browser, Object.assign({ reducedMotion: 'reduce' }, opts), answer(LIVE));
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    const m = await page.evaluate(() => ({ iw: window.innerWidth, sw: document.documentElement.scrollWidth }));
    ok(m.iw === opts.viewport.width && m.sw <= m.iw, '5. ' + name + ': true width ' + m.iw + 'px, no sideways scroll', JSON.stringify(m));
    const btn = await page.locator('.headbuy').boundingBox();
    if (name.startsWith('phone')) {
      // By design (styles.css): on a phone the countdown takes the header button's place; the same button is in the bar at the foot.
      const foot = await page.locator('.sectionnav [data-buy-label]').boundingBox();
      ok(btn === null && foot && foot.x >= 0 && foot.x + foot.width <= m.iw + 0.5, '5. ' + name + ': countdown sits in the header, "Get a Walkabout" button fits in the foot bar', JSON.stringify({ btn, foot }));
    } else ok(btn && btn.x >= 0 && btn.x + btn.width <= m.iw + 0.5, '5. ' + name + ': header button fits', JSON.stringify(btn));
    // walk the page so lazy photos load. NB styles.css sets html{scroll-behavior:smooth}: a screenshot taken mid-scroll
    // comes out blank, so for clean screenshots scroll with {behavior:'instant'} and wait (see shop_check_live.js).
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 700) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(60); }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: path.join(OUT, name + '-1-top.png') });
    await page.locator('#offer .section-head').scrollIntoViewIfNeeded();
    await page.evaluate(() => { const r = document.querySelector('#offer').getBoundingClientRect(); window.scrollBy(0, r.top - 90); });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, name + '-2-heading.png') });
    await page.evaluate(() => { const r = document.querySelector('.shopcards').getBoundingClientRect(); window.scrollBy(0, r.top - 100); });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, name + '-3-cards.png'), fullPage: false });
    if (name.startsWith('phone')) { await page.locator('.shopcards').screenshot({ path: path.join(OUT, name + '-3b-all-cards.png') }); }
    for (const q of ['postage', 'When does it ship']) await page.locator('details', { has: page.locator('summary', { hasText: q }) }).evaluate(d => d.open = true);
    await page.evaluate(() => { const r = document.querySelector('#faq').getBoundingClientRect(); window.scrollBy(0, r.top - 90); });
    await page.waitForTimeout(250);
    await page.locator('#faq').screenshot({ path: path.join(OUT, name + '-4-faq.png') });
    await ctx.close();
  }

  // ---------- 5b. Phone header while the page is still loading (no countdown yet): the longer button label must fit ----------
  for (const w of [375, 320]) {
    const { ctx, page } = await newPage(browser, { reducedMotion: 'reduce', viewport: { width: w, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, fail());
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const b = document.querySelector('.headbuy').getBoundingClientRect(), l = document.querySelector('header.site img').getBoundingClientRect();
      return { iw: window.innerWidth, sw: document.documentElement.scrollWidth, btn: [b.left, b.right, b.height], logoRight: l.right, headH: document.querySelector('header.site').getBoundingClientRect().height };
    });
    ok(m.sw <= m.iw && m.btn[0] >= m.logoRight && m.btn[1] <= m.iw, '5b. ' + w + 'px while loading: header "Get a Walkabout" button fits beside the logo, no sideways scroll', JSON.stringify(m));
    await page.screenshot({ path: path.join(OUT, 'phone-' + w + '-loading-header.png'), clip: { x: 0, y: 0, width: w, height: 160 } });
    await ctx.close();
  }

  // ---------- 6. Early-access page (shares the script; its file is untouched) ----------
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.goto(BASE + '/walkabout-early.html', { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('#shop-extras').children.length > 0);
    await page.waitForTimeout(800);
    const t = async (sel) => (await page.locator(sel).first().textContent()).trim();
    ok(await t('[data-price="rod-spin"]') === '$350' && await t('[data-price="pair"]') === '$650' && await t('[data-price="kit"]') === '$750', '6. Early-access page still settles on $350 / $650 / $750');
    console.log('        its heading now: "' + await t('[data-after-heading]') + '", card note: "' + await t('[data-note="pair"]') + '"');
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? '\n' + fails + ' CHECK(S) FAILED' : '\nALL CHECKS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
