#!/usr/bin/env python3
"""Builds the Bite-Time Calendar's sales page for each spot from the Darwin page.

    python3 pipeline/tools/build_bite_time_spots.py .          write the three pages
    python3 pipeline/tools/build_bite_time_spots.py . --check  only say whether they are up to date (exit 1 if not)

bite-time-calendar.html (Darwin) is the master: change it, then run this. Each spot page is that page with the words
and pictures below swapped in. If the Darwin page's wording changes so that a swap no longer fits, this stops and says
which one, so a spot page can never go out half Darwin. The pack price (every data-bt-pack) is written from
assets/bite-time.json onto all four pages; the calendar price stays as the Darwin page has it. The pictures
(assets/img/bite-time-<spot>-*) are made from each spot's own PDF. What the checkout does with a spot is
"spots" in assets/bite-time.json.
"""
import html
import json
import re
import sys
from pathlib import Path

NOT_HIGHER = "The government says its figures are a guide only."
SPOTS = {
    "daly": {
        "slug": "bite-time-calendar-daly", "option": "The Daly River", "title": "2027 Daly River Barra Bite-Time Calendar",
        "eyebrow": "The Daly River", "h1": "Every Daly River tide of 2027, with the bite periods drawn on it.",
        "lead": "This is that job done for you, with the times moved to the mouth of the Daly.",
        "desc": "Every 2027 tide at the mouth of the Daly drawn day by day, with the bite periods shaded on it. A PDF to print and a live link for your phone.",
        "first": "Every day of 2027 drawn as the tide runs at the mouth of the Daly, with every major and minor bite period shaded on it.",
        "own": "the Daly", "line": "the tide at the mouth of the Daly", "caption": "Saturday 10 April at the mouth of the Daly, a building day.",
        "others": ["Darwin", "Shady Camp", "the South Alligator"],
        "q": "Where on the Daly are the times for?",
        "a": "The mouth. The NT Government publishes the time difference between Darwin and the entrance to the Daly, and the tides have been moved by it. "
             "Further up the river the tide turns later, and there’s no official figure for how much. Start with the time at the mouth, then write down the difference where you fish. "
             "On the odd deep-neaps day the tide there is all but flat, so part of the line is left blank. " + NOT_HIGHER,
    },
    "shady": {
        "slug": "bite-time-calendar-shady-camp", "option": "Shady Camp", "title": "2027 Shady Camp Barra Bite-Time Calendar",
        "eyebrow": "Shady Camp", "h1": "Shady Camp in 2027, with the bite periods drawn on every day.",
        "lead": "This is that job done for you, with the times moved to the Shady Camp barrage.",
        "desc": "Every day of 2027 at Shady Camp with the bite periods shaded on it and the tide moved to the barrage. A PDF to print and a live link for your phone.",
        "first": "Every day of 2027 with every major and minor bite period shaded on it, over the tide at the Shady Camp barrage.",
        "own": "Shady Camp", "line": "the tide at the Shady Camp barrage", "caption": "Saturday 10 April at the Shady Camp barrage, a building day.",
        "others": ["Darwin", "the Daly", "the South Alligator"],
        "q": "Is there a tide line on every day?",
        "a": "No. The NT Government publishes the time difference between Darwin and the Shady Camp barrage, and the tides have been moved by it. "
             "It says the neaps there are difficult to predict, so most neaps days have the bite periods and no tide line. " + NOT_HIGHER,
    },
    "salligator": {
        "slug": "bite-time-calendar-south-alligator", "option": "The South Alligator", "title": "2027 South Alligator Barra Bite-Time Calendar",
        "eyebrow": "The South Alligator", "h1": "Every South Alligator tide of 2027, with the bite periods drawn on it.",
        "lead": "This is that job done for you, with the times moved to the South Alligator.",
        "desc": "Every South Alligator tide of 2027 drawn day by day, with the bite periods shaded on it. A PDF to print and a live link for your phone.",
        "first": "Every day of 2027 drawn as the South Alligator tide runs, with every major and minor bite period shaded on it.",
        "own": "the South Alligator", "line": "the South Alligator tide", "caption": "Saturday 10 April on the South Alligator, a building day.",
        "others": ["Darwin", "the Daly", "Shady Camp"],
        "q": "Does it cover the highway bridge?",
        "a": "The times are the NT Government’s figure for the South Alligator River, about two and a half hours after Darwin. "
             "The Arnhem Highway bridge is further up and has its own figure, about four and a half hours after Darwin, so add about two hours there. " + NOT_HIGHER,
    },
}


