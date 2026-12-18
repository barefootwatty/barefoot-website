// DRAFT live check. First saved from the 1 Dec 2026 Walkabout job, then brought up to date for the tidy-up after
// the Founding sell-out. Opens the real live pages at phone (375px) and laptop (1440px) width and confirms what a
// visitor sees from first paint: /walkabout, the home page's Walkabout strip, the thank-you page, and that
// /walkabout-early lands on /walkabout. Read-only: nothing is added to an order and the checkout button is never
// pressed. NB every request that is not to the Barefoot site itself is blocked, so the Meta pixel never fires and
// these visits stay out of the ad numbers. The thank-you page is opened with that blocking too, so no sale is counted.
// Which words /walkabout should show depends on the time: the Christmas words until "christmas_order_by" in the live
// assets/walkabout-shop.json, then GW's after-Christmas words (8 Dec 2026: last post Fri 18 Dec, none until Mon 4 Jan):
// "Order by 17 December with Express Post for Christmas." until "express_order_by", then "Orders from now on post
// on Monday 4 January.", and from "christmas_words_end" (4 January) the settled words: that line gone everywhere,
// the strip just "Still on sale.". The expected words are typed in below.
//
// Run from anywhere (needs Node and Playwright with Chromium; behind a proxy it uses HTTPS_PROXY):
//   mkdir -p /tmp/shoplive && node pipeline/tools/shop_check_live.js /tmp/shoplive
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.argv[2];
const SITE = 'https://barefootfishingsafaris.com.au';

let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra && !cond ? '\n        ' + extra : '')); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const EXPRESS_LINE = 'Order by 17 December with Express Post for Christmas.', LAST_POST = 'Friday 18 December is the last post for the year.';
const BREAK_LINE = 'Holiday posting: orders placed from 18 December go in the post on Monday 4 January.';
const pastWords = (express) => { const l = express ? EXPRESS_LINE : BREAK_LINE; return { line: l, extra: express ? [LAST_POST] : [], heading: 'The Walkabout is still on sale.', note: 'Every rod comes with a spare tip.', ship: 'The rods are in Darwin and every one is checked before it ships.\n' + l + (express ? '\n' + LAST_POST : ''), strip: 'STILL ON SALE. ' + l }; };
let PAST = pastWords(true);
const SETTLED = { heading: 'The Walkabout is still on sale.', note: 'Every rod comes with a spare tip.', ship: 'The rods are in Darwin and every one is checked before it ships.', strip: 'STILL ON SALE.' };
const FOUNDING_LINE = 'The Founding hundred have sold.';
const XMAS = { heading: 'Get one in time for Christmas.', note: 'Order by Monday 7 December for Christmas.',
  ship: 'The rods are in Darwin and every one is checked before it ships.\nOrder by Monday 7 December for Parcel Post before Christmas.\nOrders post between 8 and 10 December.' };
const POST_LINE = 'Orders post between 8 and 10 December.', POST_UNTIL = Date.parse('2026-12-10T23:59:59+09:30');
const LAST_LINE = 'Holiday posting: orders placed from 18 December go in the post on Monday 4 January.', LAST_UNTIL = Date.parse('2027-01-04T00:00:00+09:30');

const WATCH = () => {
  window.__seen = {};
  const vis = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hidden) return false; return true; };
  const snap = () => {
    if (!document.body) return;
    const put = (k, v) => { (window.__seen[k] = window.__seen[k] || {})[v] = 1; };
    document.querySelectorAll('[data-price]').forEach(el => put('price:' + el.getAttribute('data-price'), el.textContent));
    document.querySelectorAll('[data-buy-label]').forEach(el => put('label', el.textContent));
    document.querySelectorAll('[data-founding-only]').forEach(el => put('foundingBlocks', vis(el) ? 'SHOWING' : 'hidden'));
    (document.body.innerText || '').split('\n').forEach(line => { if (/founding/i.test(line)) put('foundingLines', line.trim()); });
  };
  new MutationObserver(snap).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  document.addEventListener('readystatechange', snap);
  document.addEventListener('DOMContentLoaded', snap);
  window.__snap = snap;
};

