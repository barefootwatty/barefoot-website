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

   Some phones keep nothing in storage for a page opened inside the Facebook or Instagram app (seen on iPhones,
   Dec 2026). So the same two visits also go in a cookie of this site's own (bf_src, 90 days, never read by anyone
   else's site), and this page's visit is held in memory. bfSource() reads storage, then the cookie, then memory, and
   if all three are empty it works the visit out again from the page's address. No cookie is set for a browser that
   said no on the privacy page. Coming back from the Stripe checkout is not a new source.

   window.bfSource() gives {first, last, fbc, fbp, off} for the checkout. "off" is true when the visitor has
   said no to the Meta pixel on this site (localStorage "bf-pixel-off" = "1"): then nothing is sent to Meta. */
(function(){
  var KEY = 'bf-source', FBC = 'bf-fbc', DAYS = 90, DAY = 864e5;
  function get(k){ try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v){ try { localStorage.setItem(k, v); } catch (e) {} }
  function clip(v, n){ return String(v || '').replace(/[^\w .:\/@+~-]/g, '').trim().slice(0, n || 60); }
  function cookie(name){ var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; }
  function off(){ return get('bf-pixel-off') === '1'; }
  var now = Date.now(), mem = {}, CK = 'bf_src', PARTS = ['s', 'm', 'c', 't', 'r', 'p', 'd', 'fb', 'g'];

  // This page view: its link tags, where it came from, and whether it was an ad click.
  function touchNow(){
    var q = new URLSearchParams(location.search), ref = '';
    try {
      if (document.referrer) {
        var host = new URL(document.referrer).hostname.replace(/^www\./, '');
        if (host && host !== 'checkout.stripe.com' && host !== location.hostname.replace(/^www\./, '')) ref = host;
      }
    } catch (e) {}
    return {s: clip(q.get('utm_source'), 40), m: clip(q.get('utm_medium'), 40), c: clip(q.get('utm_campaign')),
      t: clip(q.get('utm_content')), r: clip(ref), p: clip(location.pathname, 40), d: now,
      fb: q.get('fbclid') ? 1 : 0, g: (q.get('gclid') || q.get('gbraid') || q.get('wbraid')) ? 1 : 0};
  }

  // The cookie holds each visit as a short list of its parts, in the order of PARTS.
  function pack(t){ return t ? PARTS.map(function(k){ return t[k]; }) : 0; }
  function unpack(a){
    if (!Array.isArray(a) || !(Number(a[6]) > 0)) return null;
    var t = {};
    PARTS.forEach(function(k, i){ t[k] = k === 'd' ? Number(a[i]) : k === 'fb' || k === 'g' ? (a[i] ? 1 : 0) : clip(a[i], k === 's' || k === 'm' || k === 'p' ? 40 : 60); });
    return t;
  }
  function fromCookie(){
    try { var a = JSON.parse(cookie(CK) || '[]'), v = {}, f = unpack(a[0]), l = unpack(a[1]); if (f) v.first = f; if (l) v.last = l; return v; } catch (e) { return {}; }
  }
  function toCookie(v){
    try { document.cookie = CK + '=' + encodeURIComponent(JSON.stringify([pack(v.first), pack(v.last)])) + '; Max-Age=' + DAYS * 86400 + '; Path=/; SameSite=Lax; Secure'; } catch (e) {}
  }
  // What was kept: storage first, then the cookie.
  function kept(){
    var v = null;
    try { v = JSON.parse(get(KEY) || 'null'); } catch (e) {}
    return v && (v.first || v.last) ? v : fromCookie();
  }

  try {
    var touch = touchNow(), fbclid = new URLSearchParams(location.search).get('fbclid') || '';
    var fromSomewhere = touch.s || touch.m || touch.c || touch.r || touch.fb || touch.g;
    var v = kept();
    if (v.first && now - v.first.d > DAYS * DAY) v = {};
    if (v.last && now - v.last.d > DAYS * DAY) delete v.last;
    if (!v.first) v.first = touch;
    if (fromSomewhere || !v.last) v.last = touch;
    mem = v;
    set(KEY, JSON.stringify(v));
    if (!off()) toCookie(v);
    if (fbclid) set(FBC, JSON.stringify({v: 'fb.1.' + now + '.' + clip(fbclid, 200).replace(/\s/g, ''), d: now}));
  } catch (e) {}

  window.bfSource = function(){
    var v = kept(), f = null;
    if (!v.last) v = mem;
    if (!v.last) try { var t = touchNow(); v = {first: v.first || t, last: t}; } catch (e) {}
    try { f = JSON.parse(get(FBC) || 'null'); } catch (e) {}
    var fbc = cookie('_fbc') || (f && Date.now() - f.d < DAYS * DAY ? f.v : '');
    return {first: v.first || null, last: v.last || null, fbc: fbc, fbp: cookie('_fbp'), off: off()};
  };
})();
