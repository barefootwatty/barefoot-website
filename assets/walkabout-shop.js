/* Walkabout shop — the order panel on walkabout.html.
   Prices and sizes come from assets/walkabout-shop.json. What is left to sell
   comes from the checkout (api/walkabout-checkout.js): rods from Stripe, shirts
   and shorts from the Barefoot Merch Manifest Google Sheet. The checkout
   re-checks every price and stock count on the server, so nothing here is
   trusted with money. */
(function(){
  var shop, live = {open:false}, cart = {};
  var checked = false; // true once the stock check has answered; until then the box says it is checking
  var $ = function(id){ return document.getElementById(id); };
  var money = function(c){ return '$' + (c % 100 ? (c/100).toFixed(2) : (c/100)); };

  // Founding prices are only ever shown once the checkout has said they are on. Until it answers (and if it
  // cannot), the page stays in the full-price state it is built in: the Founding hundred sold on 1 December 2026.
  function founding(){ return live.open === true && live.founding !== false; }
  // True while the checkout cannot read shirt and shorts stock from the Sheet. Rods are not affected.
  function checking(){ return live.open === true && live.clothing === 'checking'; }
  function outWords(){ return checking() ? ' (checking stock)' : ' (sold out)'; }
  var CHECKING = 'We are checking shirt and shorts stock right now, so they can\'t be ordered for a few minutes. Rods are fine to order.';
  // The Christmas words are temporary: they show only until "christmas_order_by" (walkabout-shop.json, Darwin time)
  // has passed. After that the lasting words show: the heading "The Walkabout is still on sale.", "Every rod comes
  // with a spare tip." under each price, and afterXmas() in the strip at the top, under the heading (where the clock
  // was) and in the shipping answer. walkabout.html is built with the lasting words, so they are written there too:
  // change both places.
  // afterXmas() (GW, 8 Dec 2026: last post from Darwin is Friday 18 December, then nothing until Monday 4 January)
  // is EXPRESS_XMAS until "express_order_by", then POST_BREAK (GW's holiday posting note, 18 Dec 2026). It takes itself down at "christmas_words_end"
  // (posting starts again): from then on the strip just says "Still on sale.", the line under the heading goes,
  // and the shipping answer keeps its first line only.
  var EXPRESS_XMAS = 'Order by 17 December with Express Post for Christmas.';
  var POST_BREAK = 'Holiday posting: orders placed from 18 December go in the post on Monday 4 January.';
  function beforeChristmas(){ return Date.now() < Date.parse(shop && shop.christmas_order_by || ''); }
  function expressOn(){ return Date.now() < Date.parse(shop && shop.express_order_by || ''); }
  function christmasWordsOn(){ return !(Date.now() >= Date.parse(shop && shop.christmas_words_end || '')); }
  function afterXmas(){ return expressOn() ? EXPRESS_XMAS : POST_BREAK; }
  // Which set of timed words the page should be showing: before christmas_order_by, then until express_order_by,
  // then until christmas_words_end, then after all three. The clock compares this every second to catch up after a sleep.
  function phase(){ return beforeChristmas() ? 'xmas' : !christmasWordsOn() ? 'settled' : expressOn() ? 'express' : 'break'; }
  // The note under each price card once Founding prices have ended.
  function foundingOver(){ return live.foundingLeft > 0 ? 'The Founding price has ended.' : beforeChristmas() ? 'Order by Monday 7 December for Christmas.' : 'Every rod comes with a spare tip.'; }
  // Timed lines on the page, all built hidden. A line marked data-until shows only until its time has passed;
  // a line marked data-from shows only once its time has passed; a line marked with both shows only between the
  // two. The time is written on the line itself, or is the name of a time in walkabout-shop.json
  // (data-until="christmas_order_by"). Until the settings have loaded, a named time reads as no time, so every
  // timed line stays hidden.
  function lineTime(el, attr){ var v = el.getAttribute(attr); return Date.parse(shop && shop[v] || v); }
  function untilLines(){
    var now = Date.now();
    [].forEach.call(document.querySelectorAll('[data-until],[data-from]'), function(el){
      var show = true;
      if (el.hasAttribute('data-from')) show = show && now >= lineTime(el, 'data-from');
      if (el.hasAttribute('data-until')) show = show && now < lineTime(el, 'data-until');
      el.hidden = !show;
    });
  }
  // With the page left open, the words change by themselves at the moment the next time passes. Only the words are
  // redrawn (timeWords), never the order box, so a size someone has picked, or a checkout that is still opening, is
  // left alone. A timer stops counting while a phone or laptop sleeps, so the clock also checks the real time every
  // second and catches up the moment the screen wakes (see clock).
  var changeTimer, wordsFor;
  function nextChange(){
    var now = Date.now(), next = Infinity, times = [Date.parse(shop.christmas_order_by || ''), Date.parse(shop.express_order_by || ''), Date.parse(shop.christmas_words_end || '')];
    [].forEach.call(document.querySelectorAll('[data-until]'), function(el){ times.push(lineTime(el, 'data-until')); });
    [].forEach.call(document.querySelectorAll('[data-from]'), function(el){ times.push(lineTime(el, 'data-from')); });
    times.forEach(function(t){ if (t > now && t < next) next = t; });
    clearTimeout(changeTimer);
    if (next - now < 2147483647) changeTimer = setTimeout(timeWords, next - now + 50);
  }
  // Every word on the page that depends on the time: the heading, the note under each price, the timed lines, the clock.
  function timeWords(){
    if (!shop) return;
    wordsFor = phase();
    if (!founding()) [].forEach.call(document.querySelectorAll('[data-note]'), function(n){ n.textContent = foundingOver(); });
    switchWords();
    untilLines();
    nextChange();
    clock();
  }

  // Countdown under the offer heading. While Founding prices are on it counts down to "founding_ends",
  // with the rods-left line above it once fewer than "founding_count_below" are left.
  // Once Founding prices have ended it counts down to "christmas_order_by", then shows afterXmas() instead of a clock.
  // The checkout itself decides the price on the server: this is only the clock people see.
  // Once Founding prices have ended, the Founding-only words step aside for the ones that are still true.
  function switchWords(){
    var over = !founding();
    [].forEach.call(document.querySelectorAll('[data-founding-only]'), function(el){ el.hidden = over; });
    [].forEach.call(document.querySelectorAll('[data-after-founding]'), function(el){ el.hidden = !over; });
    var h = document.querySelector('[data-after-heading]');
    if (h) h.textContent = live.foundingLeft > 0 ? 'The Founding price has ended.' : beforeChristmas() ? 'Get one in time for Christmas.' : 'The Walkabout is still on sale.';
    [].forEach.call(document.querySelectorAll('[data-buy-label]'), function(el){ el.textContent = over ? 'Get a Walkabout' : 'Founding rods'; });
  }

  var clockOn = false;
  function clock(){
    // "head-clock" is the countdown clock in the page header. It shows this same countdown as four tiles
    // (days, hrs, min, sec) with the words either side, and hides whenever this one does.
    var el = $('founding-clock'), head = $('head-clock');
    if (!el || !shop) return;
    // The page has crossed christmas_order_by, express_order_by or christmas_words_end since its words were last set (for one, a phone
    // that slept across it): set them all again now. timeWords comes back here once the words match the time.
    if (wordsFor !== undefined && wordsFor !== phase()) { timeWords(); return; }
    if (!live.open) { el.hidden = true; if (head) head.hidden = true; return; }
    var two = function(n){ return (n < 10 ? '0' : '') + n; };
    var tiles = function(ms){
      var s = Math.floor(ms / 1000), d = Math.floor(s / 86400);
      var tile = function(n, word){ return '<span class="hc-tile"><b>' + two(n) + '</b> <i>' + word + '</i></span> '; };
      return ' <span class="hc-tiles">' + tile(d, d === 1 ? 'day' : 'days') + tile(Math.floor(s % 86400 / 3600), 'hrs') + tile(Math.floor(s % 3600 / 60), 'min') + tile(s % 60, 'sec') + '</span> ';
    };
    var time = function(ms){
      var s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
      return '<span class="fc-time"><b>' + d + '</b> ' + (d === 1 ? 'day' : 'days') + ' <b>' + two(h) + '</b> hrs <b>' + two(m) + '</b> min <b>' + two(s % 60) + '</b> sec</span>';
    };
    var html = '', top = '';
    if (live.founding !== false) {
      var ends = shop.founding_ends ? Date.parse(shop.founding_ends) : NaN, ms = ends - Date.now();
      if (ms <= 0) { el.hidden = true; if (head) head.hidden = true; live.founding = false; build(); return; }
      if (!isNaN(ends)) {
        var gone = shop.founding_limit - live.foundingLeft;
        var leftWords = live.foundingLeft === 1 ? 'is 1 Founding rod' : 'are ' + live.foundingLeft + ' Founding rods';
        var countWords = gone > 0 ? gone + (gone === 1 ? ' rod has' : ' rods have') + ' gone so far, and there ' + leftWords + ' left.' : live.foundingLeft + ' of ' + shop.founding_limit + ' Founding rods left.';
        var showCount = live.foundingLeft > 0 && live.foundingLeft < shop.founding_count_below;
        var count = showCount ? '<span class="fc-count">' + countWords + '</span> ' : '';
        html = count + 'Founding price ends in ' + time(ms) + ', or when the first ' + shop.founding_limit + ' rods are gone.';
        top = '<span class="hc-lead">Founding price ends in</span>' + tiles(ms) + (showCount ? '<span class="hc-tail"><b>' + live.foundingLeft + '</b> Founding ' + (live.foundingLeft === 1 ? 'rod' : 'rods') + ' left</span>' : '');
      }
    } else {
      var by = shop.christmas_order_by ? Date.parse(shop.christmas_order_by) : NaN, left = by - Date.now(), after = false;
      if (left > 0) {
        html = 'Order in the next ' + time(left) + ' for Parcel Post before Christmas.';
        top = '<span class="hc-lead">Order in the next</span>' + tiles(left) + '<span class="hc-tail hc-long">for Parcel Post before Christmas</span>';
      } else if (!isNaN(by)) {
        // The clock has run out: the same two spots now say the rod is still on sale, with no clock and no red tiles.
        // The rest of the page changes over at the same moment (see nextChange). From christmas_words_end the strip
        // just says "Still on sale." and the spot under the heading is empty, so it hides.
        after = true;
        if (christmasWordsOn()) {
          html = afterXmas();
          top = '<span class="hc-lead">Still on sale.</span><span class="hc-tail">' + afterXmas() + '</span>';
        } else top = '<span class="hc-lead">Still on sale.</span>';
      }
    }
    el.hidden = !html;
    if (head) {
      head.hidden = !top;
      head.classList.toggle('hc-after', after === true);
      head.classList.toggle('hc-end', after === true && !christmasWordsOn());
      if (top && head.innerHTML !== top) head.innerHTML = top;
    }
    if (html && el.innerHTML !== html) el.innerHTML = html;
    // Keeps ticking while anything shows, so it can catch up after a sleep (see the top of clock).
    if ((html || top) && !clockOn) { clockOn = true; setInterval(clock, 1000); }
  }
  function rodPrice(sku){ var r = shop.rods[sku]; return founding() ? r.founding : r.full; }
  function kitPrice(){ return founding() ? shop.kit.founding : shop.kit.full; }
  // Reel covers (GW, 8 Dec 2026): one Barefoot baitcaster reel cover with every baitcast rod, none with a spin rod.
  // Worked out from the option's baitcast rods and reel_covers in walkabout-shop.json, the same way as the checkout
  // (api/walkabout-checkout.js), the Meta feed (api/meta-catalog.js) and walkabout_meta.py.
  function reelCovers(key){ var it = key === 'kit' ? shop.kit : shop.rods[key]; return ((it && it.rods || {}).baitcast || 0) * ((shop.reel_covers || {}).per_baitcast || 0); }
  function reelPhrase(n){ var w = (shop.reel_covers || {}).words || 'Barefoot baitcaster reel cover'; return n < 1 ? '' : n === 1 ? 'a ' + w : n + ' ' + w + 's'; }
  function plusReel(key){ var n = reelCovers(key); return n ? ', plus ' + reelPhrase(n) : ''; }
  function item(sku){
    if (sku.indexOf('kit|') === 0){
      var k = sku.split('|');
      return {name: 'Expedition Kit: ' + (k[1] === 'shirt-hooded' ? 'hooded' : 'collared') + ' shirt ' + k[2] + ', shorts ' + k[3] + plusReel('kit'), price: kitPrice(), rod: true};
    }
    if (shop.rods[sku]) {
      var r = shop.rods[sku];
      // Two of the same: "The Pair: 2 Baitcasts, each with a spare tip, plus 2 Barefoot baitcaster reel covers".
      return {name: (r.choice_of ? 'The Pair: ' + r.label + ', each with a spare tip' : r.short === 'The Pair' ? 'The Pair, each with a spare tip' : 'Single, ' + r.short + ', with a spare tip') + plusReel(sku), price: rodPrice(sku), rod: true};
    }
    var p = sku.split('|'), x = shop.extras[p[0]];
    return {name: x.name + ', ' + p[1], price: x.price, rod: false};
  }
  function leftOf(sku){
    if (!live.open) return 99;
    if (sku.indexOf('kit|') === 0){
      var k = sku.split('|');
      return Math.min(live.kitsLeft, live.left.spin, live.left.baitcast, live.extras[k[1] + '|' + k[2]] || 0, live.extras[shop.kit.shorts + '|' + k[3]] || 0);
    }
    // A rod option: how many of it the rods left can make (2 Spins takes two spin rods each time).
    if (shop.rods[sku]) return Math.min.apply(null, Object.keys(shop.rods[sku].rods).map(function(kind){ return Math.floor((live.left[kind] || 0) / shop.rods[sku].rods[kind]); }));
    return live.extras[sku] == null ? 0 : live.extras[sku];
  }

  // ---------- Meta shop: product links, pixel product ids, the Product block ----------
  // Every product Meta knows about has a feed id (/api/meta-catalog). A rod option or the Kit is its own id
  // (rod-spin, pair-spin, kit); a shirt or shorts size is the garment, a dash, and the size in lower case with
  // spaces taken out (shirt-collared-l, shorts-kids10). The Kit in any sizes is 'kit'.
  var ROD_IDS = ['rod-spin', 'rod-baitcast', 'pair', 'pair-spin', 'pair-baitcast', 'kit'];
  function sizeId(sku, size){ return sku + '-' + String(size).toLowerCase().replace(/\s+/g, ''); }
  function feedId(key){
    if (key.indexOf('kit|') === 0) return 'kit';
    if (shop.rods[key]) return key;
    var p = key.split('|');
    return shop.extras[p[0]] ? sizeId(p[0], p[1]) : '';
  }
  // /walkabout?buy=<id> is the link on each product in the Meta shop; clothing adds &size=<size>. Read once.
  var BUY = (function(){ try { var q = new URLSearchParams(location.search); return {id: q.get('buy') || '', size: q.get('size') || ''}; } catch (e) { return {id: '', size: ''}; } })();
  var buyDone = false;
  // The order-box key a ?buy= link asks for, or '' if it names nothing the shop sells.
  function buyKey(){
    if (!shop || !BUY.id) return '';
    if (BUY.id === 'kit' || (shop.rods[BUY.id] && ROD_IDS.indexOf(BUY.id) > -1)) return BUY.id;
    var x = shop.extras[BUY.id];
    return x && Object.prototype.hasOwnProperty.call(x.sizes, BUY.size) ? BUY.id + '|' + BUY.size : '';
  }
  function keyPrice(key){ return key === 'kit' ? kitPrice() : shop.rods[key] ? rodPrice(key) : shop.extras[key.split('|')[0]].price; }
  // An Expedition Kit can be ordered right now: kits left, both rods left, and at least one shirt size and one
  // shorts size in stock. The same rule as the Meta feed (api/meta-catalog.js).
  function kitOnSale(){
    if (!live.open || checking() || !(live.kitsLeft >= 1) || !(live.left.spin >= 1) || !(live.left.baitcast >= 1)) return false;
    var any = function(sku){ return Object.keys(shop.extras[sku].sizes).some(function(size){ return leftOf(sku + '|' + size) >= 1; }); };
    return shop.kit.shirts.some(any) && any(shop.kit.shorts);
  }
  function onSale(key){
    if (key === 'kit') return kitOnSale();
    if (!live.open) return false;
    if (!shop.rods[key] && checking()) return false;
    return leftOf(key) >= 1;
  }
  // Opens the page with the product from ?buy= in the order box, the box in view and ready to pay, once the checkout
  // has said it can be sold. The Kit needs a shirt and sizes picked, so the page goes to the Kit's pickers. A
  // sold-out or unknown id leaves the page exactly as it is.
  function buyLink(){
    if (buyDone || !live.open) return;
    buyDone = true;
    var key = buyKey();
    if (!key || !onSale(key)) return;
    if (key === 'kit') { var k = document.querySelector('.kitpick'); if (k) k.scrollIntoView({block: 'center'}); return; }
    if (shop.rods[key] && (key === 'pair' || shop.rods[key].choice_of === 'pair')) pickPair(key);
    if (!cart[key]) { cart[key] = 1; render(); }
    // The whole box in view where it fits (computers). On a phone the box is taller than the screen, so its top
    // goes just under the header: what is in the order, the postage and the total show, with the button a short scroll below.
    var box = $('shop-cart'), head = document.querySelector('header.site'), top = head ? head.getBoundingClientRect().height + 12 : 12;
    if (box.offsetHeight + top < window.innerHeight - 70) box.scrollIntoView({block: 'center'});
    else window.scrollTo({top: Math.max(0, box.getBoundingClientRect().top + window.pageYOffset - top)});
  }
  // Meta pixel ViewContent, sent once the checkout has answered (or could not), so the price is the one the checkout
  // would charge. With a ?buy= link it names that product; otherwise the six rod options and the Kit, valued at the
  // lowest of their prices. Only on a page that asks for it (data-pixel-view on <body>). It can never hold anything up.
  var viewed = false;
  function viewContent(){
    if (viewed || !document.body || !document.body.hasAttribute('data-pixel-view')) return;
    viewed = true;
    try {
      if (typeof fbq !== 'function') return;
      var key = buyKey(), keys = key ? [key] : ROD_IDS.slice();
      var data = {content_name: 'Walkabout', content_ids: shop ? keys.map(function(k){ return k === 'kit' ? 'kit' : feedId(k); }) : (BUY.id ? [BUY.id] : ROD_IDS.slice()), content_type: 'product', currency: 'AUD'};
      if (shop) data.value = Math.min.apply(null, keys.map(keyPrice)) / 100;
      fbq('track', 'ViewContent', data);
    } catch (e) {}
  }
  // The Product block in the page head (written from the settings by pipeline/tools/walkabout_meta.py, in the
  // page's lasting state) is brought up to the checkout's live price and stock once it answers.
  function productBlock(){
    try {
      var el = $('walkabout-products');
      if (!el || !live.open) return;
      var keys = {};
      ROD_IDS.forEach(function(k){ keys[k] = k; });
      Object.keys(shop.extras).forEach(function(x){ Object.keys(shop.extras[x].sizes).forEach(function(size){ keys[sizeId(x, size)] = x + '|' + size; }); });
      var ld = JSON.parse(el.textContent);
      (ld['@graph'] || []).forEach(function(p){
        var key = keys[p.sku];
        if (!key || !p.offers) return;
        p.offers.price = (keyPrice(key) / 100).toFixed(2);
        p.offers.availability = 'https://schema.org/' + (onSale(key) ? 'InStock' : 'OutOfStock');
      });
      el.textContent = JSON.stringify(ld);
    } catch (e) {}
  }
  // The Pair card's choice: 1 Spin + 1 Baitcast (pair), 2 Spins (pair-spin) or 2 Baitcasts (pair-baitcast).
  // A choice the rods left can't make shows "(sold out)" and can't be picked; if the picked one sells out,
  // the first one that can still be made is picked instead.
  function pairChoices(){ return [].slice.call(document.querySelectorAll('input[name="pair-pick"]')); }
  function pickPair(key){ pairChoices().forEach(function(r){ r.checked = r.value === key; }); pairLines(); }
  function pairPicked(){ var r = pairChoices().filter(function(x){ return x.checked; })[0]; return r ? r.value : 'pair'; }
  function pairCard(){
    var picks = pairChoices();
    picks.forEach(function(r){
      var out = live.open && leftOf(r.value) < 1, label = r.parentNode.querySelector('[data-pick-label]');
      r.disabled = out;
      if (label) label.textContent = label.getAttribute('data-pick-label') + (out ? ' (sold out)' : '');
    });
    var on = picks.filter(function(r){ return r.checked && !r.disabled; })[0];
    if (!on) { var first = picks.filter(function(r){ return !r.disabled; })[0]; if (first) first.checked = true; }
    pairLines();
  }
  // The Pair card's list shows only the lines for the picked choice (data-pair names the choices a line is for):
  // "2 spins." and no reel cover for 2 Spins, "2 baitcasts." and "2 Barefoot baitcaster reel covers." for 2 Baitcasts.
  function pairLines(){
    var key = pairPicked();
    [].forEach.call(document.querySelectorAll('[data-pair]'), function(el){ el.hidden = el.getAttribute('data-pair').split(' ').indexOf(key) < 0; });
  }

  function postage(){
    var region = $('cart-region').value, p = shop.postage[region], hasRod = false, any = false;
    Object.keys(cart).forEach(function(s){ any = true; if (shop.rods[s] || s.indexOf('kit|') === 0) hasRod = true; });
    if (!any) return {cents: 0, text: '–'};
    if (hasRod){
      if (region === 'AU' && founding()) return {cents: 0, text: 'Free (Founding rod)'};
      return {cents: p.rod, text: money(p.rod) + (region === 'AU' ? ' (Express ' + money(p.rod_express) + ' at checkout)' : '')};
    }
    if (region === 'AU') return {cents: p.no_rod, text: money(p.no_rod)};
    return {cents: 0, text: 'Email Watty', blocked: true};
  }

  function render(){
    var lines = $('cart-lines'), total = 0, html = '';
    Object.keys(cart).forEach(function(sku){
      var it = item(sku), q = cart[sku];
      total += it.price * q;
      html += '<div class="cartline"><span>' + it.name + '<br><strong>' + money(it.price) + '</strong></span>' +
        '<span class="qty"><button type="button" aria-label="One less ' + it.name + '" data-dec="' + sku + '">&minus;</button>' +
        '<span>' + q + '</span><button type="button" aria-label="One more ' + it.name + '" data-inc="' + sku + '">+</button></span></div>';
    });
    lines.innerHTML = html || '<p class="cartempty">Nothing in your order yet.</p>';
    var post = postage();
    $('cart-post').textContent = post.text;
    $('cart-total').textContent = money(total + post.cents);
    var go = $('cart-go');
    go.disabled = !html || !live.open || !!post.blocked;
    var st = $('cart-status');
    if (!live.open) st.textContent = checked ? (live.message || shop.closed_message) : 'Checking stock. If this stays, refresh the page.';
    else if (post.blocked) st.textContent = 'For clothing posted overseas without a rod, email glenn@barefootfishingsafaris.com.au and Watty will sort the postage.';
    else st.textContent = '';
  }

  // Deposit waitlist: shows only for a rod that has sold out, and only when the shop file switches it on.
  function waitlist(){
    var box = $('shop-waitlist'), rows = $('waitlist-rows');
    if (!box || !rows) return;
    var w = live.open && live.waitlist && live.waitlist.pct ? live.waitlist : null, html = '';
    if (w) Object.keys(shop.rods).forEach(function(sku){
      var r = shop.rods[sku];
      if (r.choice_of) return;   // two of the same is picked on the Pair card, never held on the waitlist
      if (!Object.keys(r.rods).some(function(kind){ return w[kind]; })) return;
      var wp = shop.waitlist && shop.waitlist.prices && shop.waitlist.prices[sku] || r.full;
      var dep = Math.round(wp * w.pct / 100), bal = wp - dep;
      var what = r.short === 'The Pair' ? 'The Pair, each with a spare tip' : '1 ' + r.short + ', with a spare tip';
      html += '<div class="waitrow"><span><strong>' + what + '</strong><br>' + money(dep) + ' deposit today. ' + money(bal) + ' plus postage when the next batch lands.</span>' +
        '<button type="button" class="btn btn-primary" data-deposit="' + sku + '">Pay the ' + money(dep) + ' deposit</button></div>';
    });
    rows.innerHTML = html;
    box.hidden = !html;
  }
  function deposit(sku, btn){
    var st = $('waitlist-status'), label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Opening checkout…';
    var fail = function(msg){ if (st) st.textContent = msg; btn.disabled = false; btn.textContent = label; };
    fetch('/api/walkabout-checkout', {method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({deposit: true, from: location.pathname.replace(/\.html$/, ''), waitlist: $('cart-waitlist').checked, items: [{sku: sku, qty: 1}],
        src: (function(){ try { return typeof window.bfSource === 'function' ? window.bfSource() : null; } catch (e) { return null; } })()})})
      .then(function(r){ return r.json(); })
      .then(function(j){ if (j.ok && j.url) { location.href = j.url; return; } fail(j.error || 'The checkout did not open. Please try again.'); })
      .catch(function(){ fail('The checkout did not open. Please try again, or flick Watty an email at glenn@barefootfishingsafaris.com.au.'); });
  }

  function add(sku){
    var have = cart[sku] || 0;
    if (checking() && !shop.rods[sku]) { $('cart-status').textContent = CHECKING; return; }
    if (have + 1 > leftOf(sku)) { $('cart-status').textContent = 'Sorry, that is all we have left of that one.'; return; }
    cart[sku] = have + 1; render();
  }

  function build(){
    Object.keys(shop.rods).forEach(function(sku){
      var p = document.querySelector('[data-price="' + sku + '"]'), n = document.querySelector('[data-note="' + sku + '"]');
      if (p) p.textContent = money(rodPrice(sku));
      if (n) n.textContent = founding() ? 'Founding price. Then ' + money(shop.rods[sku].full) + '.' : foundingOver();
    });
    var kp = document.querySelector('[data-price="kit"]'), kn = document.querySelector('[data-note="kit"]'), kl = document.querySelector('[data-kitleft]');
    if (kp) kp.textContent = money(kitPrice());
    if (kn) kn.textContent = founding() ? 'Founding price. Then ' + money(shop.kit.full) + '.' : foundingOver();
    if (kl) kl.textContent = !live.open ? 'First ' + shop.kit.limit + ' only' : (live.kitsLeft > 0 ? live.kitsLeft + ' of ' + shop.kit.limit + ' left' : 'Sold out');
    // Low-stock line (low_stock in walkabout-shop.json): names only the rod types below show_below, from the live count.
    var sn = $('stock-note'), ls = shop.low_stock || {};
    if (sn) {
      var low = [];
      if (live.open && live.left && ls.show_below) [['spin','Spin'],['baitcast','Baitcast']].forEach(function(k){
        var n = live.left[k[0]];
        if (n > 0 && n < ls.show_below) low.push(n + ' ' + k[1] + (n === 1 ? '' : 's'));
      });
      sn.textContent = low.length ? 'Only ' + low.join(' and ') + ' left in this batch.' + (ls.next_batch ? ' The next batch is due around ' + ls.next_batch + '.' : '') : '';
      sn.hidden = !low.length;
    }
    var sizeOpts = function(sku){
      var o = '', x = shop.extras[sku];
      Object.keys(x.sizes).forEach(function(size){
        var left = live.open ? leftOf(sku + '|' + size) : 1;
        o += '<option value="' + size + '"' + (left < 1 ? ' disabled' : '') + '>' + size + (left < 1 ? outWords() : '') + '</option>';
      });
      return o;
    };
    var ks = $('kit-shirt'), kss = $('kit-shirt-size'), kso = $('kit-shorts-size');
    if (ks && kss && kso){
      var keep = [kss.value, kso.value];
      kss.innerHTML = sizeOpts(ks.value); kso.innerHTML = sizeOpts(shop.kit.shorts);
      // Put the buyer's size back only if it can still be ordered. A sold-out size is never left selected.
      var pick = function(sel, v){ if (v && [].some.call(sel.options, function(o){ return o.value === v && !o.disabled; })) sel.value = v; };
      pick(kss, keep[0]); pick(kso, keep[1]);
    }
    var box = $('shop-extras'), html = '';
    Object.keys(shop.extras).forEach(function(sku){
      var x = shop.extras[sku], opts = '';
      Object.keys(x.sizes).forEach(function(size){
        var left = live.open ? leftOf(sku + '|' + size) : 1;
        opts += '<option value="' + size + '"' + (left < 1 ? ' disabled' : '') + '>' + size + (left < 1 ? outWords() : '') + '</option>';
      });
      html += '<div class="card shopextra"><h4>' + x.name + '</h4><div class="xprice">' + money(x.price) + '</div>' +
        '<label class="small" for="size-' + sku + '">Size</label><select id="size-' + sku + '">' + opts + '</select>' +
        '<button type="button" class="btn btn-primary" data-addx="' + sku + '">Add to order</button></div>';
    });
    box.innerHTML = html;
    // Size lists on the "What's in the kit" cards: a size that has sold out is crossed through.
    // While shirt and shorts stock is being checked, nothing is marked as sold out.
    [].forEach.call(document.querySelectorAll('[data-sizes] [data-size]'), function(li){
      var size = li.getAttribute('data-size'), sku = li.parentNode.getAttribute('data-sizes');
      var out = live.open && !checking() && shop.extras[sku] && leftOf(sku + '|' + size) < 1;
      li.className = out ? 'out' : '';
      li.innerHTML = out ? '<s>' + size + '</s> sold out' : size;
    });
    pairCard();
    waitlist();
    render();
    timeWords();
  }

  document.addEventListener('change', function(e){ if (e.target && e.target.name === 'pair-pick') pairLines(); });
  document.addEventListener('click', function(e){
    var t = e.target.closest('[data-add],[data-addx],[data-inc],[data-dec],[data-deposit]');
    if (!t || !shop) return;
    if (t.dataset.deposit) { deposit(t.dataset.deposit, t); return; }
    if (t.dataset.add === 'kit') { add('kit|' + $('kit-shirt').value + '|' + $('kit-shirt-size').value + '|' + $('kit-shorts-size').value); $('shop-cart').scrollIntoView({behavior:'smooth', block:'center'}); }
    else if (t.dataset.add === 'pair') { add(pairPicked()); $('shop-cart').scrollIntoView({behavior:'smooth', block:'center'}); }
    else if (t.dataset.add) { add(t.dataset.add); $('shop-cart').scrollIntoView({behavior:'smooth', block:'center'}); }
    else if (t.dataset.addx) { add(t.dataset.addx + '|' + $('size-' + t.dataset.addx).value); $('shop-cart').scrollIntoView({behavior:'smooth', block:'center'}); }
    else if (t.dataset.inc) add(t.dataset.inc);
    else if (t.dataset.dec) { cart[t.dataset.dec]--; if (cart[t.dataset.dec] < 1) delete cart[t.dataset.dec]; render(); }
  });

  function start(){
    untilLines();
    $('cart-region').addEventListener('change', render);
    if ($('kit-shirt')) $('kit-shirt').addEventListener('change', build);
    $('cart-go').addEventListener('click', function(){
      var go = this; go.disabled = true; go.textContent = 'Opening checkout…';
      // Meta pixel: a checkout has started, with the order panel total. It only tells Facebook; it can never hold up or stop the checkout.
      // content_ids are the Meta feed ids of everything in the order (a kit in any sizes is 'kit', a shirt size is shirt-collared-l).
      try {
        if (typeof fbq === 'function') {
          var ic = {value: parseFloat($('cart-total').textContent.replace(/[^0-9.]/g, '')) || 0, currency: 'AUD'}, contents = [];
          Object.keys(cart).forEach(function(s){
            var id = feedId(s);
            if (!id) return;
            var have = contents.filter(function(c){ return c.id === id; })[0];
            if (have) have.quantity += cart[s]; else contents.push({id: id, quantity: cart[s]});
          });
          if (contents.length) {
            ic.content_ids = contents.map(function(c){ return c.id; });
            ic.contents = contents;
            ic.content_type = 'product';
            ic.num_items = contents.reduce(function(n, c){ return n + c.quantity; }, 0);
          }
          fbq('track', 'InitiateCheckout', ic);
        }
      } catch (e) {}
      fetch('/api/walkabout-checkout', {method:'POST', headers:{'Content-Type':'application/json'},
        // src: where the buyer came from (assets/walkabout-source.js). It only labels the order; it never changes a price.
        body: JSON.stringify({from: location.pathname.replace(/\.html$/, ''), region: $('cart-region').value, waitlist: $('cart-waitlist').checked,
          src: (function(){ try { return typeof window.bfSource === 'function' ? window.bfSource() : null; } catch (e) { return null; } })(),
          items: Object.keys(cart).map(function(s){ return {sku:s, qty:cart[s]}; })})})
        .then(function(r){ return r.json(); })
        .then(function(j){
          if (j.ok && j.url) { location.href = j.url; return; }
          $('cart-status').textContent = j.error || 'The checkout did not open. Please try again.';
          go.disabled = false; go.textContent = 'Go to checkout';
        })
        .catch(function(){
          $('cart-status').textContent = 'The checkout did not open. Please try again, or flick Watty an email at glenn@barefootfishingsafaris.com.au.';
          go.disabled = false; go.textContent = 'Go to checkout';
        });
    });
    fetch('assets/walkabout-shop.json', {cache:'no-store'}).then(function(r){ return r.json(); }).then(function(s){
      shop = s; build();
      return fetch('/api/walkabout-checkout').then(function(r){ return r.json(); }).then(function(j){
        if (j && j.ok) { checked = true; live = j; build(); productBlock(); buyLink(); }
        viewContent();
      });
    }).catch(function(){ if (shop) render(); viewContent(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