const WIDTHS = [['phone', { viewport: { width: 375, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['laptop', { viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 }]];
const width = async (page, w, label) => { const m = await page.evaluate(() => ({ iw: window.innerWidth, sw: document.documentElement.scrollWidth })); ok(m.iw === w && m.sw <= m.iw, label + ': true width ' + m.iw + 'px, no sideways scroll', JSON.stringify(m)); };
const lines = (page, re) => page.evaluate((src) => { document.querySelectorAll('details').forEach(d => { d.open = true; }); const r = new RegExp(src, 'i'); return (document.body.innerText || '').split('\n').map(l => l.trim()).filter(l => r.test(l)); }, re.source);
const faq = async (page, q) => (await page.locator('details', { has: page.locator('summary', { hasText: q }) }).evaluate(d => { d.open = true; return d.querySelector('p').innerText; })).trim();
const text = async (page, sel) => (await page.locator(sel).first().textContent()).trim();
// NB styles.css sets html{scroll-behavior:smooth}: scroll with behavior 'instant' and wait, or a screenshot comes out blank.
const walk = async (page) => {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 600) { await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y); await page.waitForTimeout(80); }
  await page.waitForLoadState('networkidle').catch(() => {});
};
const to = async (page, sel, gap = 14) => { await page.evaluate(([sl, g]) => { const head = document.querySelector('header.site'); const off = (head ? head.getBoundingClientRect().height : 0) + g; const r = document.querySelector(sl).getBoundingClientRect(); window.scrollTo({ top: Math.max(0, r.top + window.scrollY - off), behavior: 'instant' }); }, [sel, gap]); await page.waitForTimeout(500); };
const shot = (page, n) => page.screenshot({ path: path.join(OUT, 'live-' + n + '.jpg'), type: 'jpeg', quality: 88 });

(async () => {
  const browser = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const newPage = async (opts) => {
    const ctx = await browser.newContext(Object.assign({ reducedMotion: 'reduce' }, opts));
    const page = await ctx.newPage();
    // Only the Barefoot site itself is loaded: no Meta pixel, no YouTube, so these visits never show up in the ad numbers.
    await page.route('**/*', (route) => (new URL(route.request().url()).origin === SITE ? route.continue() : route.abort()));
    return { ctx, page };
  };

  // The live settings say which words /walkabout should be showing right now.
  const { ctx: c0, page: p0 } = await newPage({});
  const shop = await (await p0.request.get(SITE + '/assets/walkabout-shop.json', { headers: { 'Cache-Control': 'no-cache' } })).json();
  await c0.close();
  const xmas = Date.now() < Date.parse(shop.christmas_order_by);
  const settled = !xmas && Date.now() >= Date.parse(shop.christmas_words_end);
  const express = Date.now() < Date.parse(shop.express_order_by);
  PAST = pastWords(express);
  const AFTER_LINE = PAST.line;
  const W = xmas ? XMAS : settled ? SETTLED : PAST;
  console.log('Now is ' + (xmas ? 'before christmas_order_by (' + shop.christmas_order_by + ')' : settled ? 'past christmas_words_end (' + shop.christmas_words_end + ')' : (express ? 'between christmas_order_by and express_order_by' : 'between express_order_by and christmas_words_end')) + ', so /walkabout should show the ' + (xmas ? 'Christmas' : settled ? 'settled (4 January on)' : express ? 'Express-for-Christmas' : 'back-on-4-January') + ' words.');
  ok(shop.express_order_by === '2026-12-17T23:59:59+09:30' && shop.christmas_words_end === '2027-01-04T00:00:00+09:30', 'Shop settings: express_order_by is the end of Thu 17 December and christmas_words_end midnight 3/4 January, Darwin time (' + shop.express_order_by + ', ' + shop.christmas_words_end + ')');
  const fLines = String(shop.closed_message).match(/founding/i);
  ok(!fLines, 'Shop settings: the closed message no longer mentions Founding ("' + shop.closed_message + '")');

  for (const [name, opts] of WIDTHS) {
    // ---- /walkabout ----
    {
      const { ctx, page } = await newPage(opts);
      await page.addInitScript(WATCH);
      const resp = await page.goto(SITE + '/walkabout', { waitUntil: 'load', timeout: 60000 });
      ok(resp && resp.status() === 200, name + ' /walkabout: live page opens (' + (resp && resp.status()) + ')');
      await page.waitForFunction(() => /left|Sold out/.test((document.querySelector('[data-kitleft]') || {}).textContent || ''), null, { timeout: 30000 });
      await page.waitForTimeout(500);
      await page.evaluate(() => window.__snap());
      const raw = await page.evaluate(() => window.__seen), s = {}; for (const k in raw) s[k] = Object.keys(raw[k]);
      await width(page, opts.viewport.width, name + ' /walkabout');
      ok(same([s['price:rod-spin'], s['price:pair'], s['price:kit']], [['$350'], ['$650'], ['$750']]), name + ' /walkabout: prices only ever read $350 / $650 / $750 from first paint', JSON.stringify([s['price:rod-spin'], s['price:pair'], s['price:kit']]));
      ok(same(s.label, ['Get a Walkabout']), name + ' /walkabout: both buttons only ever read "Get a Walkabout"', JSON.stringify(s.label));
      ok(same(s.foundingBlocks, ['hidden']), name + ' /walkabout: Founding blocks never showed', JSON.stringify(s.foundingBlocks));
      ok((s.foundingLines || []).every(l => l === FOUNDING_LINE), name + ' /walkabout: the only Founding line ever visible is "' + FOUNDING_LINE + '"', JSON.stringify(s.foundingLines));
      ok(await text(page, '[data-after-heading]') === W.heading, name + ' /walkabout: heading "' + W.heading + '"', await text(page, '[data-after-heading]'));
      const notes = await page.locator('[data-note]').allTextContents();
      ok(notes.length === 3 && notes.every(n => n === W.note), name + ' /walkabout: note under each price card "' + W.note + '"', JSON.stringify(notes));
      ok(await faq(page, 'When does it ship') === W.ship, name + ' /walkabout: shipping answer', await faq(page, 'When does it ship'));
      const head = (await page.locator('#head-clock').innerText()).replace(/\s+/g, ' ').trim(), line = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ').trim();
      if (xmas) ok(/ORDER IN THE NEXT/i.test(head) && /^Order in the next /.test(line), name + ' /walkabout: countdown showing in the strip and under the heading', JSON.stringify({ head, line }));
      else if (settled) {
        ok(head === SETTLED.strip && await page.locator('#founding-clock').isHidden() && (await page.locator('#head-clock .hc-tile').count()) === 0, name + ' /walkabout: no clock; strip reads just "' + SETTLED.strip + '" and the line under the heading has gone', JSON.stringify({ head, line }));
        const d = await lines(page, /christmas|\d{1,2} December/);
        ok(d.length === 0, name + ' /walkabout: no dated wording anywhere', JSON.stringify(d));
      } else {
        ok(head === PAST.strip && line === AFTER_LINE && (await page.locator('#head-clock .hc-tile').count()) === 0, name + ' /walkabout: no clock; strip reads "' + PAST.strip + '" and the line under the heading "' + AFTER_LINE + '"', JSON.stringify({ head, line }));
        const d = await lines(page, /christmas|\d{1,2} December/);
        ok(d.length === 3 + PAST.extra.length && d.every(l => l === AFTER_LINE || PAST.extra.includes(l)), name + ' /walkabout: the only dated wording anywhere is "' + [AFTER_LINE].concat(PAST.extra).join('" and "') + '"', JSON.stringify(d));
      }
      const kit = await text(page, '[data-kitleft]');
      ok((await page.locator('#shop-extras .shopextra').count()) === 3 && /of 30 left|Sold out/.test(kit), name + ' /walkabout: order panel loaded live stock (kit: "' + kit + '")');
      await walk(page);
      await to(page, '#offer .section-head', 30); await shot(page, name + '-walkabout-1-heading');
      await to(page, '.shopcards'); await shot(page, name + '-walkabout-2-price-cards');
      await page.locator('details', { has: page.locator('summary', { hasText: 'When does it ship' }) }).evaluate(d => { d.open = true; d.id = 'shot-ship'; });
      await to(page, '#shot-ship', 60); await shot(page, name + '-walkabout-3-shipping');
      await ctx.close();
    }
    // ---- home page strip ----
    {
      const { ctx, page } = await newPage(opts);
      const asked = [];
      page.on('request', (r) => { if (r.url().includes('/api/walkabout-checkout')) asked.push(r.url()); });
      const resp = await page.goto(SITE + '/', { waitUntil: 'load', timeout: 60000 });
      await page.waitForTimeout(1500);
      ok(resp && resp.status() === 200, name + ' home: live page opens');
      await width(page, opts.viewport.width, name + ' home');
      const f = await lines(page, /founding/);
      ok(f.length === 0 && asked.length === 0, name + ' home: no Founding wording, and no call to the checkout for a count', JSON.stringify({ f, asked }));
      ok(await page.locator('a.strip[href="/walkabout"]').isVisible(), name + ' home: the Walkabout strip is there and links to /walkabout');
      await walk(page); await to(page, 'a.strip[href="/walkabout"]', 24); await shot(page, name + '-home-strip');
      await ctx.close();
    }
    // ---- thank-you page ----
    {
      const { ctx, page } = await newPage(opts);
      const resp = await page.goto(SITE + '/walkabout-thanks', { waitUntil: 'load', timeout: 60000 });
      ok(resp && resp.status() === 200, name + ' thank-you: live page opens');
      await width(page, opts.viewport.width, name + ' thank-you');
      const d = await lines(page, /December|midnight/);
      const wantD = (Date.now() < POST_UNTIL ? [POST_LINE] : []).concat(Date.now() < LAST_UNTIL ? [LAST_LINE] : []);
      ok(same(d, wantD), name + ' thank-you: posting dates ' + (wantD.length ? 'read "' + wantD.join('" and "') + '" only' : 'gone'), JSON.stringify(d));
      await walk(page); await to(page, '.section-head h2', 20); await shot(page, name + '-thanks');
      await ctx.close();
    }
    // ---- early-access link ----
    {
      const { ctx, page } = await newPage(opts);
      const resp = await page.goto(SITE + '/walkabout-early#offer', { waitUntil: 'load', timeout: 60000 });
      const chain = []; for (let r = resp.request(); r; r = r.redirectedFrom()) chain.unshift(r.url());
      ok(resp.status() === 200 && new URL(page.url()).pathname === '/walkabout' && new URL(page.url()).hash === '#offer', name + ' /walkabout-early#offer lands on /walkabout#offer (the cancel link from an old early-access checkout)', JSON.stringify({ status: resp.status(), url: page.url(), chain }));
      const r2 = await page.request.get(SITE + '/walkabout-early', { maxRedirects: 0 });
      ok([307, 302].includes(r2.status()), name + ' /walkabout-early: a temporary redirect (' + r2.status() + ' to ' + r2.headers()['location'] + ')');
      const r3 = await page.request.get(SITE + '/walkabout-early.html', { maxRedirects: 5 });
      ok(r3.status() === 200 && new URL(r3.url()).pathname === '/walkabout', name + ' /walkabout-early.html also lands on /walkabout', r3.url());
      await ctx.close();
    }
  }
  await browser.close();
  console.log(fails ? '\n' + fails + ' LIVE CHECK(S) FAILED' : '\nALL LIVE CHECKS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(String(e).slice(0, 1500)); process.exit(2); });