def esc(t):
    return html.escape(t, quote=False).replace("’", "&rsquo;")


def cap(t):
    return t[0].upper() + t[1:]


def build(src, spot):
    s, w = src, SPOTS[spot]
    others = f"{w['others'][0]}, {w['others'][1]} and {w['others'][2]}"
    url, new_url = "https://barefootfishingsafaris.com.au/bite-time-calendar", f"https://barefootfishingsafaris.com.au/{w['slug']}"

    price = re.search(r"<span data-bt-pack>[^<]*</span>", src).group(0)

    def swap(old, new, count=1):
        nonlocal s
        if s.count(old) != count:
            sys.exit(f"{spot}: expected {count} of this on the Darwin page, found {s.count(old)}: {old[:90]!r}")
        s = s.replace(old, new)

    def between(start, end, new):
        nonlocal s
        if s.count(start) != 1 or end not in s[s.index(start):]:
            sys.exit(f"{spot}: can't find the part of the Darwin page that starts {start[:90]!r}")
        i = s.index(start)
        s = s[:i] + new + s[s.index(end, i):]

    # head
    swap("<!DOCTYPE html>\n", "<!DOCTYPE html>\n<!-- BUILT from bite-time-calendar.html by pipeline/tools/build_bite_time_spots.py. Change that page or the script, not this file. -->\n")
    between("<title>", '<link rel="icon"', f"<title>{w['title']} | Barefoot</title>\n<meta name=\"description\" content=\"{w['desc']}\">\n")
    swap('og:title" content="2027 Darwin Barra Bite-Time Calendar"', f'og:title" content="{w["title"]}"')
    swap('og:description" content="Every tide of 2027, with the bite periods drawn on it. Print', f'og:description" content="{w["h1"]} Print')
    swap(url + '"', new_url + '"', 3)
    swap(url + "#calendar", new_url + "#calendar")
    swap('"sku": "bite-time-calendar"', f'"sku": "{w["slug"]}"')
    swap('"name": "2027 Darwin Barra Bite-Time Calendar"', f'"name": "{w["title"]}"')
    between(' "description": "Every day of 2027', ' "image"', f' "description": "{w["first"]} A PDF to print and a live link that puts it in your phone\'s calendar.",\n')
    s = s.replace("assets/img/bite-time-calendar-", f"assets/img/bite-time-{spot}-")
    swap("data-pixel-view>", f'data-pixel-view data-bt-spot="{spot}">')
    # top screen
    swap("Darwin &amp; the Top End · 2027", f"{w['eyebrow']} · 2027")
    swap("<h1>Every tide of 2027, with the bite periods drawn on it.</h1>", f"<h1>{w['h1']}</h1>")
    swap("This is that job done for you, for every day of the year.", w["lead"])
    swap("          <option value=\"/bite-time-calendar\" selected>", "          <option value=\"/bite-time-calendar\">", 2)
    swap(f'<option value="/{w["slug"]}">{w["option"]}', f'<option value="/{w["slug"]}" selected>{w["option"]}', 2)
    swap('alt="The 2027 Darwin Barra Bite-Time Calendar: the photo cover and the January page', f'alt="The {w["title"]}: the photo cover and the April page')
    # what you get
    between("          <li>Every day of 2027 drawn as the Darwin tide runs", "          <li>The neaps, building", f"          <li>{w['first']}</li>\n")
    swap("<li>The time differences for the Top End rivers and harbours, with a worked example.</li>", f"<li>The sun and moon worked out for {w['own']} itself, not borrowed from Darwin.</li>")
    s = s.replace("assets/img/bite-time-year-", f"assets/img/bite-time-{spot}-year-").replace("1600.avif 1407w", "1600.avif 1408w").replace("1600.jpg 1407w", "1600.jpg 1408w")
    swap('width="1407" height="1028"', 'width="1408" height="1028"')
    # one day
    swap("The line is the Darwin tide, midnight to midnight.", f"The line is {w['line']}, midnight to midnight. It shows the shape and the times. There are no heights, because nobody publishes official ones for {w['own']}.")
    s = s.replace("assets/img/bite-time-day-", f"assets/img/bite-time-{spot}-day-")
    swap("Saturday 23 January 2027 from the calendar: the Darwin tide curve", "Saturday 10 April 2027 from the calendar: the tide curve")
    swap("Saturday 23 January, a building day.", w["caption"])
    # video
    swap("<h2>Watty shows you the calendar</h2>", f"<h2>Watty shows you the calendar</h2>\n    <p>This is the Darwin one. {cap(w['own'])}&rsquo;s is laid out the same way.</p>")
    # the other three
    between('        <p class="eyebrow">The Location Pack', '        <p><a class="qyadd"', f"""        <p class="eyebrow">The other three calendars &middot; add them for {price}</p>
        <h2>Fish other spots as well?</h2>
        <p>The same calendar drawn for {others}.</p>
        <ul class="qylist">
          <li>Three more calendars for 2027, each with its own PDF and its own live link for your phone.</li>
          <li>The tide times moved by the NT Government&rsquo;s figures, and the sun and moon worked out for each spot.</li>
          <li>The Darwin one has a page of time differences for the other Top End rivers and harbours.</li>
        </ul>
""")
    swap("Add the Location Pack to my order", "Add the other three to my order")
    s = s.replace("assets/img/bite-time-pack-", f"assets/img/bite-time-{spot}-pack-")
    swap('alt="The three Location Pack calendars: Shady Camp, the Daly River and the South Alligator, each with an aerial river cover"', f'alt="The covers of the other three calendars: {others}"')
    # questions
    between("    <h3>Is it only for Darwin?</h3>", "    <h3>Will it tell me", f"    <h3>{w['q']}</h3>\n    <p>{esc(w['a'])}</p>\n")
    swap("on every day&rsquo;s Darwin tide, so", "on every day of the year, so")
    # order panel
    swap("<h3>2027 Darwin Barra Bite-Time Calendar</h3>", f"<h3>{w['title']}</h3>")
    swap("<b>Add the Location Pack: Shady Camp, the Daly and the South Alligator. <span", f"<b>Add the other three: {others}. <span")
    swap("The same calendar redrawn for each spot, with the times moved by the NT Government&rsquo;s official figures.", "The same calendar drawn for each spot, each with its own PDF and live link.")
    swap("<b>Fishing the rivers too?</b>", "<b>Fish other spots as well?</b>")
    swap(f"Add the Location Pack for {price}: Shady Camp, the Daly and the South Alligator, with the times already moved.", f"Add the other three calendars for {price}: {others}.")
    swap("Yes, add the Location Pack", "Yes, add the other three")
    return s


