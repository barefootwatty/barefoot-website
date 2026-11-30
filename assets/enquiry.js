/* Enquiry form — posts to /api/enquiry so the message always lands.
 *
 * The old version opened the visitor's own mail app with a mailto: link. On a
 * desktop with no mail client configured that does nothing at all, and the
 * enquiry is lost without either side knowing. This posts to the server.
 *
 * If the server is unreachable or not configured yet, it falls back to the old
 * mailto behaviour rather than dropping the enquiry — worst case the visitor
 * gets what they used to get, never nothing.
 */

/* Trip dates — the date lists and the enquiry-form tiles.
 *
 * What is in the page is the SAVED COPY, built from assets/availability.json by
 * pipeline/tools/build_availability.py. On load this asks /api/availability, which
 * reads the Barefoot calendar, and redraws the lists and tiles if the calendar says
 * something different. If that answer is missing, slow or looks wrong, the saved
 * copy stays exactly as it is. Anything whose end date has passed hides itself, so
 * a stale page never offers a trip that's already been.
 *
 * BarefootDates below draws the same HTML as build_availability.py, line for line.
 * Change one and you must change the other: pipeline/tools/test_dates.js fails if
 * they ever differ.
 */
var BarefootDates = (function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  // status -> [css class, date-list label, tile label, tile joins the waitlist?]
  var STATUS = {
    open: ['open', 'Available', 'Open', false],
    held: ['held', 'Held &middot; deposit pending', 'Held', true],
    booked: ['gone', 'Booked', 'Waitlist', true]
  };

  // Which trips each page shows, and its own wording. Same as PAGES in build_availability.py.
  var PAGES = {
    'index': { trips: null },
    'run-off-barra-fishing': { trips: ['runoff'], heading: 'run-off dates &middot; {place}' },
    'dundee-bynoe-barra-bluewater': { trips: ['bynoe'], heading: 'dates &middot; {place}' },
    'fly-fishing-darwin': { trips: null, heading: 'fly dates &middot; Kakadu run-off, then Bynoe', loc: true }
  };

  function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function attr(text) { return esc(text).replace(/"/g, '&quot;'); }
  function dm(iso) { var p = iso.split('-'); return [Number(p[2]), Number(p[1])]; }

  // 18 – 20 March, or 30 May – 1 June across a month end.
  function longRange(w, dash) {
    var a = dm(w.start), b = dm(w.end);
    if (a[1] === b[1]) return a[0] + ' ' + dash + ' ' + b[0] + ' ' + MONTHS[b[1] - 1];
    return a[0] + ' ' + MONTHS[a[1] - 1] + ' ' + dash + ' ' + b[0] + ' ' + MONTHS[b[1] - 1];
  }
  // 18–20 Mar, or 30 May–1 Jun: the compact form on the tiles.
  function shortRange(w) {
    var a = dm(w.start), b = dm(w.end);
    if (a[1] === b[1]) return a[0] + '&ndash;' + b[0] + ' ' + MONTHS[b[1] - 1].slice(0, 3);
    return a[0] + ' ' + MONTHS[a[1] - 1].slice(0, 3) + '&ndash;' + b[0] + ' ' + MONTHS[b[1] - 1].slice(0, 3);
  }
  // Days in a window, first and last day both counted.
  function days(w) {
    return Math.round((Date.parse(w.end + 'T00:00:00Z') - Date.parse(w.start + 'T00:00:00Z')) / 86400000) + 1;
  }
  function sum(wins, status) {
    var n = 0;
    wins.forEach(function (w) { if (!status || w.status === status) n += days(w); });
    return n;
  }

  // Counted in DAYS, not windows. A held window is neither booked nor open.
  function bar(av, wins, trips, dark) {
    var total = sum(wins), booked = sum(wins, 'booked'), stillOpen = sum(wins, 'open');
    var pct = total ? Math.floor(100 * booked / total + 0.5) : 0;
    var what = trips && trips.length === 1 ? ' ' + av.trips[trips[0]].name.toLowerCase() : '';
    return '<div class="avbar' + (dark ? ' dark' : '') + '" data-av-bar><div class="avbar-track">' +
      '<span style="width:' + pct + '%"></span></div><p><strong>' + av.year + what + ' is ' + pct + '% booked</strong>' +
      ' &middot; ' + stillOpen + ' of ' + total + ' days still open.' +
      ' The best tides often book out up to two years ahead.</p></div>';
  }

  function buildList(av, cfg, wins) {
    var trips = cfg.trips;
    var place = trips && trips.length === 1 ? esc(av.trips[trips[0]].place) : '';
    var out = ['<div class="dates">',
      '  <p class="soldout">' + esc(av.previous_year).replace(/—/g, '&mdash;') + '</p>',
      '  <p class="yr">' + av.year + ' ' + cfg.heading.replace('{place}', place) + '</p>',
      '  <ul>'];
    wins.forEach(function (w) {
      var st = STATUS[w.status];
      var loc = cfg.loc ? '<span class="loc">' + esc(av.trips[w.trip].loc) + '</span>' : '';
      out.push('    <li class="' + st[0] + '" data-end="' + w.end + '"><span class="d">' + longRange(w, '&ndash;') + '</span>' +
        loc + '<span class="st">' + st[1] + '</span></li>');
    });
    out.push('  </ul>', '  ' + bar(av, wins, trips, true), '</div>');
    return out;
  }

  function buildPicker(av, cfg, wins) {
    var trips = cfg.trips || Object.keys(av.trips);
    var out = ['<fieldset class="avpick" data-avpick>',
      '  <legend>Tap the dates you want</legend>',
      '  <p class="avkey"><span class="k open"></span>Open <span class="k few"></span>Last ones ' +
      '<span class="k held"></span>Held &mdash; deposit pending ' +
      '<span class="k gone"></span>Booked &mdash; tap to join the waitlist</p>',
      '  ' + bar(av, wins, cfg.trips, false)];
    trips.forEach(function (key) {
      var t = av.trips[key];
      out.push('  <p class="avgroup">' + esc(t.name) + ' &middot; ' + esc(t.place) + '</p>');
      out.push('  <div class="avtiles">');
      wins.forEach(function (w) {
        if (w.trip !== key) return;
        var st = STATUS[w.status];
        var label = (st[3] ? 'Waitlist: ' : '') + longRange(w, '–') + ' ' + w.start.slice(0, 4) +
          ' · ' + attr(t.name) + ', ' + attr(t.place);
        out.push('    <button type="button" class="avtile ' + st[0] + '" data-end="' + w.end + '" data-label="' + label + '"' +
          ' aria-pressed="false"><span class="d">' + shortRange(w) + '</span>' +
          '<span class="s">' + st[2] + '</span></button>');
      });
      out.push('  </div>');
    });
    var nxt = Number(av.year) + 1;
    out.push('  <p class="avgroup">Planning further out?</p>',
      '  <div class="avtiles">',
      '    <button type="button" class="avtile next" data-label="' + nxt + ' — keen to get in early"' +
      ' aria-pressed="false"><span class="d">' + nxt + '</span><span class="s">Get in early</span></button>',
      '  </div>',
      '</fieldset>');
    return out;
  }

  // Refuse anything that is not plainly a dates file: the saved copy stays on screen instead.
  function valid(av) {
    if (!av || typeof av !== 'object' || !av.trips || typeof av.trips !== 'object') return false;
    if (!/^\d{4}$/.test(String(av.year)) || typeof av.previous_year !== 'string') return false;
    if (!Array.isArray(av.windows) || !av.windows.length) return false;
    var day = /^\d{4}-\d{2}-\d{2}$/;
    return av.windows.every(function (w) {
      return w && STATUS.hasOwnProperty(w.status) && Object.prototype.hasOwnProperty.call(av.trips, w.trip) &&
        day.test(w.start) && day.test(w.end) && w.start <= w.end;
    }) && Object.keys(av.trips).every(function (k) {
      var t = av.trips[k];
      return t && typeof t.name === 'string' && typeof t.place === 'string' && typeof t.loc === 'string';
    });
  }

  // The lines of each block for one page, exactly as build_availability.py writes them.
  function blocks(av, page) {
    var cfg = PAGES[page];
    if (!cfg) return null;
    var wins = av.windows.filter(function (w) { return !cfg.trips || cfg.trips.indexOf(w.trip) !== -1; });
    return { list: cfg.heading ? buildList(av, cfg, wins) : null, picker: buildPicker(av, cfg, wins) };
  }

  return { PAGES: PAGES, blocks: blocks, valid: valid };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BarefootDates;

if (typeof document !== 'undefined') (function () {
  function hidePast() {
    var today = new Date().toISOString().slice(0, 10);
    Array.prototype.forEach.call(document.querySelectorAll('[data-end]'), function (el) {
      if (el.getAttribute('data-end') < today) el.hidden = true;
    });
  }
  hidePast();

  /* Tiles — tap a window and it goes into the "Your dates" box. */
  var when = document.getElementById('enq-when');
  var picker = document.querySelector('[data-avpick]');
  var picked = [];
  var lastSet = '';

  function tiles() { return picker ? picker.querySelectorAll('.avtile') : []; }

  function fillBox() {
    if (!when) return;
    // Keep anything the visitor typed themselves; only replace what the
    // tiles put there last time.
    var own = when.value.trim();
    if (lastSet && own.indexOf(lastSet) === 0) own = own.slice(lastSet.length).replace(/^[;\s]+/, '');
    lastSet = picked.join('; ');
    when.value = [lastSet, own].filter(Boolean).join('; ');
  }

  if (picker && when) {
    picker.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('.avtile') : null;
      if (!t || !picker.contains(t)) return;
      var label = t.getAttribute('data-label');
      var i = picked.indexOf(label);
      if (i === -1) picked.push(label); else picked.splice(i, 1);
      t.setAttribute('aria-pressed', i === -1 ? 'true' : 'false');
      fillBox();
    });

    var form = document.getElementById('enqform');
    if (form) form.addEventListener('reset', function () {
      picked = []; lastSet = '';
      Array.prototype.forEach.call(tiles(), function (t) { t.setAttribute('aria-pressed', 'false'); });
    });
  }

  /* Live dates from the Barefoot calendar. */
  function blockAfter(kind) {
    // The element straight after the <!-- AVAIL:LIST --> or <!-- AVAIL:PICKER --> marker.
    if (!document.createTreeWalker || !window.NodeFilter) return null;
    var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT, null, false), n;
    while ((n = walk.nextNode())) {
      if (n.data.indexOf(' AVAIL:' + kind + ' ') === 0) return n.nextElementSibling;
    }
    return null;
  }

  function redraw(el, lines) {
    if (!el || !lines) return false;
    var probe = document.createElement('div');
    probe.innerHTML = lines.join('\n');
    var fresh = probe.firstElementChild;
    if (!fresh || fresh.tagName !== el.tagName || fresh.innerHTML === el.innerHTML) return false;
    el.innerHTML = fresh.innerHTML;
    return true;
  }

  var page = location.pathname.replace(/\/+$/, '').split('/').pop().replace(/\.html$/, '') || 'index';
  if (!BarefootDates.PAGES[page] || !window.fetch) return;

  fetch('/api/availability', { headers: { Accept: 'application/json' } }).then(function (r) {
    return r.ok ? r.json() : null;
  }).then(function (av) {
    if (!BarefootDates.valid(av)) return;
    var b = BarefootDates.blocks(av, page);
    redraw(blockAfter('LIST'), b.list);
    if (redraw(picker || blockAfter('PICKER'), b.picker) && picker && picked.length) {
      // Keep any tile the visitor tapped before the calendar answered. If that date has
      // just gone from open to held or booked, their pick becomes a waitlist pick.
      var bare = function (label) { return label.replace(/^Waitlist: /, ''); };
      var wanted = picked.map(bare);
      var now = [];
      Array.prototype.forEach.call(tiles(), function (t) {
        var label = t.getAttribute('data-label');
        if (wanted.indexOf(bare(label)) === -1) return;
        t.setAttribute('aria-pressed', 'true');
        now[wanted.indexOf(bare(label))] = label;
      });
      now = now.filter(Boolean);
      if (now.join('; ') !== picked.join('; ')) {
        // Rewrite what the tiles put in the box, keeping anything the visitor typed.
        var own = when.value.trim();
        if (lastSet && own.indexOf(lastSet) === 0) own = own.slice(lastSet.length).replace(/^[;\s]+/, '');
        picked = now;
        lastSet = picked.join('; ');
        when.value = [lastSet, own].filter(Boolean).join('; ');
      }
    }
    hidePast();
  }).catch(function () { /* the saved copy stays */ });
})();

