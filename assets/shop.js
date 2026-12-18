/* The sales page of any digital product after the Bite-Time Calendar (the calendar keeps assets/bite-time.js).
   Start a new page from pipeline/templates/product-sales.tpl; this script needs only <body data-product="<id>">
   and the marked pieces below. See api/_digital.js for the product's settings file.
   - Asks /api/shop?product=<id> for the price right now and fills it in: .qy-l (launch price), .qy-f (full price),
     [data-sp-addon] (the add-on's price), [data-sp-total] (the order total). The page head script has already picked
     launch or full from the date (class qy-full), so nothing jumps unless the settings changed.
   - #sp-addon is the add-on tick box. [data-sp-addaddon] links tick it. If it isn't ticked when #sp-go is pressed,
     the add-on is offered once more (#sp-offer, #sp-offer-yes, #sp-offer-no) before the checkout opens.
   - #sp-go sends {addon, src} and goes to the Stripe checkout. src is where the visitor came from
     (assets/walkabout-source.js), which goes on the Stripe order. #sp-err shows a problem.
   - Meta pixel: ViewContent once the price is known (body data-pixel-view), InitiateCheckout on #sp-go.
   - The product's phone video (video_youtube_id in its settings) plays in #sp-video inside #video, when set. */
(function(){
  var $ = function(s){ return document.querySelector(s); };
  var product = document.body.getAttribute('data-product') || '';
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(product)) return;
  var api = '/api/shop?product=' + product;
  var info = null, sending = false;
  function money(c){ return '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)); }
  function px(){ try { if (window.fbq) fbq.apply(null, arguments); } catch (e) {} }
  function addonOn(){ var b = $('#sp-addon'); return !!(b && b.checked); }
  function totalCents(){ return info ? info.price.main + (addonOn() && info.price.addon ? info.price.addon : 0) : 0; }
  function ids(){ return info ? (addonOn() && info.ids.addon ? [info.ids.main, info.ids.addon] : [info.ids.main]) : []; }
  function err(msg){ var e = $('#sp-err'); if (!e) return; e.textContent = msg || ''; e.hidden = !msg; }

  function paint(){
    if (!info) return;
    var p = info.price;
    document.documentElement.classList.toggle('qy-full', !p.launch);
    document.querySelectorAll('.qy-l').forEach(function(el){ if (p.launch) el.textContent = money(p.main); });
    document.querySelectorAll('.qy-f').forEach(function(el){ el.textContent = money(p.full); });
    if (p.addon) document.querySelectorAll('[data-sp-addon]').forEach(function(el){ el.textContent = money(p.addon); });
    var t = $('[data-sp-total]'); if (t) t.textContent = money(totalCents());
  }

  fetch(api, { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(j){
    if (!j || !j.ok) return;
    info = j; paint();
    if (j.open === false) { var b = $('#sp-go'); if (b) b.disabled = true; err(j.message || 'Sales are paused for a moment.'); }
    if (document.body.hasAttribute('data-pixel-view'))
      px('track', 'ViewContent', { content_ids: [j.ids.main], content_type: 'product', content_name: j.name, content_category: j.shop, value: j.price.main / 100, currency: 'AUD' });
    video(j.video);
  }).catch(function(){});

  var box = $('#sp-addon'); if (box) box.addEventListener('change', paint);
  document.querySelectorAll('[data-sp-addaddon]').forEach(function(a){
    a.addEventListener('click', function(){ var b = $('#sp-addon'); if (b && !b.checked) { b.checked = true; paint(); } });
  });

  var go = $('#sp-go'), offer = $('#sp-offer'), offered = false;
  function checkout(){
    if (sending) return; sending = true; go.disabled = true; err('');
    if (offer) offer.hidden = true;
    var label = go.textContent; go.textContent = 'Opening the checkout…';
    if (info) px('track', 'InitiateCheckout', { content_ids: ids(), content_type: 'product', content_category: info.shop, num_items: ids().length, value: totalCents() / 100, currency: 'AUD' });
    var src = {}; try { src = window.bfSource ? window.bfSource() : {}; } catch (e) {}
    fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ addon: addonOn(), src: src }) })
      .then(function(r){ return r.json(); })
      .then(function(j){
        if (j && j.ok && j.url) { location.href = j.url; return; }
        throw new Error(j && j.error ? j.error : 'The checkout did not open. Please try again.');
      })
      .catch(function(e){ sending = false; go.disabled = false; go.textContent = label; err(e.message || 'The checkout did not open. Please try again.'); });
  }
  if (go) go.addEventListener('click', function(){
    if (sending) return;
    if (!addonOn() && !offered && offer && $('#sp-addon') && info && info.price.addon) {
      offered = true; offer.hidden = false; go.style.display = 'none';
      px('trackCustom', 'AddonOffer', { content_category: info.shop });
      var y = $('#sp-offer-yes'); if (y) y.focus();
      return;
    }
    checkout();
  });
  var yes = $('#sp-offer-yes'), no = $('#sp-offer-no');
  if (yes) yes.addEventListener('click', function(){ var b = $('#sp-addon'); if (b) b.checked = true; paint(); go.style.display = ''; checkout(); });
  if (no) no.addEventListener('click', function(){ go.style.display = ''; checkout(); });

  function video(id){
    if (!id || !/^[\w-]{6,20}$/.test(id)) return;
    var sec = $('#video'), f = $('#sp-video'); if (!sec || !f) return;
    var img = document.createElement('img');
    img.onload = function(){ if (img.naturalWidth < 200 && !img.classList.contains('hq')) { img.classList.add('hq'); img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; } };
    img.onerror = function(){ if (!img.classList.contains('hq')) { img.classList.add('hq'); img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; } };
    img.src = 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg'; img.alt = f.getAttribute('data-alt') || 'Watty on video'; img.loading = 'lazy';
    f.insertBefore(img, f.firstChild); sec.hidden = false;
    function play(){
      if (f.querySelector('iframe')) return;
      var ifr = document.createElement('iframe');
      ifr.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
      ifr.allow = 'autoplay; encrypted-media; picture-in-picture'; ifr.allowFullscreen = true; ifr.title = img.alt;
      f.appendChild(ifr);
    }
    f.addEventListener('click', play);
    f.addEventListener('keydown', function(e){ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } });
  }
})();