def main():
    root = Path(next((a for a in sys.argv[1:] if not a.startswith("-")), "."))
    src = (root / "bite-time-calendar.html").read_text(encoding="utf-8")
    cfg = json.loads((root / "assets/bite-time.json").read_text(encoding="utf-8"))
    stale = []
    cents = cfg["pack"]["price"]
    pack = f"${cents // 100}" if cents % 100 == 0 else f"${cents / 100:.2f}"
    priced = re.sub(r"(<span data-bt-pack>)[^<]*(</span>)", lambda m: m[1] + pack + m[2], src)
    if priced != src:
        if "--check" in sys.argv:
            stale.append("bite-time-calendar.html")
        else:
            (root / "bite-time-calendar.html").write_text(priced, encoding="utf-8")
            print("bite-time-calendar.html: pack price now", pack)
        src = priced
    for spot, w in SPOTS.items():
        c = cfg["spots"][spot]
        if (c["name"], c["sales"], c["others"]) != (w["title"], "/" + w["slug"], f"{w['others'][0]}, {w['others'][1]} and {w['others'][2]}"):
            sys.exit(f"{spot}: assets/bite-time.json and this script name it differently")
        out, page = build(src, spot), root / f"{w['slug']}.html"
        if "--check" in sys.argv:
            if not page.exists() or page.read_text(encoding="utf-8") != out:
                stale.append(page.name)
        else:
            page.write_text(out, encoding="utf-8")
            print("built", page.name)
    if stale:
        sys.exit("out of date, run build_bite_time_spots.py: " + ", ".join(stale))


if __name__ == "__main__":
    main()
