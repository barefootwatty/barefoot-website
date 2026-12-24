/* Where a Walkabout buyer came from. Kept in the visitor's own browser for 90 days, nowhere else, until they
   order: then the order panel (walkabout-shop.js) sends it with the order and it goes on the Stripe order
   (api/_tracking.js). It never holds a name, an email or anything typed into the page.

   Two visits are remembered:
   - first: the very first visit to a page with this script (even a direct one);
   - last:  the latest visit that came from somewhere: link tags (utm_source and friends, as on the /r/ short
            links in vercel.json), another website, or a Meta or Google ad click. A plain direct visit later
            does not wipe it out.
   Meta's click id (fbclid) is also kept as Meta's own "fbc" form, in case the Meta pixel is blocked, so the
   sale can still be matched to the ad when the Stripe webhook tells Meta about it.

   Some phones keep nothing for a page opened inside the Facebook or Instagram app (seen on iPhones,
   Dec 2026). So this page's own visit is also held in memory, and used when the browser kept nothing.
   Coming back from the Stripe checkout is not a new source.

   window.bfSource() gives {first, last, fbc, fbp, off} for the checkout. "off" is true when the visitor has
   said no to the Meta pixel on this site (localStorage "bf-pixel-off" = "1"): then nothing is sent to Meta. */
(function(){
  var KEY = 'bf-source', FBC = 'bf-fbc', DAYS = 90, DAY = 864e5;
  function get(k){ try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v){ try { localStorage.setItem(k, v); } catch (e) {} }
  function clip(v, n){ return String(v || '').replace(/[^\w .:\/@+~-]/g, '').trim().slice(0, n || 60); }
  function cookie(name){ var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; }
  var now = Date.now(), mem = {};
  try {
    var q = new URLSearchParams(location.search), ref = '';
    try {
      if (document.referrer) {
        var host = new URL(document.referrer).hostname.replace(/^www\./, '');
        if (host && host !== 'checkout.stripe.com' && host !== location.hostname.replace(/^www\./, '')) ref = host;
      }
    } catch (e) {}
    var fbclid = q.get('fbclid') || '';
    var touch = {s: clip(q.get('utm_source'), 40), m: clip(q.get('utm_medium'), 40), c: clip(q.get('utm_campaign')),
      t: clip(q.get('utm_content')), r: clip(ref), p: clip(location.pathname, 40), d: now,
      fb: fbclid ? 1 : 0, g: (q.get('gclid') || q.get('gbraid') || q.get('wbraid')) ? 1 : 0};
    var fromSomewhere = touch.s || touch.m || touch.c || touch.r || touch.fb || touch.g;
    var v = {};
    try { v = JSON.parse(get(KEY) || '{}') || {}; } catch (e) { v = {}; }
    if (v.first && now - v.first.d > DAYS * DAY) v = {};
    if (v.last && now - v.last.d > DAYS * DAY) delete v.last;
    if (!v.first) v.first = touch;
    if (fromSomewhere || !v.last) v.last = touch;
    mem = v;
    set(KEY, JSON.stringify(v));
    if (fbclid) set(FBC, JSON.stringify({v: 'fb.1.' + now + '.' + clip(fbclid, 200).replace(/\s/g, ''), d: now}));
  } catch (e) {}

  window.bfSource = function(){
    var v = {}, f = null;
    try { v = JSON.parse(get(KEY) || '{}') || {}; } catch (e) {}
    if (!v.first && !v.last) v = mem;
    try { f = JSON.parse(get(FBC) || 'null'); } catch (e) {}
    var fbc = cookie('_fbc') || (f && Date.now() - f.d < DAYS * DAY ? f.v : '');
    return {first: v.first || null, last: v.last || null, fbc: fbc, fbp: cookie('_fbp'), off: get('bf-pixel-off') === '1'};
  };
})();
