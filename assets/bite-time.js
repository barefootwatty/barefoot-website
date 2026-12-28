/* The 2027 Bite-Time Calendar page (/bite-time-calendar).
   - Asks /api/bite-time for the price right now and fills the prices on the page (the head script has already
     picked launch or full from the date, so nothing jumps unless the settings changed).
   - The Location Pack tick box updates the total.
   - If the box is not ticked when "Get the calendar" is pressed, the Location Pack is offered once more (#bt-offer)
     before the checkout opens. The "Add the Location Pack" link further up ticks the box and goes to the order.
   - "Get the calendar" sends {pack, src} to /api/bite-time and goes to the Stripe checkout it opens.
     src is where the visitor came from (assets/walkabout-source.js), which goes on the Stripe order.
   - "Where do you fish?" (select[data-bt-spots], built hidden) goes to the chosen spot's own page, keeping the link tags.
     body data-bt-spot is that page's spot: it goes with the order, so the buyer gets that calendar (none = Darwin).
   - Meta pixel: ViewContent once the price is known, InitiateCheckout when the button is pressed.
   - Watty's phone video: shown only when video_youtube_id is set in assets/bite-time.json. */
(function(){
  var $ = function(s){ return document.querySelector(s); };
  var price = null, sending = false, spot = document.body.getAttribute('data-bt-spot') || '';

  document.querySelectorAll('select[data-bt-spots]').forEach(function(sel){
    sel.closest('.qyspot').hidden = false;
    var here = sel.value;
    sel.addEventListener('change', function(){
      var to = sel.value; if (to === here) return;
      try { sessionStorage.setItem('bt-menu', '1'); } catch (e) {} // not a new visit (assets/page-stats.js)
      location.href = to + location.search + (sel.closest('#buy') ? '#buy' : '');
    });
    window.addEventListener('pageshow', function(){ sel.value = here; }); // back button: the menu matches the page again
  });
  function money(c){ return '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)); }
  function px(){ try { if (window.fbq) fbq.apply(null, arguments); } catch (e) {} }
  function packOn(){ var b = $('#bt-pack'); return !!(b && b.checked); }
  function totalCents(){ return price ? price.calendar + (packOn() ? price.pack : 0) : 0; }
  function ids(){ return packOn() ? ['bite-time-calendar', 'bite-time-location-pack'] : ['bite-time-calendar']; }

  function paint(){
    if (!price) return;
    document.documentElement.classList.toggle('qy-full', !price.launch);
    document.querySelectorAll('.qy-l').forEach(function(el){ if (price.launch) el.textContent = money(price.calendar); });
    document.querySelectorAll('.qy-f').forEach(function(el){ el.textContent = money(price.full); });
    document.querySelectorAll('[data-bt-pack]').forEach(function(el){ el.textContent = money(price.pack); });
    var t = $('[data-bt-total]'); if (t) t.textContent = money(totalCents());
  }

  function err(msg){ var e = $('#bt-err'); if (!e) return; e.textContent = msg || ''; e.hidden = !msg; }

  fetch('/api/bite-time', { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(j){
    if (!j || !j.ok) return;
    price = j.price; paint();
    if (j.open === false) { var b = $('#bt-go'); if (b) b.disabled = true; err(j.message || 'Sales are paused for a moment.'); }
    if (document.body.hasAttribute('data-pixel-view'))
      px('track', 'ViewContent', { content_ids: ['bite-time-calendar'], content_type: 'product', content_name: 'Bite-Time Calendar', value: price.calendar / 100, currency: 'AUD' });
  }).catch(function(){});

  var box = $('#bt-pack'); if (box) box.addEventListener('change', paint);

  document.querySelectorAll('[data-bt-addpack]').forEach(function(a){
    a.addEventListener('click', function(){ var b = $('#bt-pack'); if (b && !b.checked) { b.checked = true; paint(); } });
  });

  var go = $('#bt-go'), offer = $('#bt-offer'), offered = false;
  function checkout(){
    if (sending) return; sending = true; go.disabled = true; err('');
    if (offer) offer.hidden = true;
    var label = go.textContent; go.textContent = 'Opening the checkout…';
    if (price) px('track', 'InitiateCheckout', { content_ids: ids(), content_type: 'product', num_items: ids().length, value: totalCents() / 100, currency: 'AUD' });
    var src = {}; try { src = window.bfSource ? window.bfSource() : {}; } catch (e) {}
    fetch('/api/bite-time', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pack: packOn(), spot: spot || undefined, src: src }) })
      .then(function(r){ return r.json(); })
      .then(function(j){
        if (j && j.ok && j.url) { location.href = j.url; return; }
        throw new Error(j && j.error ? j.error : 'The checkout did not open. Please try again.');
      })
      .catch(function(e){ sending = false; go.disabled = false; go.textContent = label; err(e.message || 'The checkout did not open. Please try again.'); });
  }
  if (go) go.addEventListener('click', function(){
    if (sending) return;
    if (!packOn() && !offered && offer && price) {
      offered = true; offer.hidden = false; go.style.display = 'none';
      px('trackCustom', 'LocationPackOffer');
      var y = $('#bt-offer-yes'); if (y) y.focus();
      return;
    }
    checkout();
  });
  var yes = $('#bt-offer-yes'), no = $('#bt-offer-no');
  if (yes) yes.addEventListener('click', function(){ var b = $('#bt-pack'); if (b) b.checked = true; paint(); go.style.display = ''; checkout(); });
  if (no) no.addEventListener('click', function(){ go.style.display = ''; checkout(); });

  // Phone video, once Watty has filmed it.
  fetch('/assets/bite-time.json', { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(cfg){
    var id = cfg && cfg.video_youtube_id; if (!id || !/^[\w-]{6,20}$/.test(id)) return;
    var sec = $('#video'), f = $('#bt-video'); if (!sec || !f) return;
    var img = document.createElement('img');
    // The big 16:9 picture where YouTube has one; its small grey stand-in means it hasn't, so use the 4:3 one.
    img.onload = function(){ if (img.naturalWidth < 200 && !img.classList.contains('hq')) { img.classList.add('hq'); img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; } };
    img.onerror = function(){ if (!img.classList.contains('hq')) { img.classList.add('hq'); img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; } };
    img.src = 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg'; img.alt = 'Watty showing the Bite-Time Calendar'; img.loading = 'lazy';
    f.insertBefore(img, f.firstChild); sec.hidden = false;
    function play(){
      if (f.querySelector('iframe')) return;
      var ifr = document.createElement('iframe');
      ifr.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
      ifr.allow = 'autoplay; encrypted-media; picture-in-picture'; ifr.allowFullscreen = true; ifr.title = 'Watty on the Bite-Time Calendar';
      f.appendChild(ifr);
    }
    f.addEventListener('click', play);
    f.addEventListener('keydown', function(e){ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } });
  }).catch(function(){});
})();