if (typeof document !== 'undefined') (function () {
  var f = document.getElementById('enqform');
  if (!f) return;

  var status = document.getElementById('enq-status');
  var button = f.querySelector('button[type=submit]');
  var TO = 'glenn@barefootfishingsafaris.com.au';

  function val(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  }

  function say(msg, kind) {
    if (!status) return;
    status.textContent = msg;
    status.className = 'enq-status ' + (kind || '');
    status.hidden = false;
  }

  function asText(d) {
    var t = "G'day Watty — keen on a Top End trip.";
    if (d.name) t += '\nName: ' + d.name;
    if (d.email) t += '\nEmail: ' + d.email;
    if (d.phone) t += '\nPhone: ' + d.phone;
    t += '\nGroup: ' + d.size;
    if (d.when) t += '\nWhen: ' + d.when;
    t += '\nDays fishing: ' + d.days;
    if (d.message) t += '\n' + d.message;
    return t;
  }

  function mailtoFallback(d) {
    say('Opening your email app instead — if nothing happens, email ' + TO + ' directly.', 'warn');
    location.href = 'mailto:' + TO + '?subject=' +
      encodeURIComponent('Safari enquiry') + '&body=' + encodeURIComponent(asText(d));
  }

  f.addEventListener('submit', function (e) {
    e.preventDefault();

    var d = {
      name: val('enq-name'),
      email: val('enq-email'),
      phone: val('enq-phone'),
      size: val('enq-size'),
      when: val('enq-when'),
      days: val('enq-days'),
      message: val('enq-msg'),
      website: val('enq-website'), // honeypot — real people never see this
      source: (f.getAttribute('data-source') || document.title || 'website')
    };

    if (!d.name) { say('Please add your name.', 'warn'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) {
      say("Please check your email address — that's how Watty gets back to you.", 'warn');
      return;
    }
    if (d.phone.replace(/\D/g, '').length < 8) {
      say('Please add your mobile number so Watty can call or text you.', 'warn');
      return;
    }

    if (button) { button.disabled = true; button.textContent = 'Sending…'; }
    say('Sending…', '');

    fetch('/api/enquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(d)
    }).then(function (r) {
      // A non-JSON response means the API isn't there at all (e.g. previewing
      // the static files, or a deploy without the function). Fall back rather
      // than showing an error the visitor can do nothing about.
      return r.json().catch(function () { return { ok: r.ok, fallback: !r.ok }; });
    }).then(function (res) {
      if (res && res.ok) {
        f.reset();
        say(res.autoreply
          ? "Got it — that's landed with Watty. Check your inbox: the full list of open dates is on its way now. He'll come back to you properly within a day or two — he's out on the water most days."
          : "Got it — that's landed with Watty. He'll come back to you, usually within a day or two. He's out on the water most days.", 'ok');
      } else if (res && res.fallback) {
        mailtoFallback(d);
      } else {
        say((res && res.error) || 'Something went wrong — please try again.', 'warn');
      }
    }).catch(function () {
      mailtoFallback(d);
    }).then(function () {
      if (button) { button.disabled = false; button.textContent = 'Send enquiry'; }
    });
  });
})();
