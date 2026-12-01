// DRAFT live check, saved from the 1 Dec 2026 Walkabout job. Opens the real live page at phone (375px) and laptop
// (1440px) width and confirms what a visitor sees from first paint. Read-only: nothing is added to an order and the
// checkout button is never pressed. NB every request that is not to the Barefoot site itself is blocked, so the Meta
// pixel never fires and this visit stays out of the ad numbers.
// The expected words are typed in by hand for that job: make them come from the shop settings before reusing it.
//
// Run from anywhere (needs Node and Playwright with Chromium; behind a proxy it uses HTTPS_PROXY):
//   mkdir -p /tmp/shoplive && node pipeline/tools/shop_check_live.js /tmp/shoplive
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.argv[2];
const SITE = 'https://barefootfishingsafaris.com.au';

let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra && !cond ? '\n        ' + extra : '')); };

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
    (document.body.innerText || '').split('\n').forEach(line => { if (/founding/i.test(line)) put('foundingLines', line.trim()); });
  };
  new MutationObserver(snap).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  document.addEventListener('readystatechange', snap);
  document.addEventListener('DOMContentLoaded', snap);
  window.__snap = snap;
};

(async () => {
  const browser = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  for (const [name, opts] of [['phone', { viewport: { width: 375, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['laptop', { viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 }]]) {
    const ctx = await browser.newContext(Object.assign({ reducedMotion: 'reduce' }, opts));
    const page = await ctx.newPage();
    // Only the Barefoot site itself is loaded: no Meta pixel, no YouTube, so this visit never shows up in the ad numbers.
    await page.route('**/*', (route) => (new URL(route.request().url()).origin === SITE ? route.continue() : route.abort()));
    await page.addInitScript(WATCH);
    const resp = await page.goto(SITE + '/walkabout', { waitUntil: 'load', timeout: 60000 });
    ok(resp && resp.status() === 200, name + ': live page opens (' + (resp && resp.status()) + ')');
    await page.waitForFunction(() => !document.getElementById('head-clock').hidden, null, { timeout: 30000 });
    await page.evaluate(() => window.__snap());
    const raw = await page.evaluate(() => window.__seen), s = {}; for (const k in raw) s[k] = Object.keys(raw[k]);
    const m = await page.evaluate(() => ({ iw: window.innerWidth, sw: document.documentElement.scrollWidth }));
    ok(m.iw === opts.viewport.width && m.sw <= m.iw, name + ': true width ' + m.iw + 'px, no sideways scroll', JSON.stringify(m));
    ok(JSON.stringify([s['price:rod-spin'], s['price:pair'], s['price:kit']]) === '[["$350"],["$650"],["$750"]]', name + ': item 5, prices only ever read $350 / $650 / $750 from first paint', JSON.stringify([s['price:rod-spin'], s['price:pair'], s['price:kit']]));
    ok(JSON.stringify(s.label) === '["Get a Walkabout"]', name + ': item 5, both buttons only ever read "Get a Walkabout"', JSON.stringify(s.label));
    ok(JSON.stringify(s.foundingBlocks) === '["hidden"]', name + ': item 5, Founding blocks never showed', JSON.stringify(s.foundingBlocks));
    ok(JSON.stringify(s.foundingLines) === '["The Founding hundred have sold."]', name + ': the only Founding line ever visible is "The Founding hundred have sold."', JSON.stringify(s.foundingLines));
    ok(JSON.stringify(s.heading) === '["Get one in time for Christmas."]', name + ': item 3, heading "Get one in time for Christmas."', JSON.stringify(s.heading));
    const lis = await page.locator('[data-after-heading] + ul.checklist li').allTextContents();
    ok(lis[0] === 'The Founding hundred have sold.' && lis[1] === 'The Walkabout is still on sale.' && lis.length === 4, name + ': item 3, Founding line first, the other three lines kept', JSON.stringify(lis));
    ok(JSON.stringify(s.note) === '["Order by Monday 7 December for Christmas."]', name + ': item 4, note under all three price cards', JSON.stringify(s.note));
    const faq = async (q) => (await page.locator('details', { has: page.locator('summary', { hasText: q }) }).locator('p').innerHTML()).trim();
    ok(await faq('postage') === 'Australia: $25, or $30 Express.<br>New Zealand: $45.<br>Papua New Guinea: $75.<br>Rest of the world: $80. The buyer pays any import taxes.', name + ': item 1, postage FAQ', await faq('postage'));
    ok(await faq('When does it ship') === 'The rods are in Darwin and every one is checked before it ships.<br>Order by Monday 7 December for Parcel Post before Christmas.<br>Orders post between 8 and 10 December.', name + ': item 2, shipping FAQ', await faq('When does it ship'));
    const clockTxt = (await page.locator('#founding-clock').innerText()).replace(/\s+/g, ' ');
    ok(/^Order in the next \d+ days? \d\d hrs \d\d min \d\d sec for Parcel Post before Christmas\.$/.test(clockTxt) && await page.locator('#head-clock').isVisible(), name + ': countdown strip and line still showing', clockTxt);
    const extras = await page.locator('#shop-extras .shopextra').count();
    const kit = (await page.locator('[data-kitleft]').textContent()).trim();
    ok(extras === 3 && /of 30 left|Sold out/.test(kit), name + ': order panel loaded live stock (kit: "' + kit + '")');

    // screenshots from the live site
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 600) { await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y); await page.waitForTimeout(80); }
    await page.waitForLoadState('networkidle').catch(() => {});
    const headH = await page.evaluate(() => document.querySelector('header.site').getBoundingClientRect().height);
    const to = async (sel, gap = 14) => { await page.evaluate(([sl, off]) => { const r = document.querySelector(sl).getBoundingClientRect(); window.scrollTo({ top: Math.max(0, r.top + window.scrollY - off), behavior: 'instant' }); }, [sel, headH + gap]); await page.waitForTimeout(500); };
    const shot = (n) => page.screenshot({ path: path.join(OUT, 'live-' + name + '-' + n + '.jpg'), type: 'jpeg', quality: 88 });
    await to('#offer .section-head [data-after-heading]', 40); await shot('1-heading');
    await to('.shopcards'); await shot('2-price-cards');
    for (const q of ['postage', 'When does it ship']) await page.locator('details', { has: page.locator('summary', { hasText: q }) }).evaluate(d => d.open = true);
    await page.evaluate(() => { [...document.querySelectorAll('#faq details')].find(d => /postage/.test(d.textContent)).id = 'shot-faq'; });
    await to('#shot-faq'); await shot('3-faq');
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? '\n' + fails + ' LIVE CHECK(S) FAILED' : '\nALL LIVE CHECKS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(String(e).slice(0, 1500)); process.exit(2); });
