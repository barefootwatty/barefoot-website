<!DOCTYPE html>
<!-- TEMPLATE for a digital product's sales page (copy to <slug>.html in the repo root; kept as .tpl so the site checks skip it). Built on the Bite-Time
     Calendar page, which sold. Fill every {{...}}: words only from Watty or Robyn (Watty's voice) and Watty's own
     photos, Barefoot brand only. Bands can be dropped or repeated, but keep: the head price script, data-product on
     <body>, the #buy panel with its ids, the phone buy bar, and assets/shop.js + walkabout-source.js at the foot.
     node pipeline/tools/test_shop.js . checks a page made from this (no {{ left, dates match the settings). -->
<html lang="en-AU">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{{TITLE, 60 characters at most}} | Barefoot</title>
<meta name="description" content="{{DESCRIPTION, 155 characters at most}}">
<link rel="icon" type="image/png" href="assets/fish-icon.png">
<!-- Timed price, no flash: after main.launch_ends in assets/products/{{ID}}.json the page shows the full price.
     The checkout charges whatever the server says, so if this and the settings ever disagree the charge is still
     right. Keep this date the same as the settings (the test checks). With no launch price, delete this script and
     every .qy-l span. -->
<script>(function(){if(Date.now()>Date.parse('{{LAUNCH_ENDS, e.g. 2027-02-28T23:59:59+09:30}}'))document.documentElement.classList.add('qy-full');})();</script>
<link rel="stylesheet" href="styles.css?v=51">
<link rel="canonical" href="https://barefootfishingsafaris.com.au/{{SLUG}}">
<meta property="og:type" content="website">
<meta property="og:title" content="{{SHORT TITLE}}">
<meta property="og:site_name" content="Barefoot Fishing Safaris">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:description" content="{{ONE LINE}}">
<meta property="og:url" content="https://barefootfishingsafaris.com.au/{{SLUG}}">
<meta property="og:image" content="https://barefootfishingsafaris.com.au/assets/img/{{HERO IMAGE}}-1600.jpg">
<meta property="og:locale" content="en_AU">
<!-- Meta Pixel (same as the Walkabout pages). ViewContent and InitiateCheckout are sent by assets/shop.js. -->
<script>
/* Not loaded at all if this browser said no to the Meta pixel (privacy-policy.html, localStorage "bf-pixel-off"). */
(function(){ var off = false; try { off = localStorage.getItem('bf-pixel-off') === '1'; } catch (e) {} if (off) return;
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '2251866841589597');
fbq('track', 'PageView');
})();
</script>
<noscript><img height="1" width="1" style="display:none" alt=""
src="https://www.facebook.com/tr?id=2251866841589597&amp;ev=PageView&amp;noscript=1"
/></noscript>
<!-- End Meta Pixel -->
<script type="application/ld+json">
{
 "@context": "https://schema.org",
 "@type": "Product",
 "@id": "https://barefootfishingsafaris.com.au/{{SLUG}}#product",
 "sku": "{{MAIN CONTENT_ID}}",
 "name": "{{PRODUCT NAME}}",
 "description": "{{ONE OR TWO SENTENCES, words already on the page}}",
 "image": "https://barefootfishingsafaris.com.au/assets/img/{{HERO IMAGE}}-1600.jpg",
 "brand": {"@type": "Brand", "name": "Barefoot Fishing Safaris"},
 "offers": {"@type": "Offer", "url": "https://barefootfishingsafaris.com.au/{{SLUG}}", "priceCurrency": "AUD", "price": "{{LAUNCH PRICE e.g. 19.00}}", "priceValidUntil": "{{LAUNCH END DATE e.g. 2027-02-28}}", "availability": "https://schema.org/InStock"}
}
</script>
<script>(function(){if(!document.documentElement.classList.contains('qy-full'))return;
var s=document.currentScript.previousElementSibling;try{var d=JSON.parse(s.textContent);d.offers.price='{{FULL PRICE e.g. 27.00}}';delete d.offers.priceValidUntil;s.textContent=JSON.stringify(d);}catch(e){}})();</script>
</head>
<body class="has-qybar" data-pixel-view data-product="{{ID}}">

<header class="site">
  <nav class="nav">
    <a href="/"><img src="assets/logo-white.png" alt="Barefoot Fishing Safaris"></a>
    <a class="btn btn-hero headbuy" href="#buy">{{BUY BUTTON WORDS}}</a>
  </nav>
</header>

<main>
<!-- TOP SCREEN: what it is, the price, one button. -->
<section class="qyhero">
  <div class="wrap">
    <div>
      <p class="eyebrow">{{EYEBROW}}</p>
      <h1>{{HEADLINE}}</h1>
      <p class="lead">{{ONE OR TWO LINES FROM WATTY}}</p>
      <div class="qyprice">
        <b><span class="qy-l">{{$LAUNCH}}</span><span class="qy-f">{{$FULL}}</span></b>
        <small data-qy-launch>{{e.g. $19 until 28 February, then $27.}}</small>
      </div>
      <a class="btn btn-hero" href="#buy">{{BUY BUTTON WORDS}}</a>
      <p class="qyfine">{{WHAT THEY GET IN ONE LINE}}. Not happy within 30 days? Your money back.</p>
    </div>
    <picture>
      <source type="image/avif" srcset="assets/img/{{HERO IMAGE}}-640.avif 640w, assets/img/{{HERO IMAGE}}-1000.avif 1000w, assets/img/{{HERO IMAGE}}-1600.avif 1600w" sizes="(max-width:860px) 100vw, 560px">
      <img src="assets/img/{{HERO IMAGE}}-1000.jpg" srcset="assets/img/{{HERO IMAGE}}-640.jpg 640w, assets/img/{{HERO IMAGE}}-1000.jpg 1000w, assets/img/{{HERO IMAGE}}-1600.jpg 1600w" sizes="(max-width:860px) 100vw, 560px" width="1600" height="1200" alt="{{WHAT THE PICTURE SHOWS}}" fetchpriority="high">
    </picture>
  </div>
</section>

<!-- WHAT YOU GET, beside a picture of the product. -->
<section class="cream" id="what">
  <div class="wrap">
    <div class="splitband">
      <div class="copy">
        <p class="eyebrow">What you get</p>
        <h2>{{HEADING}}</h2>
        <ul class="qylist">
          <li>{{POINT}}</li>
          <li>{{POINT}}</li>
          <li>{{POINT}}</li>
        </ul>
      </div>
      <div class="media">
        <figure class="shot qyshot">
          <picture>
            <source type="image/avif" srcset="assets/img/{{IMAGE 2}}-640.avif 640w, assets/img/{{IMAGE 2}}-1000.avif 1000w, assets/img/{{IMAGE 2}}-1600.avif 1600w" sizes="(max-width:900px) 100vw, 520px">
            <img class="resp" src="assets/img/{{IMAGE 2}}-1000.jpg" srcset="assets/img/{{IMAGE 2}}-640.jpg 640w, assets/img/{{IMAGE 2}}-1000.jpg 1000w, assets/img/{{IMAGE 2}}-1600.jpg 1600w" sizes="(max-width:900px) 100vw, 520px" width="1600" height="1200" alt="{{WHAT THE PICTURE SHOWS}}" loading="lazy" decoding="async">
          </picture>
        </figure>
      </div>
    </div>
  </div>
</section>

<!-- WATTY'S WORDS, beside a photo of Watty. -->
<section class="navy">
  <div class="wrap">
    <div class="splitband">
      <div class="copy">
        <p class="eyebrow">From Watty</p>
        <h2>{{HEADING}}</h2>
        <p>{{WATTY'S WORDS}}</p>
        <p class="qysig">Watty &middot; guiding the Top End since 2011</p>
      </div>
      <div class="media">
        <figure class="shot">
          <picture>
            <source type="image/avif" srcset="assets/img/watty-guide-640.avif 640w, assets/img/watty-guide-1000.avif 1000w, assets/img/watty-guide-1600.avif 1600w" sizes="(max-width:900px) 100vw, 520px">
            <img class="resp" src="assets/img/watty-guide-1000.jpg" srcset="assets/img/watty-guide-640.jpg 640w, assets/img/watty-guide-1000.jpg 1000w, assets/img/watty-guide-1600.jpg 1600w" sizes="(max-width:900px) 100vw, 520px" width="1600" height="900" alt="Watty in his straw hat grinning behind a big golden barramundi" loading="lazy" decoding="async">
          </picture>
        </figure>
      </div>
    </div>
  </div>
</section>

<!-- WATTY'S PHONE VIDEO. Hidden until video_youtube_id is set in the product's settings; assets/shop.js shows it.
     Filmed square? keep "square ytsquare". Nothing loads from YouTube until the picture is pressed. -->
<section class="cream" id="video" hidden>
  <div class="wrap">
    <h2>{{VIDEO HEADING}}</h2>
    <div class="videoframe square ytsquare" id="sp-video" data-alt="{{VIDEO DESCRIPTION}}" role="button" tabindex="0" aria-label="Play the video">
      <span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
    </div>
  </div>
</section>

<!-- THE ADD-ON (delete this band, the tick box and the second ask if the product has none). -->
<section class="cream" id="addon">
  <div class="wrap" style="max-width:760px">
    <p class="eyebrow">{{ADD-ON NAME}} &middot; add it for <span data-sp-addon>{{$ADDON}}</span></p>
    <h2>{{ADD-ON HEADING}}</h2>
    <p>{{WHAT IT IS}}</p>
    <p><a class="qyadd" href="#buy" data-sp-addaddon>Add the {{ADD-ON NAME}} to my order &darr;</a></p>
  </div>
</section>

<!-- THREE QUICK QUESTIONS. Never promise a result. -->
<section id="questions">
  <div class="wrap" style="max-width:760px">
    <h2>Three quick questions</h2>
    <h3>{{QUESTION}}</h3>
    <p>{{ANSWER}}</p>
    <h3>{{QUESTION}}</h3>
    <p>{{ANSWER}}</p>
    <h3>What if it&rsquo;s not for me?</h3>
    <p>Email me within 30 days and you get your money back.</p>
  </div>
</section>

<!-- CHECKOUT PANEL. assets/shop.js fills the prices from /api/shop and opens Stripe. Keep the ids. -->
<section class="navy" id="buy">
  <div class="wrap">
    <div class="qybuy">
      <h3>{{PRODUCT NAME}}</h3>
      <div class="row"><span>{{WHAT THE MAIN ITEM IS}}</span><b><span class="qy-l">{{$LAUNCH}}</span><span class="qy-f">{{$FULL}}</span></b></div>
      <label class="add">
        <input type="checkbox" id="sp-addon">
        <span><b>Add the {{ADD-ON NAME}}. <span data-sp-addon>{{$ADDON}}</span></b>
          <small>{{ONE LINE}}</small></span>
      </label>
      <div class="total"><span>Total</span><span data-sp-total><span class="qy-l">{{$LAUNCH}}</span><span class="qy-f">{{$FULL}}</span></span></div>
      <button type="button" class="btn btn-hero" id="sp-go">{{BUY BUTTON WORDS}}</button>
      <div class="offer" id="sp-offer" hidden>
        <b>{{SECOND ASK HEADING}}</b>
        <p>Add the {{ADD-ON NAME}} for <span data-sp-addon>{{$ADDON}}</span>: {{ONE LINE}}</p>
        <button type="button" class="btn btn-hero" id="sp-offer-yes">Yes, add the {{ADD-ON NAME}}</button>
        <button type="button" class="nothanks" id="sp-offer-no">No thanks, just the {{MAIN ITEM}}</button>
      </div>
      <p class="err" id="sp-err" hidden></p>
      <p class="fine">Secure checkout with Stripe. Prices in AUD, GST included. It downloads straight after you pay, and the link comes to your email too.</p>
    </div>
  </div>
</section>
</main>

<footer class="site">
  <div class="wrap">
    <div class="foot-grid">
      <div>
        <img src="assets/logo-white.png" alt="Barefoot Fishing Safaris">
        <p>Guided barramundi &amp; sportfishing in Australia's Top End since 2011. Part of the Barefoot Outdoors family.</p>
      </div>
    </div>
    <div class="foot-note">
      <span>&copy; <span class="copyyear">2026</span><script>document.currentScript.previousSibling.textContent=new Date().getFullYear()</script> Barefoot Fishing Safaris · Coolalinga, Northern Territory · <a href="privacy-policy.html" style="color:inherit">Privacy</a> &middot; <a href="shipping-returns.html" style="color:inherit">Shipping &amp; returns</a></span>
      <span>Fish with Watty · 0417 272 871</span>
    </div>
  </div>
</footer>

<!-- Phone-only buy bar. -->
<div class="qybar" aria-hidden="false">
  <b><span class="qy-l">{{$LAUNCH}}</span><span class="qy-f">{{$FULL}}</span></b>
  <a class="btn btn-hero" href="#buy">{{BUY BUTTON WORDS}}</a>
</div>

<script src="assets/walkabout-source.js?v=3" defer></script>
<script src="assets/shop.js?v=1" defer></script>
</body>
</html>
