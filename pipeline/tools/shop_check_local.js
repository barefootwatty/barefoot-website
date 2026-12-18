// DRAFT shop checks. Section 11 (8 Dec 2026) covers the Meta shop: ?buy= links, pixel product ids, the Product block
// and the shipping & returns page.
// First saved from the 1 Dec 2026 Walkabout job (Founding sold out, Christmas order-by wording),
// then brought up to date for the tidy-up after it: the Walkabout page is now built in its LASTING state and the
// Christmas words take themselves down at "christmas_order_by" (assets/walkabout-shop.json), when GW's
// after-Christmas words take their place: "Order by 17 December with Express Post for Christmas." until
// "express_order_by", then "Orders from now on post on Monday 4 January." (GW, 8 Dec 2026: last post Fri 18 Dec,
// none again until Mon 4 Jan). Then the 4 January tidy: at "christmas_words_end" (midnight 3/4 January, Darwin)
// that line takes itself down everywhere, the strip just says "Still on sale." and the shipping answer keeps its
// first line (sections 9 and 10).
// NOT wired into prelaunch_audit.py or the Site check, and the expected words below are typed in by hand.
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
// The live shop's real answer, read from the live site (read-only).
const LIVE = JSON.parse(fs.readFileSync(path.join(OUT, 'live-answer.json'), 'utf8'));
const SHOP = JSON.parse(fs.readFileSync(path.join(REPO, 'assets/walkabout-shop.json'), 'utf8'));

// Browser clocks (Darwin time). The checks never depend on today's date.
const BEFORE = '2026-12-02T12:00:00+09:30';       // inside the Christmas window
const AFTER = '2026-12-08T09:00:00+09:30';        // past "christmas_order_by" (midnight Monday 7 December)
const AFTER_POST = '2026-12-11T09:00:00+09:30';   // past the 8 to 10 December posting line on the thank-you page
const XMAS_EVE = '2026-12-24T12:00:00+09:30';     // past "express_order_by": the 4 January line shows
const BOXING = '2027-01-05T09:00:00+09:30';       // past "christmas_words_end" (midnight 3/4 January)
// The words (GW's, 1 Dec 2026). LASTING is what walkabout.html is built with, and all a visitor sees without the
// script. XMAS is what the script adds until the deadline. PAST is the settled page after it: the lasting words plus
// AFTER_LINE in the strip at the top, in the clock's spot under the heading and in the shipping answer.
const AFTER_LINE = 'Order by 17 December with Express Post for Christmas.';   // until express_order_by
const LAST_POST = 'Friday 18 December is the last post for the year.';         // shipping answer only, same window
const BREAK_LINE = 'Holiday posting: orders placed from 18 December go in the post on Monday 4 January.';             // from express_order_by to christmas_words_end
const LASTING = { heading: 'The Walkabout is still on sale.', note: 'Every rod comes with a spare tip.', ship: 'The rods are in Darwin and every one is checked before it ships.' };
const PAST = { heading: LASTING.heading, note: LASTING.note, ship: LASTING.ship + '\n' + AFTER_LINE + '\n' + LAST_POST, strip: 'STILL ON SALE. ' + AFTER_LINE };
const PAST_BREAK = { heading: LASTING.heading, note: LASTING.note, ship: LASTING.ship + '\n' + BREAK_LINE, strip: 'STILL ON SALE. ' + BREAK_LINE };
// SETTLED is the page from 4 January on: the lasting words only, and just "Still on sale." in the strip.
const SETTLED = { heading: LASTING.heading, note: LASTING.note, ship: LASTING.ship, strip: 'STILL ON SALE.' };
const XMAS = { heading: 'Get one in time for Christmas.', note: 'Order by Monday 7 December for Christmas.', tick: 'The Walkabout is still on sale.',
  ship: 'The rods are in Darwin and every one is checked before it ships.\nOrder by Monday 7 December for Parcel Post before Christmas.\nOrders post between 8 and 10 December.' };
const FOUNDING_LINE = 'The Founding hundred have sold.';   // the first tick-line, always there
const TICKS = ['Every rod comes with a spare tip.', 'Every section can be replaced, so you buy it once and you’ve got it for life.'];
const DATED = /christmas|\d{1,2} December|8 and 10 December/i;   // any wording that can go out of date
const onlyAfterLine = (d) => (d || []).every(l => l === AFTER_LINE || l === LAST_POST);   // past the deadline, the one dated line allowed

let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra && !cond ? '\n        ' + extra : '')); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Watches what a visitor could see, from first paint on. Stores every distinct value.
const WATCH = () => {
  window.__seen = {};
  const vis = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hidden) return false; return true; };
  const snap = () => {
    if (!document.body) return;
    const put = (k, v) => { (window.__seen[k] = window.__seen[k] || {})[v] = 1; };
    document.querySelectorAll('[data-price]').forEach(el => put('price:' + el.getAttribute('data-price'), el.textContent));
    document.querySelectorAll('[data-note]').forEach(el => put('note', el.textContent));
    document.querySelectorAll('[data-buy-label]').forEach(el => put('label', el.textContent));
    document.querySelectorAll('[data-after-heading]').forEach(el => put('heading', vis(el) ? el.textContent : '(hidden)'));
    document.querySelectorAll('[data-founding-only]').forEach(el => put('foundingBlocks', vis(el) ? 'SHOWING' : 'hidden'));
    document.querySelectorAll('[data-after-founding]').forEach(el => put('afterBlocks', vis(el) ? 'showing' : 'HIDDEN'));
    // untilLines are the Christmas lines (data-until only); a line marked data-from (with or without a data-until) is a fromLine
    document.querySelectorAll('[data-until]:not([data-from])').forEach(el => put('untilLines', vis(el) ? 'SHOWING' : 'hidden'));
    document.querySelectorAll('[data-from]').forEach(el => put('fromLines', vis(el) ? 'SHOWING' : 'hidden'));
    const post = document.getElementById('cart-post'); if (post) put('postage', post.textContent);
    // every visible line that mentions Founding, and every visible line with dated wording
    (document.body.innerText || '').split('\n').forEach(line => {
      if (/founding/i.test(line)) put('foundingLines', line.trim());
      if (/christmas|\d{1,2} December/i.test(line)) put('datedLines', line.trim());
    });
  };
  new MutationObserver(snap).observe(document, {subtree: true, childList: true, characterData: true, attributes: true});
  document.addEventListener('readystatechange', snap);
  document.addEventListener('DOMContentLoaded', snap);
  window.__snap = snap;
};

