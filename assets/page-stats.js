/* How far people get on the Bite-Time Calendar page: four counts, added up by day and ad tag in api/page-stats.js.
     visit   the page loaded
     half    scrolled past 50% of the page
     bottom  reached the last section (the order panel)
     buy     tapped a button that starts the checkout (the first tap, even if the Location Pack is offered next)
   Each is sent once per page load, in the background (sendBeacon), so the page and the Buy button never wait for it.
   What is sent: the name of the count and the ad tag, the same t= that goes on the order (assets/walkabout-source.js).
   Nothing about the person. Nothing at all is sent for a browser that said no on the privacy page
   (localStorage "bf-pixel-off" = "1"), or for a robot. */
(function(){
  var sent = {}, tag = '';
  try { var s = window.bfSource && window.bfSource(); tag = (s && s.last && s.last.t) || ''; } catch (e) {}
  function off(){ try { return localStorage.getItem('bf-pixel-off') === '1'; } catch (e) { return false; } }
  function send(what){
    if (sent[what]) return; sent[what] = 1;
    try {
      if (off() || navigator.webdriver || /bot|crawl|spider|facebookexternalhit/i.test(navigator.userAgent)) return;
      var body = JSON.stringify({ e: what, t: tag });
      if (!(navigator.sendBeacon && navigator.sendBeacon('/api/page-stats', body)))
        fetch('/api/page-stats', { method: 'POST', body: body, keepalive: true }).catch(function(){});
    } catch (e) {}
  }
  // Picking another spot in the "Where do you fish?" menu opens that spot's page: the same visit, not a new one.
  try { if (sessionStorage.getItem('bt-menu')) { sessionStorage.removeItem('bt-menu'); sent.visit = 1; } } catch (e) {}
  send('visit');

  var last = document.querySelector('main > section:last-of-type'), waiting = false;
  function look(){
    waiting = false;
    var seen = window.innerHeight;
    if (last && last.getBoundingClientRect().top < seen) { send('half'); send('bottom'); }
    else if (window.pageYOffset + seen > document.documentElement.scrollHeight / 2) send('half');
    if (sent.bottom) window.removeEventListener('scroll', onScroll);
  }
  function onScroll(){ if (!waiting) { waiting = true; requestAnimationFrame(look); } }
  window.addEventListener('scroll', onScroll, { passive: true });

  ['bt-go', 'bt-offer-yes', 'bt-offer-no'].forEach(function(id){
    var b = document.getElementById(id);
    if (b) b.addEventListener('click', function(){ send('buy'); });
  });
})();