let apiCalls = 0;
async function newPage(browser, opts = {}, api, files) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 } }, opts));
  const page = await ctx.newPage();
  // Nothing leaves this machine: no pixel, no YouTube, no live checkout.
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(BASE).origin) return route.abort();
    if (u.pathname === '/api/walkabout-checkout') { apiCalls++; return api(route); }
    if (files && files[u.pathname] != null) return route.fulfill({ status: 200, contentType: u.pathname.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: files[u.pathname] });
    return route.continue();
  });
  return { ctx, page };
}
const answer = (body, delay = 0) => async (route) => { if (delay) await new Promise(r => setTimeout(r, delay)); await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }); };
const fail = () => (route) => route.abort();
const seen = async (page) => { await page.evaluate(() => window.__snap()); const s = await page.evaluate(() => window.__seen); const o = {}; for (const k in s) o[k] = Object.keys(s[k]); return o; };
const BAD = /\$295|\$550|founding price|founding rods open|first hundred are founding|every founding rod|free \(founding/i;
const FOUNDING_OK = [FOUNDING_LINE];   // the only Founding line a visitor may ever see
const flashReport = (s) => {
  const bad = [];
  for (const k in s) for (const v of s[k]) if (BAD.test(v) || (v === 'SHOWING' && k === 'foundingBlocks') || v === 'HIDDEN') bad.push(k + ' = "' + v + '"');
  (s.foundingLines || []).filter(l => !FOUNDING_OK.includes(l)).forEach(l => { if (!bad.some(b => b.includes(l))) bad.push('visible line: "' + l + '"'); });
  return bad;
};
// Every line a visitor can see right now that matches, with every FAQ answer opened first.
const openFaq = (page) => page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
const lines = async (page, re) => { await openFaq(page); return page.evaluate((src) => { const r = new RegExp(src, 'i'); return (document.body.innerText || '').split('\n').map(l => l.trim()).filter(l => r.test(l)); }, re.source); };
const faq = async (page, q) => (await page.locator('details', { has: page.locator('summary', { hasText: q }) }).evaluate(d => { d.open = true; return d.querySelector('p').innerText; })).trim();
const text = async (page, sel) => (await page.locator(sel).first().textContent()).trim();
const loaded = (page) => page.waitForFunction(() => /left|Sold out/.test((document.querySelector('[data-kitleft]') || {}).textContent || ''), null, { timeout: 15000 });
// NB styles.css sets html{scroll-behavior:smooth}: a screenshot taken mid-scroll comes out blank, so always scroll
// with behavior 'instant' and wait before a screenshot.
const walk = async (page) => {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 600) { await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y); await page.waitForTimeout(60); }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForLoadState('networkidle').catch(() => {});
};
const to = async (page, sel, gap = 14) => {
  await page.evaluate(([sl, g]) => { const head = document.querySelector('header.site'); const off = (head ? head.getBoundingClientRect().height : 0) + g; const r = document.querySelector(sl).getBoundingClientRect(); window.scrollTo({ top: Math.max(0, r.top + window.scrollY - off), behavior: 'instant' }); }, [sel, gap]);
  await page.waitForTimeout(350);
};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.jpg'), type: 'jpeg', quality: 86 });
const WIDTHS = [['phone-375', { viewport: { width: 375, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['laptop-1440', { viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 }]];

(async () => {
  const browser = await chromium.launch();

  // ---------- 0. The check itself: the page as it was before 1 Dec 2026 (commit cbcc99a) must be caught flashing ----------
  // NB needs that commit in the clone (a shallow clone may not have it: git fetch --unshallow).
  {
    const base = {
      '/walkabout.html': execFileSync('git', ['-C', REPO, 'show', 'cbcc99a:walkabout.html'], { maxBuffer: 1 << 26 }).toString(),
      '/assets/walkabout-shop.js': execFileSync('git', ['-C', REPO, 'show', 'cbcc99a:assets/walkabout-shop.js']).toString(),
    };
    const { ctx, page } = await newPage(browser, {}, answer(LIVE, 1200), base);
    await page.clock.install({ time: new Date(BEFORE) });
    await page.addInitScript(WATCH);
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    const bad = flashReport(await seen(page));
    ok(bad.length > 0, '0. Control: the page before 1 Dec IS caught showing Founding lines while it loads (' + bad.length + ' found)');
    console.log('        e.g. ' + bad.slice(0, 4).join(' | '));
    await ctx.close();
  }

  // ---------- 1. No script at all: the page as built is the lasting state, with nothing dated on it ----------
  {
    const { ctx, page } = await newPage(browser, { javaScriptEnabled: false }, fail());
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    ok(await text(page, '[data-price="rod-spin"]') === '$350' && await text(page, '[data-price="pair"]') === '$650' && await text(page, '[data-price="kit"]') === '$750', '1. No script: prices read $350 / $650 / $750');
    const labels = await page.locator('[data-buy-label]').allTextContents();
    ok(labels.length === 2 && labels.every(l => l === 'Get a Walkabout'), '1. No script: header and menu buttons read "Get a Walkabout"', JSON.stringify(labels));
    ok(await text(page, '[data-after-heading]') === LASTING.heading, '1. No script: heading reads "' + LASTING.heading + '"');
    const notes = await page.locator('[data-note]').allTextContents();
    ok(notes.length === 3 && notes.every(n => n === LASTING.note), '1. No script: note under each of the 3 price cards reads "' + LASTING.note + '"', JSON.stringify(notes));
    const f = await lines(page, /founding/);
    ok(same(f, [FOUNDING_LINE]), '1. No script: the only visible Founding line is "' + FOUNDING_LINE + '"', JSON.stringify(f));
    const d = await lines(page, DATED);
    ok(d.length === 0, '1. No script: no Christmas or December wording visible anywhere', JSON.stringify(d));
    ok(await faq(page, 'When does it ship') === LASTING.ship, '1. No script: shipping answer is the lasting line only', await faq(page, 'When does it ship'));
    ok(!/\$295|\$550/.test(await page.locator('body').innerText()), '1. No script: no $295 or $550 anywhere visible');
    await ctx.close();
  }

  // ---------- 2. Nothing wrong ever flashes: slow answer, failed answer, shop switched off ----------
  for (const [when, clock] of [['after the deadline', AFTER], ['inside the Christmas window', BEFORE], ['after 4 January', BOXING]]) {
    for (const [name, api, settle] of [
      ['shop answers slowly (2.5 s)', answer(LIVE, 2500), (p) => loaded(p)],
      ['shop does not answer', fail(), (p) => p.waitForTimeout(2500)],
      ['shop says it is closed', answer({ ok: true, open: false, message: SHOP.closed_message }), (p) => p.waitForTimeout(2500)],
    ]) {
      const { ctx, page } = await newPage(browser, {}, api);
      await page.clock.install({ time: new Date(clock) });
      await page.addInitScript(WATCH);
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      await page.waitForTimeout(300);
      const s = await seen(page);
      const bad = flashReport(s);
      ok(bad.length === 0, '2. ' + when + ', ' + name + ': no Founding price wording ever shows', bad.join(' | '));
      ok(same(s['price:rod-spin'], ['$350']) && same(s['price:pair'], ['$650']) && same(s['price:kit'], ['$750']) && same(s.label, ['Get a Walkabout']), '   prices only ever read $350 / $650 / $750, buttons only ever "Get a Walkabout"', JSON.stringify([s['price:rod-spin'], s['price:pair'], s['price:kit'], s.label]));
      if (clock === BOXING) {
        ok(same(s.heading, [LASTING.heading]) && same(s.note, [LASTING.note]) && same(s.untilLines, ['hidden']) && same(s.fromLines, ['hidden']) && !(s.datedLines || []).length, '   heading and notes never change, no timed line ever shows, and no dated wording is ever seen', JSON.stringify([s.heading, s.note, s.untilLines, s.fromLines, s.datedLines]));
      } else if (clock === AFTER) {
        ok(same(s.heading, [LASTING.heading]) && same(s.note, [LASTING.note]) && same(s.untilLines, ['hidden']) && onlyAfterLine(s.datedLines), '   heading and notes never change, the Christmas lines never show, and the only dated line ever seen is "' + AFTER_LINE + '"', JSON.stringify([s.heading, s.note, s.untilLines, s.datedLines]));
      } else {
        ok(same(s.heading, [LASTING.heading, XMAS.heading]) && same(s.note, [LASTING.note, XMAS.note]), '   heading and notes go from the lasting words to the Christmas words once the settings load, nothing else', JSON.stringify([s.heading, s.note]));
        ok(!(s.fromLines || []).includes('SHOWING') && !(s.datedLines || []).includes(AFTER_LINE), '   "' + AFTER_LINE + '" never shows before the deadline', JSON.stringify([s.fromLines, s.datedLines]));
        ok(await text(page, '[data-after-heading]') === XMAS.heading, '   and settle on "' + XMAS.heading + '"');
      }
      if (name === 'shop says it is closed') {
        await page.locator('[data-add="rod-spin"]').click();
        const st = (await page.locator('#cart-status').innerText()).trim();
        ok(st === SHOP.closed_message && await page.locator('#cart-go').isDisabled(), '   order box shows the closed line and the checkout button is off', st);
        if (clock === AFTER) { await to(page, '#shop-cart'); await page.locator('#shop-cart').screenshot({ path: path.join(OUT, 'closed-order-box-laptop.jpg'), type: 'jpeg', quality: 86 }); }
      }
      await ctx.close();
    }
  }

  // ---------- 3. Settled state with the shop's real answer ----------
  // 3a. Inside the Christmas window: what the page shows from go-live until midnight Monday 7 December.
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date(BEFORE) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    ok(await text(page, '[data-after-heading]') === XMAS.heading, '3a. Christmas window: heading above the cards "' + XMAS.heading + '"');
    const lis = (await page.locator('[data-after-heading] + ul.checklist li').evaluateAll(els => els.filter(e => !e.hidden).map(e => e.textContent)));
    ok(same(lis, [FOUNDING_LINE, XMAS.tick].concat(TICKS)), '3a. Lines under it: all four, "' + XMAS.tick + '" second', JSON.stringify(lis));
    const notes = await page.locator('[data-note]').allTextContents();
    ok(notes.length === 3 && notes.every(n => n === XMAS.note), '3a. Note under each of the 3 price cards: "' + XMAS.note + '"', JSON.stringify(notes));
    ok(await text(page, '[data-price="rod-spin"]') === '$350' && await text(page, '[data-price="pair"]') === '$650' && await text(page, '[data-price="kit"]') === '$750', '3a. Prices $350 / $650 / $750');
    ok(await faq(page, 'postage') === 'Australia: $25, or $30 Express.\nNew Zealand: $45.\nPapua New Guinea: $75.\nRest of the world: $80. The buyer pays any import taxes.', '3a. FAQ postage answer', await faq(page, 'postage'));
    ok(await faq(page, 'When does it ship') === XMAS.ship, '3a. FAQ shipping answer has all three lines', await faq(page, 'When does it ship'));
    const clockTxt = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ');
    const headTxt = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ');
    ok(/^Order in the next \d+ days? \d\d hrs \d\d min \d\d sec for Parcel Post before Christmas\.$/.test(clockTxt), '3a. Countdown line above the cards shows', clockTxt);
    ok(/ORDER IN THE NEXT/i.test(headTxt) && /FOR PARCEL POST BEFORE CHRISTMAS/i.test(headTxt), '3a. Countdown strip in the header shows', headTxt);
    const a = await page.locator('#founding-clock').innerText(); await page.waitForTimeout(1300); const b = await page.locator('#founding-clock').innerText();
    ok(a !== b, '3a. Countdown is ticking');
    const f = await lines(page, /founding/);
    ok(same(f, [FOUNDING_LINE]), '3a. Only visible Founding line on the whole page: "' + FOUNDING_LINE + '"', JSON.stringify(f));
    await page.locator('[data-add="rod-spin"]').click();
    const cart = (await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ');
    ok(/\$350/.test(cart) && /Postage \$25 \(Express \$30 at checkout\)/.test(cart) && /Total \$375/.test(cart), '3a. Order box: one Spin = $350 + $25 postage = $375', cart.slice(0, 260));
    ok(!(await page.locator('#cart-go').isDisabled()), '3a. Go to checkout button is live (not pressed)');
    await ctx.close();
  }
  // 3b. Past the deadline: what the page turns into by itself.
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date(AFTER) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(400);
    ok(await text(page, '[data-after-heading]') === PAST.heading, '3b. Past midnight 7 Dec: heading above the cards "' + PAST.heading + '"');
    const lis = (await page.locator('[data-after-heading] + ul.checklist li').evaluateAll(els => els.filter(e => !e.hidden).map(e => e.textContent)));
    ok(same(lis, [FOUNDING_LINE].concat(TICKS)), '3b. The tick-line that repeats the heading is gone, the other three stay', JSON.stringify(lis));
    const notes = await page.locator('[data-note]').allTextContents();
    ok(notes.length === 3 && notes.every(n => n === PAST.note), '3b. Note under each of the 3 price cards: "' + PAST.note + '"', JSON.stringify(notes));
    ok(await text(page, '[data-price="rod-spin"]') === '$350' && await text(page, '[data-price="pair"]') === '$650' && await text(page, '[data-price="kit"]') === '$750', '3b. Prices $350 / $650 / $750');
    ok(await faq(page, 'When does it ship') === PAST.ship, '3b. FAQ shipping answer: "' + PAST.ship + '"', await faq(page, 'When does it ship'));
    const clockTxt = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
    ok(clockTxt === AFTER_LINE, '3b. Under the heading, where the countdown was: "' + AFTER_LINE + '"', clockTxt);
    const headTxt = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim();
    ok(headTxt === PAST.strip && (await page.locator('#head-clock .hc-tile').count()) === 0, '3b. Strip at the top: "' + PAST.strip + '", no clock tiles', headTxt);
    ok(await page.locator('.headbuy').isVisible() && await text(page, '.headbuy') === 'Get a Walkabout', '3b. Header keeps the "Get a Walkabout" button beside it');
    const d = await lines(page, DATED);
    ok(d.length === 4 && onlyAfterLine(d), '3b. The only dated wording on the page (every FAQ answer open) is "' + AFTER_LINE + '": strip, under the heading, shipping answer', JSON.stringify(d));
    const f = await lines(page, /founding/);
    ok(same(f, [FOUNDING_LINE]), '3b. Only visible Founding line: "' + FOUNDING_LINE + '"', JSON.stringify(f));
    await page.locator('[data-add="rod-spin"]').click();
    const cart = (await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ');
    ok(/\$350/.test(cart) && /Postage \$25 \(Express \$30 at checkout\)/.test(cart) && /Total \$375/.test(cart) && !(await page.locator('#cart-go').isDisabled()), '3b. Order box still works: one Spin = $350 + $25 postage = $375', cart.slice(0, 260));
    await ctx.close();
  }

  // ---------- 4. The moment itself: midnight Monday 7 December, Darwin time ----------
  for (const [when, xmas] of [['2026-12-07T23:50:00+09:30', true], ['2026-12-08T00:00:30+09:30', false]]) {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date(when) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(600);
    const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim(), line = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
    const words = [await text(page, '[data-after-heading]'), await text(page, '[data-note="pair"]'), await faq(page, 'When does it ship')];
    const clockOk = xmas ? /ORDER IN THE NEXT/i.test(head) && /^Order in the next /.test(line) : head === PAST.strip && line === AFTER_LINE;
    ok(clockOk && same(words, xmas ? [XMAS.heading, XMAS.note, XMAS.ship] : [PAST.heading, PAST.note, PAST.ship]),
      '4. Fresh load at Darwin time ' + when.slice(0, 19).replace('T', ' ') + ': ' + (xmas ? 'countdown and Christmas words showing' : 'countdown gone, after-Christmas words showing'), JSON.stringify({ head, line, words }));
    await ctx.close();
  }
  // ... and with the page already open as it ticks over
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date('2026-12-07T23:59:40+09:30') });
    await page.addInitScript(WATCH);
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 10000 });
    await page.locator('[data-add="pair"]').click();   // something in the order box, to prove the change-over leaves it alone
    ok(await text(page, '[data-after-heading]') === XMAS.heading && await text(page, '[data-note="kit"]') === XMAS.note, '4. Page open at 11:59 pm Mon 7 Dec: Christmas words showing');
    await page.clock.runFor(30000);
    await page.waitForTimeout(300);
    const words = [await text(page, '[data-after-heading]'), await page.locator('[data-note]').allTextContents(), await faq(page, 'When does it ship')];
    const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim(), line = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
    ok(head === PAST.strip && line === AFTER_LINE && (await page.locator('#head-clock .hc-tile').count()) === 0, '4. Page left open over midnight: the clock gives way to "' + AFTER_LINE + '" in the strip and under the heading', JSON.stringify({ head, line }));
    ok(same(words, [PAST.heading, [PAST.note, PAST.note, PAST.note], PAST.ship]), '4. Page left open over midnight: heading, price notes and shipping answer change by themselves', JSON.stringify(words));
    const d = await lines(page, DATED);
    ok(d.length === 4 && onlyAfterLine(d), '4. Page left open over midnight: no Christmas order-by wording left, only "' + AFTER_LINE + '"', JSON.stringify(d));
    const cart = (await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ');
    ok(/The Pair/.test(cart) && /Total \$675/.test(cart), '4. The order already in the box is untouched by the change-over ($650 + $25)', cart.slice(0, 200));
    await ctx.close();
  }

  // ... a phone asleep across midnight. NB timers stop counting while a device sleeps, so a timer alone would leave the
  // page half-switched when it wakes; the clock's every-second look at the real time must catch it up.
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date('2026-12-07T20:00:00+09:30') });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(300);
    await page.clock.setSystemTime(new Date('2026-12-08T07:00:00+09:30'));   // the wall clock jumps; no timer runs
    await page.clock.runFor(1100);
    const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim(), line = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
    const words = [await text(page, '[data-after-heading]'), await page.locator('[data-note]').allTextContents(), await faq(page, 'When does it ship'), head, line];
    ok(same(words, [PAST.heading, [PAST.note, PAST.note, PAST.note], PAST.ship, PAST.strip, AFTER_LINE]), '4. Phone asleep from 8 pm Mon to 7 am Tue: every after-Christmas word is in place within a second of waking', JSON.stringify(words));
    await ctx.close();
  }
  // ... and the change-over only redraws words: a size someone has picked stays, and a checkout still opening is not re-armed
  {
    const hang = (route) => (route.request().method() === 'GET' ? answer(LIVE)(route) : undefined);   // the checkout never answers the press
    const { ctx, page } = await newPage(browser, {}, hang);
    await page.clock.install({ time: new Date('2026-12-07T23:59:30+09:30') });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(300);
    await page.selectOption('#size-shorts', 'XL');
    await page.locator('[data-add="pair"]').click();
    await page.locator('#cart-go').click();   // NB only ever pressed against this hanging stand-in, never a real checkout
    await page.clock.runFor(35000);
    const st = await page.evaluate(() => ({ size: document.querySelector('#size-shorts').value, off: document.querySelector('#cart-go').disabled, label: document.querySelector('#cart-go').textContent }));
    ok(await text(page, '[data-after-heading]') === PAST.heading && st.size === 'XL' && st.off && st.label === 'Opening checkout…', '4. Over midnight with a shorts size picked and a checkout opening: words switch, size stays XL, the checkout button stays off', JSON.stringify(st));
    await ctx.close();
  }

  // ---------- 9. 4 January: "Orders from now on post on Monday 4 January." takes itself down ----------
  const settledCheck = async (page, label) => {
    const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim();
    const st = await page.evaluate(() => ({ line: document.getElementById('founding-clock').hidden, head: document.getElementById('head-clock').hidden, end: document.getElementById('head-clock').classList.contains('hc-end'), href: document.getElementById('head-clock').getAttribute('href') }));
    const words = [await text(page, '[data-after-heading]'), await page.locator('[data-note]').allTextContents(), await faq(page, 'When does it ship')];
    ok(head === SETTLED.strip && !st.head && st.end && st.href === '#offer' && (await page.locator('#head-clock .hc-tile').count()) === 0, label + ': strip reads just "' + SETTLED.strip + '", still a link to the buy cards, no clock tiles', JSON.stringify({ head, st }));
    ok(st.line, label + ': the line under the heading has gone', JSON.stringify(st));
    ok(same(words, [SETTLED.heading, [SETTLED.note, SETTLED.note, SETTLED.note], SETTLED.ship]), label + ': heading "' + SETTLED.heading + '", notes "' + SETTLED.note + '", shipping answer first line only', JSON.stringify(words));
    const d = await lines(page, DATED);
    ok(d.length === 0, label + ': no Christmas or December wording left anywhere (every FAQ answer open)', JSON.stringify(d));
    const f = await lines(page, /founding/);
    ok(same(f, [FOUNDING_LINE]), label + ': only visible Founding line: "' + FOUNDING_LINE + '"', JSON.stringify(f));
  };
  const xmasEveCheck = async (page, label) => {
    const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim(), line = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
    const words = [await text(page, '[data-after-heading]'), await text(page, '[data-note="pair"]'), await faq(page, 'When does it ship')];
    ok(head === PAST_BREAK.strip && line === BREAK_LINE && same(words, [PAST_BREAK.heading, PAST_BREAK.note, PAST_BREAK.ship]), label + ': "' + BREAK_LINE + '" in the strip, under the heading and in the shipping answer', JSON.stringify({ head, line, words }));
  };
  const expressCheck = async (page, label) => {
    const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim(), line = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
    const words = [await text(page, '[data-after-heading]'), await text(page, '[data-note="pair"]'), await faq(page, 'When does it ship')];
    ok(head === PAST.strip && line === AFTER_LINE && same(words, [PAST.heading, PAST.note, PAST.ship]), label + ': "' + AFTER_LINE + '" still in the strip, under the heading and in the shipping answer', JSON.stringify({ head, line, words }));
  };
  // Fresh loads either side of it, and on the second either side of midnight.
  for (const [when, settled] of [['2026-12-17T23:59:50+09:30', 'express'], ['2026-12-18T00:00:01+09:30', false], [XMAS_EVE, false], ['2027-01-03T23:59:50+09:30', false], ['2027-01-04T00:00:01+09:30', true], [BOXING, true]]) {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date(when) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(400);
    const label = '9. Fresh load at Darwin time ' + when.slice(0, 19).replace('T', ' ');
    if (settled === 'express') await expressCheck(page, label); else if (settled) await settledCheck(page, label); else await xmasEveCheck(page, label);
    if (when === BOXING) {
      ok(await page.locator('.headbuy').isVisible() && await text(page, '.headbuy') === 'Get a Walkabout', '9. 5 Jan: header keeps the "Get a Walkabout" button beside the strip');
      await page.locator('[data-add="rod-spin"]').click();
      const cart = (await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ');
      ok(/Total \$375/.test(cart) && !(await page.locator('#cart-go').isDisabled()), '9. 5 Jan: order box still works: one Spin = $350 + $25 postage = $375', cart.slice(0, 200));
    }
    await ctx.close();
  }
  // The page left open across midnight 17/18 December and midnight 3/4 January, with an order in the box.
  {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date('2026-12-17T23:59:40+09:30') });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(300);
    await page.selectOption('#size-shorts', 'XL');
    await page.locator('[data-add="pair"]').click();
    await expressCheck(page, '9. Page open at 11:59 pm Thu 17 Dec');
    await page.clock.runFor(30000);
    await page.waitForTimeout(300);
    await xmasEveCheck(page, '9. Page left open over midnight 17/18 Dec');
    await page.clock.setSystemTime(new Date('2027-01-03T23:59:40+09:30'));
    await page.clock.runFor(1100);
    await page.waitForTimeout(300);
    await xmasEveCheck(page, '9. Same page at 11:59 pm Sun 3 Jan');
    await page.clock.runFor(30000);
    await page.waitForTimeout(300);
    await settledCheck(page, '9. Page left open over midnight 3/4 Jan');
    const cart = (await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ');
    const size = await page.locator('#size-shorts').inputValue();
    ok(/The Pair/.test(cart) && /Total \$675/.test(cart) && size === 'XL', '9. Over both midnights: the order in the box and the picked size are untouched', JSON.stringify({ size, cart: cart.slice(0, 160) }));
    await ctx.close();
  }
  // A phone asleep across it: from 3 Jan night to 4 Jan morning, and from before 7 Dec right across all three times.
  for (const [from, to2, label] of [['2027-01-03T20:00:00+09:30', '2027-01-04T07:00:00+09:30', '8 pm Sun 3 Jan to 7 am Mon 4 Jan'], ['2026-12-06T20:00:00+09:30', '2027-01-05T07:00:00+09:30', '8 pm Sun 6 Dec to 7 am Tue 5 Jan (across all three times)']]) {
    const { ctx, page } = await newPage(browser, {}, answer(LIVE));
    await page.clock.install({ time: new Date(from) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(300);
    await page.clock.setSystemTime(new Date(to2));   // the wall clock jumps; no timer runs
    await page.clock.runFor(1100);
    await settledCheck(page, '9. Phone asleep from ' + label + ', within a second of waking');
    await ctx.close();
  }

  // ---------- 10. The strip with just "Still on sale.", 320px to 1600px ----------
  // Same widths on 8 Dec and 24 Dec (two lines) and 5 Jan (one line): the header must be no taller on 5 Jan, nothing may
  // scroll sideways, and the "Get a Walkabout" button stays exactly where it is (the header on a computer, the foot bar on a phone).
  for (const w of [320, 360, 375, 414, 520, 600, 601, 700, 820, 821, 1000, 1001, 1280, 1440, 1600]) {
    const m = {};
    for (const [state, clock] of [['express', AFTER], ['xmas-eve', XMAS_EVE], ['boxing', BOXING]]) {
      const phone = w <= 600;
      const { ctx, page } = await newPage(browser, Object.assign({ reducedMotion: 'reduce', viewport: { width: w, height: 800 }, deviceScaleFactor: 1 }, phone ? { isMobile: true, hasTouch: true } : {}), answer(LIVE));
      await page.clock.install({ time: new Date(clock) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await loaded(page); await page.waitForTimeout(300);
      m[state] = await page.evaluate(() => {
        const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] : null; };
        return { iw: window.innerWidth, sw: document.documentElement.scrollWidth, hh: document.querySelector('header.site').offsetHeight, strip: r('#head-clock'), btn: r('.headbuy'), foot: r('.sectionnav [data-buy-label]'), logo: r('header.site img'), text: document.getElementById('head-clock').innerText.replace(/\s+/g, ' ').trim() };
      });
    }
    const a = m['xmas-eve'], b = m.boxing, e = m.express;
    ok(e.sw <= e.iw && e.strip && e.strip[2] <= e.iw && e.text === PAST.strip && same(e.btn, a.btn) && same(e.foot, a.foot), '10. ' + w + 'px, 8 Dec: "' + AFTER_LINE + '" strip fits, header ' + e.hh + 'px, button where it was, no sideways scroll', JSON.stringify(e));
    const fits = b.strip && b.strip[0] >= b.logo[2] && b.strip[2] <= b.iw && b.sw <= b.iw && b.text === SETTLED.strip;
    const buttonSame = same(a.btn, b.btn) && same(a.foot, b.foot) && (w <= 600 ? b.btn === null && b.foot && b.foot[2] <= b.iw : b.btn && b.strip[2] <= b.btn[0]);
    ok(fits && b.hh <= a.hh && buttonSame, '10. ' + w + 'px, 5 Jan: "Still on sale." fits beside the logo, header ' + b.hh + 'px (24 Dec: ' + a.hh + 'px), button where it was, no sideways scroll', JSON.stringify({ a, b }));
  }

  // ---------- 5. Widths, with screenshots of both states ----------
  for (const [state, clock] of [['now', BEFORE], ['after-7-dec', AFTER], ['24-dec', XMAS_EVE], ['5-jan', BOXING]]) for (const [name, opts] of WIDTHS) {
    const { ctx, page } = await newPage(browser, Object.assign({ reducedMotion: 'reduce' }, opts), answer(LIVE));
    await page.clock.install({ time: new Date(clock) });
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await loaded(page); await page.waitForTimeout(400);
    const m = await page.evaluate(() => ({ iw: window.innerWidth, sw: document.documentElement.scrollWidth }));
    ok(m.iw === opts.viewport.width && m.sw <= m.iw, '5. /walkabout ' + state + ', ' + name + ': true width ' + m.iw + 'px, no sideways scroll', JSON.stringify(m));
    const btn = await page.locator('.headbuy').boundingBox();
    const strip = await page.locator('#head-clock').boundingBox(), logo = await page.locator('header.site img').first().boundingBox();
    const hh = await page.evaluate(() => document.querySelector('header.site').offsetHeight);
    if (name.startsWith('phone')) {
      // By design (styles.css): on a phone the strip (the countdown, then the after-Christmas words) takes the header
      // button's place, beside the logo, and the header gets no taller; the same button is in the bar at the foot.
      const foot = await page.locator('.sectionnav [data-buy-label]').boundingBox();
      ok(btn === null && strip && strip.x >= logo.x + logo.width && strip.x + strip.width <= m.iw + 0.5 && hh < 110 && foot && foot.x >= 0 && foot.x + foot.width <= m.iw + 0.5,
        '5. ' + name + ': strip sits beside the logo, header stays one row, "Get a Walkabout" button fits in the foot bar', JSON.stringify({ btn, strip, logo, hh, foot }));
    } else ok(btn && strip && strip.x >= logo.x + logo.width && strip.x + strip.width <= btn.x && btn.x + btn.width <= m.iw + 0.5,
      '5. ' + name + ': strip and the header "Get a Walkabout" button sit side by side and fit', JSON.stringify({ btn, strip, logo }));
    await walk(page);
    const pre = 'walkabout-' + state + '-' + name;
    await shot(page, pre + '-1-top');
    await to(page, '#offer .section-head', 30); await shot(page, pre + '-2-heading');
    await to(page, '.shopcards'); await shot(page, pre + '-3-cards');
    await page.locator('details', { has: page.locator('summary', { hasText: 'When does it ship' }) }).evaluate(d => { d.open = true; d.id = 'shot-ship'; });
    await to(page, '#shot-ship', 60); await shot(page, pre + '-4-shipping');
    await ctx.close();
  }

  // ---------- 5b. Phone header while the page is still loading (no countdown yet): the button label must fit ----------
  for (const w of [375, 320]) {
    const { ctx, page } = await newPage(browser, { reducedMotion: 'reduce', viewport: { width: w, height: 700 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, fail());
    await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const b = document.querySelector('.headbuy').getBoundingClientRect(), l = document.querySelector('header.site img').getBoundingClientRect();
      return { iw: window.innerWidth, sw: document.documentElement.scrollWidth, btn: [b.left, b.right, b.height], logoRight: l.right };
    });
    ok(m.sw <= m.iw && m.btn[0] >= m.logoRight && m.btn[1] <= m.iw, '5b. ' + w + 'px while loading: header "Get a Walkabout" button fits beside the logo, no sideways scroll', JSON.stringify(m));
    await ctx.close();
  }

  // ---------- 6. Home page: the strip stays, the Founding line and its live count are gone ----------
  for (const [name, opts] of WIDTHS) {
    const { ctx, page } = await newPage(browser, Object.assign({ reducedMotion: 'reduce' }, opts), answer(LIVE));
    apiCalls = 0;
    await page.goto(BASE + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(900);
    const f = await lines(page, /founding/);
    ok(f.length === 0, '6. Home, ' + name + ': the word Founding is nowhere on the page', JSON.stringify(f));
    ok(apiCalls === 0, '6. Home, ' + name + ': the page no longer asks the checkout for a count (' + apiCalls + ' requests)');
    const strip = (await page.locator('a.strip[href="/walkabout"]').innerText()).split('\n').map(l => l.trim()).filter(Boolean);
    ok(same(strip, ['I couldn’t buy this rod. So I built it.', 'The Walkabout. 7’2", 10 to 17 lb, extra fast, 4 pieces. Spin and baitcast. Every rod comes with a spare tip.', 'SEE THE WALKABOUT →']), '6. Home, ' + name + ': the strip keeps its heading, its line and its link to /walkabout', JSON.stringify(strip));
    ok(!(await page.locator('#wk-founding-left').count()), '6. Home, ' + name + ': the hidden count line is gone');
    const m = await page.evaluate(() => ({ iw: window.innerWidth, sw: document.documentElement.scrollWidth }));
    ok(m.iw === opts.viewport.width && m.sw <= m.iw, '6. Home, ' + name + ': true width ' + m.iw + 'px, no sideways scroll', JSON.stringify(m));
    await walk(page);
    await to(page, 'a.strip[href="/walkabout"]', 24); await shot(page, 'home-' + name + '-strip');
    await ctx.close();
  }

  // ---------- 7. Thank-you page: the posting lines, each taking itself down (8 to 10 Dec line after 10 Dec, last-post line on 4 Jan) ----------
  {
    const order = async (page) => (await page.locator('#next-order li').evaluateAll(els => els.filter(e => !e.hidden).map(e => e.textContent.trim())));
    const POST = 'Orders post between 8 and 10 December.';
    const LAST = 'Holiday posting: orders placed from 18 December go in the post on Monday 4 January.';
    for (const [name, opts] of WIDTHS) {
      const { ctx, page } = await newPage(browser, Object.assign({ reducedMotion: 'reduce' }, opts), fail());
      await page.clock.install({ time: new Date(BEFORE) });
      await page.goto(BASE + '/walkabout-thanks.html', { waitUntil: 'load' });
      const li = await order(page);
      ok(li.length === 7 && li[2] === POST && li[3] === LAST, '7. Thank-you, ' + name + ', before 10 Dec: third and fourth lines read "' + POST + '" and "' + LAST + '"', JSON.stringify(li));
      const d = await lines(page, /December|midnight/);
      ok(same(d, [POST, LAST]), '7. Thank-you, ' + name + ': those are the only dated lines (the 1 and 3 December wording is gone)', JSON.stringify(d));
      const m = await page.evaluate(() => ({ iw: window.innerWidth, sw: document.documentElement.scrollWidth }));
      ok(m.iw === opts.viewport.width && m.sw <= m.iw, '7. Thank-you, ' + name + ': true width ' + m.iw + 'px, no sideways scroll', JSON.stringify(m));
      await walk(page); await to(page, '.section-head h2', 20); await shot(page, 'thanks-now-' + name);
      await ctx.close();
    }
    for (const [name, opts] of WIDTHS) {
      const { ctx, page } = await newPage(browser, Object.assign({ reducedMotion: 'reduce' }, opts), fail());
      await page.clock.install({ time: new Date(AFTER_POST) });
      await page.goto(BASE + '/walkabout-thanks.html', { waitUntil: 'load' });
      const li = await order(page);
      const d = await lines(page, /December|midnight|\bpost (by|between)\b/);
      ok(li.length === 6 && li[2] === LAST && same(d, [LAST]), '7. Thank-you, ' + name + ', past 10 Dec: only the last-post line is dated, the other five lines stay', JSON.stringify({ li, d }));
      await walk(page); await to(page, '.section-head h2', 20); await shot(page, 'thanks-after-10-dec-' + name);
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, fail());
      await page.clock.install({ time: new Date(BOXING) });
      await page.goto(BASE + '/walkabout-thanks.html', { waitUntil: 'load' });
      const li = await order(page), d = await lines(page, /December|January|midnight|\bpost (by|between)\b/);
      ok(li.length === 5 && d.length === 0, '7. Thank-you past 4 Jan: no posting dates, the other five lines stay', JSON.stringify({ li, d }));
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, fail());
      await page.clock.install({ time: new Date('2026-12-10T23:50:00+09:30') });
      await page.goto(BASE + '/walkabout-thanks.html', { waitUntil: 'load' });
      ok((await order(page))[2] === POST, '7. Thank-you at 11:50 pm Thu 10 Dec (Darwin): the line still shows');
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, fail());
      await page.clock.install({ time: new Date(BEFORE) });
      await page.goto(BASE + '/walkabout-thanks.html?deposit=1', { waitUntil: 'load' });
      const d = await lines(page, /December/);
      ok(await page.locator('#next-deposit').isVisible() && !(await page.locator('#next-order').isVisible()) && d.length === 0, '7. Thank-you for a deposit: deposit steps show, order steps and the posting line do not', JSON.stringify(d));
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, { javaScriptEnabled: false }, fail());
      await page.goto(BASE + '/walkabout-thanks.html', { waitUntil: 'load' });
      const d = (await page.locator('body').innerText()).split('\n').filter(l => /December/.test(l));
      ok(d.length === 0, '7. Thank-you with no script: built with no dates showing', JSON.stringify(d));
      await ctx.close();
    }
  }

  // ---------- 8. Early-access page: sent on to /walkabout by vercel.json, its file untouched ----------
  // A local copy cannot act out a Vercel redirect: the redirect itself is checked on the Vercel preview and by shop_check_live.js.
  {
    const v = JSON.parse(fs.readFileSync(path.join(REPO, 'vercel.json'), 'utf8'));
    const r = (v.redirects || []).find(x => x.source === '/walkabout-early');
    ok(r && r.destination === '/walkabout' && r.permanent === false, '8. vercel.json sends /walkabout-early to /walkabout, as a temporary redirect', JSON.stringify(r));
    ok(fs.existsSync(path.join(REPO, 'walkabout-early.html')), '8. walkabout-early.html is still in the repo');
    const legacy = fs.readFileSync(path.join(REPO, 'pipeline/legacy-paths.txt'), 'utf8').split('\n');
    ok(legacy.includes('/walkabout-early'), '8. /walkabout-early is on the list the weekly Site check follows');
  }

  // ---------- 11. Meta shop (8 Dec 2026): ?buy= product links, pixel product ids, the Product block, shipping page ----------
  // The pixel's own script is blocked (it is not on this site), so fbq stays the stub from the page head and every call
  // waits in fbq.queue, where these checks read it.
  {
    const events = (page) => page.evaluate(() => (window.fbq && window.fbq.queue || []).map(a => JSON.parse(JSON.stringify([].slice.call(a)))));
    const cartText = (page) => page.locator('#cart-lines').innerText();
    const inView = (page, sel) => page.evaluate((sl) => { const r = document.querySelector(sl).getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; }, sel);
    const settle = async (page) => { await loaded(page); await page.waitForTimeout(1500); };
    const NAMES = { 'rod-spin': 'Single, Spin, with a spare tip\n', 'rod-baitcast': 'Single, Baitcast, with a spare tip, plus a Barefoot baitcaster reel cover', pair: 'The Pair, each with a spare tip, plus a Barefoot baitcaster reel cover', 'pair-spin': 'The Pair: 2 Spins, each with a spare tip\n', 'pair-baitcast': 'The Pair: 2 Baitcasts, each with a spare tip, plus 2 Barefoot baitcaster reel covers', 'shirt-hooded&size=Kids%2010': 'Guide Series hooded shirt, Kids 10' };
    for (const [name, opts] of WIDTHS) {
      for (const id of ['rod-spin', 'rod-baitcast', 'pair', 'pair-spin', 'pair-baitcast', 'shirt-hooded&size=Kids%2010']) {
        const { ctx, page } = await newPage(browser, opts, answer(LIVE));
        await page.clock.install({ time: new Date(AFTER) });
        await page.goto(BASE + '/walkabout.html?buy=' + id, { waitUntil: 'load' });
        await settle(page);
        const c = await cartText(page);
        // On a phone the order box is taller than the screen: its top (the order and the total) shows, the button a short scroll below.
        const seen = name.startsWith('phone') ? await inView(page, '#cart-lines') && await inView(page, '#cart-total') : await inView(page, '#cart-go');
        ok(c.includes(NAMES[id]) && (c.match(/\$/g) || []).length === 1 && !(await page.locator('#cart-go').isDisabled()) && seen,
          `11. ${name}: ?buy=${id} opens with it in the order box, the box in view and Go to checkout ready`, c);
        if (id.startsWith('pair-')) ok(await page.locator(`input[name="pair-pick"][value="${id}"]`).isChecked(), `11. ${name}: ?buy=${id} also picks that choice on the Pair card`);
        if (id === 'pair' || id === 'pair-spin') await shot(page, 'buy-' + id + '-' + name);   // exactly where the link lands
        await ctx.close();
      }
      {
        const { ctx, page } = await newPage(browser, opts, answer(LIVE));
        await page.clock.install({ time: new Date(AFTER) });
        await page.goto(BASE + '/walkabout.html?buy=kit', { waitUntil: 'load' });
        await settle(page);
        ok(await inView(page, '.kitpick') && /Nothing in your order yet/.test(await cartText(page)), `11. ${name}: ?buy=kit goes to the Kit's shirt and size pickers (sizes are the buyer's to pick)`);
        await shot(page, 'buy-kit-' + name);
        await ctx.close();
      }
    }
    const soldSpin = JSON.parse(JSON.stringify(LIVE)); soldSpin.left.spin = 0;
    const noShorts = JSON.parse(JSON.stringify(LIVE)); Object.keys(noShorts.extras).forEach(k => { if (k.startsWith('shorts|')) noShorts.extras[k] = 0; });
    for (const [label, url, api] of [
      ['plain /walkabout', '/walkabout.html', answer(LIVE)],
      ['an unknown id', '/walkabout.html?buy=rod-fly', answer(LIVE)],
      ['a sold-out rod', '/walkabout.html?buy=rod-spin', answer(soldSpin)],
      ['the Pair with spin sold out', '/walkabout.html?buy=pair', answer(soldSpin)],
      ['the Kit with no shorts left', '/walkabout.html?buy=kit', answer(noShorts)],
      ['the checkout not answering', '/walkabout.html?buy=pair', fail()],
      ['a sold-out size (collared 2XL)', '/walkabout.html?buy=shirt-collared&size=2XL', answer(LIVE)],
      ['a size that does not exist', '/walkabout.html?buy=shorts&size=XXXL', answer(LIVE)],
      ['clothing with no size', '/walkabout.html?buy=shorts', answer(LIVE)],
      ['2 Spins with 1 spin left', '/walkabout.html?buy=pair-spin', answer(Object.assign(JSON.parse(JSON.stringify(LIVE)), { left: { spin: 1, baitcast: 32 } }))],
    ]) {
      const { ctx, page } = await newPage(browser, {}, api);
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + url, { waitUntil: 'load' });
      await page.waitForTimeout(2500);
      const y = await page.evaluate(() => window.scrollY);
      ok(y === 0 && /Nothing in your order yet/.test(await cartText(page)), `11. ${label}: the normal page, nothing added, no jump`, 'scrollY ' + y);
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html#offer', { waitUntil: 'load' });
      await settle(page);
      ok(await inView(page, '#offer') && /Nothing in your order yet/.test(await cartText(page)), '11. /walkabout#offer still goes to the offer, nothing added');
      await ctx.close();
    }
    // Pixel
    {
      const { ctx, page } = await newPage(browser, {}, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      const vc = (await events(page)).filter(e => e[0] === 'track' && e[1] === 'ViewContent');
      ok(vc.length === 1 && same(vc[0][2], { content_name: 'Walkabout', content_ids: ['rod-spin', 'rod-baitcast', 'pair', 'pair-spin', 'pair-baitcast', 'kit'], content_type: 'product', currency: 'AUD', value: 350 }), '11. Pixel: plain page sends one ViewContent with the six rod and kit ids, value $350 (lowest price), AUD', JSON.stringify(vc));
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html?buy=pair', { waitUntil: 'load' });
      await settle(page);
      const vc = (await events(page)).filter(e => e[0] === 'track' && e[1] === 'ViewContent');
      ok(vc.length === 1 && same(vc[0][2].content_ids, ['pair']) && vc[0][2].value === 650 && vc[0][2].content_type === 'product', '11. Pixel: ?buy=pair sends ViewContent for the Pair at $650', JSON.stringify(vc));
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, fail());
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await page.waitForTimeout(2500);
      const vc = (await events(page)).filter(e => e[0] === 'track' && e[1] === 'ViewContent');
      ok(vc.length === 1 && vc[0][2].content_ids.length === 6, '11. Pixel: with the checkout not answering, ViewContent still goes once', JSON.stringify(vc));
      await ctx.close();
    }
    for (const broken of [false, true]) {
      let posted = 0;
      const api = (route) => { if (route.request().method() === 'POST') { posted++; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'test stop' }) }); } return answer(LIVE)(route); };
      const { ctx, page } = await newPage(browser, {}, api);
      if (broken) await page.addInitScript(() => { window.fbq = function(){ throw new Error('pixel broken'); }; });
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html?buy=pair', { waitUntil: 'load' });
      await settle(page);
      await page.evaluate(() => { document.querySelector('[data-add="kit"]').click(); document.querySelector('[data-add="rod-spin"]').click(); document.querySelector('[data-addx="shorts"]').click(); });
      await page.waitForTimeout(300);
      const total = await page.locator('#cart-total').innerText();
      await page.locator('#cart-go').click();
      await page.waitForTimeout(800);
      if (!broken) {
        const ic = (await events(page)).filter(e => e[0] === 'track' && e[1] === 'InitiateCheckout');
        const d = ic[0] && ic[0][2];
        ok(ic.length === 1 && same(d.content_ids, ['pair', 'kit', 'rod-spin', 'shorts-m']) && same(d.contents, [{id: 'pair', quantity: 1}, {id: 'kit', quantity: 1}, {id: 'rod-spin', quantity: 1}, {id: 'shorts-m', quantity: 1}]) && d.content_type === 'product' && d.currency === 'AUD' && d.value === parseFloat(total.replace(/[^0-9.]/g, '')) && d.num_items === 4,
          '11. Pixel: InitiateCheckout names the Pair, Kit, Spin and the shorts size, with the order total ' + total, JSON.stringify(ic));
      }
      ok(posted === 1, `11. Checkout still opens when the pixel ${broken ? 'throws an error' : 'works'}`, 'POSTs: ' + posted);
      await ctx.close();
    }
    // Product block
    const ld = async (page) => page.evaluate(() => JSON.parse(document.getElementById('walkabout-products').textContent)['@graph'].map(p => [p.sku, p.offers.price, p.offers.availability.replace('https://schema.org/', '')].join(' ')));
    {
      const { ctx, page } = await newPage(browser, { javaScriptEnabled: false }, fail());
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      const got = await ld(page);
      ok(same(got.slice(0, 7), ['rod-spin 350.00 InStock', 'rod-baitcast 350.00 InStock', 'pair 650.00 InStock', 'pair-spin 650.00 InStock', 'pair-baitcast 650.00 InStock', 'kit 750.00 InStock', 'shirt-collared-m 89.00 InStock']) && got.length === 24, '11. Product block is in the page as built (no script): 6 rod options and the Kit, 18 clothing sizes', JSON.stringify(got));
      await ctx.close();
    }
    {
      const soldBait = JSON.parse(JSON.stringify(LIVE)); soldBait.left.baitcast = 0;
      const { ctx, page } = await newPage(browser, {}, answer(soldBait));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      const got = await ld(page);
      ok(same(got.slice(0, 6), ['rod-spin 350.00 InStock', 'rod-baitcast 350.00 OutOfStock', 'pair 650.00 OutOfStock', 'pair-spin 650.00 InStock', 'pair-baitcast 650.00 OutOfStock', 'kit 750.00 OutOfStock']) && got.includes('shirt-collared-2xl 89.00 OutOfStock') && got.includes('shirt-collared-xl 89.00 InStock'), '11. Product block follows the checkout: baitcast sold out takes Baitcast, Pair, 2 Baitcasts and Kit out; sold-out sizes out', JSON.stringify(got));
      await ctx.close();
    }
    // Pair card: two of the same
    for (const [name, opts] of WIDTHS) {
      const { ctx, page } = await newPage(browser, opts, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      ok(await page.locator('input[name="pair-pick"][value="pair"]').isChecked(), `11. ${name}: the Pair card starts on 1 Spin + 1 Baitcast`);
      await page.locator('.pairpick label', { hasText: '2 Baitcasts' }).click();
      await page.locator('[data-add="pair"]').click();
      await page.waitForTimeout(400);
      const c = await cartText(page);
      ok(/The Pair: 2 Baitcasts, each with a spare tip, plus 2 Barefoot baitcaster reel covers/.test(c) && /\$650/.test(c) && /Total \$675/.test((await page.locator('#shop-cart').innerText()).replace(/\s+/g, ' ')), `11. ${name}: picking 2 Baitcasts and Get the Pair puts 2 Baitcasts at $650 in the order ($675 with postage)`, c);
      await page.evaluate(() => document.querySelector('.hero-offer').scrollIntoView({ block: 'center', behavior: 'instant' })); await page.waitForTimeout(400);
      await page.locator('.hero-offer').screenshot({ path: path.join(OUT, 'pair-card-' + name + '.jpg'), type: 'jpeg', quality: 86 });
      await page.evaluate(() => document.getElementById('shop-cart').scrollIntoView({ block: 'center', behavior: 'instant' })); await page.waitForTimeout(400);
      await page.locator('#shop-cart').screenshot({ path: path.join(OUT, 'order-box-plus-' + name + '.jpg'), type: 'jpeg', quality: 86 });
      await ctx.close();
    }
    {
      const low = JSON.parse(JSON.stringify(LIVE)); low.left = { spin: 1, baitcast: 32 };
      const { ctx, page } = await newPage(browser, {}, answer(low));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      const st = await page.evaluate(() => [].map.call(document.querySelectorAll('input[name="pair-pick"]'), r => [r.value, r.disabled, r.parentNode.innerText.trim()]));
      ok(same(st, [['pair', false, '1 Spin + 1 Baitcast'], ['pair-spin', true, '2 Spins (sold out)'], ['pair-baitcast', false, '2 Baitcasts']]), '11. With 1 spin left, 2 Spins shows (sold out) and cannot be picked', JSON.stringify(st));
      await ctx.close();
    }
    {
      const noSpin = JSON.parse(JSON.stringify(LIVE)); noSpin.left = { spin: 0, baitcast: 32 };
      const { ctx, page } = await newPage(browser, {}, answer(noSpin));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      const picked = await page.evaluate(() => document.querySelector('input[name="pair-pick"]:checked').value);
      ok(picked === 'pair-baitcast', '11. With no spins left, the Pair card moves to 2 Baitcasts by itself', picked);
      await ctx.close();
    }
    // Reel covers (GW, 8 Dec 2026): one per baitcast rod. The Pair card's list follows the choice; the Single card says it.
    {
      const { ctx, page } = await newPage(browser, {}, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      const list = () => page.evaluate(() => [].filter.call(document.querySelectorAll('.hero-offer .checklist li'), li => li.offsetParent !== null).map(li => li.innerText.trim()));
      const WANT = {
        pair: ['1 spin and 1 baitcast.', 'Each rod comes with a spare tip: 4 tips between 2 rods.', 'Barefoot baitcaster reel cover.', '2027 Darwin Barra Bite-Time Calendar.'],
        'pair-spin': ['2 spins.', 'Each rod comes with a spare tip: 4 tips between 2 rods.', '2027 Darwin Barra Bite-Time Calendar.'],
        'pair-baitcast': ['2 baitcasts.', 'Each rod comes with a spare tip: 4 tips between 2 rods.', '2 Barefoot baitcaster reel covers.', '2027 Darwin Barra Bite-Time Calendar.'],
      };
      const first = await list();
      ok(same(first, WANT.pair), '12. Pair card is built showing 1 Spin + 1 Baitcast with 1 reel cover', JSON.stringify(first));
      for (const [key, label] of [['pair-spin', '2 Spins'], ['pair-baitcast', '2 Baitcasts'], ['pair', '1 Spin + 1 Baitcast']]) {
        await page.locator('.pairpick label', { hasText: label }).click();
        await page.waitForTimeout(200);
        const got = await list();
        ok(same(got, WANT[key]), `12. Picking ${label} shows its own list (${key === 'pair-spin' ? 'no reel cover' : key === 'pair' ? '1 reel cover' : '2 reel covers'})`, JSON.stringify(got));
      }
      const single = await page.evaluate(() => document.querySelector('[data-add="rod-spin"]').closest('.shopcard').innerText);
      ok(single.includes('The Baitcast also comes with a Barefoot baitcaster reel cover.'), '12. Single card says the Baitcast comes with a reel cover');
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage(browser, {}, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html?buy=pair-baitcast', { waitUntil: 'load' });
      await settle(page);
      const got = await page.evaluate(() => [].filter.call(document.querySelectorAll('.hero-offer .checklist li'), li => li.offsetParent !== null).map(li => li.innerText.trim()));
      ok(got.includes('2 Barefoot baitcaster reel covers.') && got.includes('2 baitcasts.'), '12. ?buy=pair-baitcast also turns the Pair card list to 2 Baitcasts', JSON.stringify(got));
      await ctx.close();
    }
    for (const [name, opts] of WIDTHS) {
      const { ctx, page } = await newPage(browser, opts, answer(LIVE));
      await page.clock.install({ time: new Date(AFTER) });
      await page.goto(BASE + '/walkabout.html', { waitUntil: 'load' });
      await settle(page);
      for (const [key, label] of [['pair-spin', '2 Spins'], ['pair-baitcast', '2 Baitcasts']]) {
        await page.locator('.pairpick label', { hasText: label }).click();
        await page.evaluate(() => document.querySelector('.hero-offer').scrollIntoView({ block: 'center', behavior: 'instant' })); await page.waitForTimeout(400);
        await page.locator('.hero-offer').screenshot({ path: path.join(OUT, 'pair-card-' + key + '-' + name + '.jpg'), type: 'jpeg', quality: 86 });
      }
      await page.evaluate(() => document.querySelector('[data-add="rod-spin"]').closest('.shopcard').scrollIntoView({ block: 'center', behavior: 'instant' })); await page.waitForTimeout(400);
      await page.locator('.shopcard', { has: page.locator('[data-add="rod-spin"]') }).last().screenshot({ path: path.join(OUT, 'single-card-' + name + '.jpg'), type: 'jpeg', quality: 86 });
      await ctx.close();
    }
    // Shipping & returns page
    for (const [name, opts] of WIDTHS) {
      const { ctx, page } = await newPage(browser, opts, fail());
      await page.goto(BASE + '/shipping-returns.html', { waitUntil: 'load' });
      await walk(page);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(wide <= 0, `11. ${name}: shipping & returns page fits the screen`, 'overflow ' + wide + 'px');
      await page.screenshot({ path: path.join(OUT, 'shipping-returns-' + name + '.jpg'), type: 'jpeg', quality: 86, fullPage: true });
      await ctx.close();
    }
  }

  await browser.close();
  console.log(fails ? '\n' + fails + ' CHECK(S) FAILED' : '\nALL CHECKS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
