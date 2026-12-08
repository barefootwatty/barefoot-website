#!/usr/bin/env python3
"""Walkabout shop pieces for Meta and search engines, written from assets/walkabout-shop.json.

    python3 pipeline/tools/walkabout_meta.py .          # write the Product block on walkabout.html
    python3 pipeline/tools/walkabout_meta.py . --check  # only check; exits 1 and lists problems if anything is off

What it writes: the Product block (JSON-LD, between <!-- PRODUCT:LD --> and <!-- /PRODUCT:LD --> in the
head of walkabout.html). Names come from the rods and kit in walkabout-shop.json, prices are the full prices
(the page's lasting state), and the description, photo and brand come from its "catalog" block, the same
block /api/meta-catalog reads. walkabout-shop.js brings price and stock up to the checkout's live answer
once the page loads. Never hand-edit the block: change the settings and run this.

What --check also checks (pre-launch audit runs it):
  - every sentence of every catalogue description is on the Walkabout page, word for word (with the reel
    cover sentence filled in from reel_covers, so "2 Barefoot baitcaster reel covers." must be on it too);
  - the Pair card has a reel cover line for each choice that comes with any (data-pair lines);
  - every catalogue photo exists;
  - every line in the words block of shipping-returns.html is on the Walkabout page (its text or its
    script), word for word, so that page never says anything /walkabout does not;
  - the postage prices written on both pages are the ones in walkabout-shop.json.
"""
import html
import json
import os
import re
import sys
from urllib.parse import quote

SITE = "https://barefootfishingsafaris.com.au"
ORDER = ["rod-spin", "rod-baitcast", "pair", "pair-spin", "pair-baitcast", "kit"]
LD = re.compile(r"(<!-- PRODUCT:LD -->\n)(.*?)(<!-- /PRODUCT:LD -->)", re.S)
WORDS = re.compile(r"<!-- WALKABOUT:WORDS -->(.*?)<!-- /WALKABOUT:WORDS -->", re.S)


def read(root, name):
    with open(os.path.join(root, name), encoding="utf-8") as f:
        return f.read()


def text_of(fragment):
    s = re.sub(r"<!--.*?-->", " ", fragment, flags=re.S)
    s = re.sub(r"<(script|style)\b.*?</\1>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"[ \t]+", " ", html.unescape(s))


def flat(s):
    return re.sub(r"\s+", " ", s).strip()


def money(cents):
    return "$" + (f"{cents / 100:.2f}" if cents % 100 else str(cents // 100))


def postage_lines(shop):
    p = shop["postage"]
    return [f"Australia: {money(p['AU']['rod'])}, or {money(p['AU']['rod_express'])} Express.",
            f"New Zealand: {money(p['NZ']['rod'])}.",
            f"Papua New Guinea: {money(p['PG']['rod'])}.",
            f"Rest of the world: {money(p['ROW']['rod'])}. The buyer pays any import taxes."]


def reel_covers(shop, pid):
    """How many reel covers an option comes with: its baitcast rods times per_baitcast (same rule as the page,
    the checkout and api/meta-catalog.js)."""
    item = shop["kit"] if pid == "kit" else shop["rods"][pid]
    return item.get("rods", {}).get("baitcast", 0) * shop["reel_covers"]["per_baitcast"]


def reel_sentence(shop, n):
    w = shop["reel_covers"]["words"]
    return "" if n < 1 else f"{w}." if n == 1 else f"{n} {w}s."


def description(shop, pid):
    """The catalogue sentences for one option, with {reel_covers} filled in (or left out for none)."""
    out = []
    for sentence in shop["catalog"]["products"][pid]["description"]:
        if sentence == "{reel_covers}":
            sentence = reel_sentence(shop, reel_covers(shop, pid))
        if sentence:
            out.append(sentence)
    return out


def size_id(sku, size):
    """The feed id of one shirt or shorts size: shirt-collared-l, shorts-kids10 (same rule as api/meta-catalog.js)."""
    return sku + "-" + re.sub(r"\s+", "", size.lower())


def block(shop):
    cat = shop["catalog"]
    graph = []
    for pid in ORDER:
        item = shop["kit"] if pid == "kit" else shop["rods"][pid]
        p = cat["products"][pid]
        graph.append({
            "@type": "Product",
            "@id": f"{SITE}/walkabout#{pid}",
            "sku": pid,
            "name": item["name"],
            "description": " ".join(description(shop, pid)),
            "image": f"{SITE}/{p['image']}",
            "brand": {"@type": "Brand", "name": cat["brand"]},
            "offers": {
                "@type": "Offer",
                "url": f"{SITE}/walkabout?buy={pid}",
                "price": f"{item['full'] / 100:.2f}",
                "priceCurrency": "AUD",
                "availability": "https://schema.org/InStock",
                "itemCondition": "https://schema.org/NewCondition",
            },
        })
    for sku, g in shop["catalog"].get("clothing", {}).get("garments", {}).items():
        x = shop["extras"][sku]
        for size in x["sizes"]:
            graph.append({
                "@type": "Product",
                "@id": f"{SITE}/walkabout#{size_id(sku, size)}",
                "sku": size_id(sku, size),
                "name": f"{x['name']}, {size}",
                "description": " ".join(g["description"]),
                "image": f"{SITE}/{g['image']}",
                "brand": {"@type": "Brand", "name": cat["brand"]},
                "size": size,
                "inProductGroupWithID": sku,
                "offers": {
                    "@type": "Offer",
                    "url": f"{SITE}/walkabout?buy={sku}&size={quote(size)}",
                    "price": f"{x['price'] / 100:.2f}",
                    "priceCurrency": "AUD",
                    "availability": "https://schema.org/InStock",
                    "itemCondition": "https://schema.org/NewCondition",
                },
            })
    body = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=1)
    return '<script type="application/ld+json" id="walkabout-products">\n' + body + "\n</script>\n"


def out_of_step(root):
    problems = []
    shop = json.loads(read(root, "assets/walkabout-shop.json"))
    page = read(root, "walkabout.html")
    m = LD.search(page)
    if not m:
        problems.append("walkabout.html: no <!-- PRODUCT:LD --> block")
    elif m.group(2) != block(shop):
        problems.append("walkabout.html: Product block is out of step with walkabout-shop.json (run walkabout_meta.py)")

    page_text = flat(text_of(page))
    script_text = flat(read(root, "assets/walkabout-shop.js").replace("\\'", "'"))
    for pid in ORDER:
        p = shop["catalog"]["products"].get(pid)
        if not p:
            problems.append(f"catalog: no entry for {pid}")
            continue
        for sentence in description(shop, pid):
            if flat(sentence) not in page_text:
                problems.append(f"catalog {pid}: not on the Walkabout page: {sentence}")
        if not os.path.isfile(os.path.join(root, p["image"])):
            problems.append(f"catalog {pid}: photo missing: {p['image']}")

    for sku, g in shop["catalog"].get("clothing", {}).get("garments", {}).items():
        if sku not in shop["extras"]:
            problems.append(f"catalog clothing: {sku} is not one of the extras")
        for sentence in g["description"]:
            if flat(sentence) not in page_text:
                problems.append(f"catalog {sku}: not on the Walkabout page: {sentence}")
        if not os.path.isfile(os.path.join(root, g["image"])):
            problems.append(f"catalog {sku}: photo missing: {g['image']}")
    for pid, rod in shop["rods"].items():
        if rod.get("choice_of") and f'name="pair-pick" value="{pid}"' not in page:
            problems.append(f"walkabout.html: the Pair card has no choice for {pid}")
        if rod.get("choice_of") or pid == "pair":
            n = reel_covers(shop, pid)
            line = None
            for m2 in re.finditer(r'<li\b([^>]*\bdata-reel\b[^>]*)>(.*?)</li>', page, re.S):
                attr = re.search(r'data-pair="([^"]*)"', m2.group(1))
                if attr and pid in attr.group(1).split():
                    line = m2
            if n and (not line or flat(text_of(line.group(2))) != reel_sentence(shop, n)):
                problems.append(f"walkabout.html: the Pair card's reel cover line for {pid} should read: {reel_sentence(shop, n)}")
            if not n and line:
                problems.append(f"walkabout.html: the Pair card shows a reel cover line for {pid}, which comes with none")

    for line in postage_lines(shop):
        if line not in page_text:
            problems.append(f"walkabout.html: postage answer does not match walkabout-shop.json: {line}")

    try:
        ship = read(root, "shipping-returns.html")
    except FileNotFoundError:
        problems.append("shipping-returns.html is missing")
        return problems
    w = WORDS.search(ship)
    if not w:
        problems.append("shipping-returns.html: no <!-- WALKABOUT:WORDS --> block")
        return problems
    lines = [flat(l) for l in text_of(re.sub(r"<(h\d)\b.*?</\1>", "", w.group(1), flags=re.S)).split("\n") if flat(l)]
    for line in lines:
        if line not in page_text and line not in script_text:
            problems.append(f"shipping-returns.html: not on the Walkabout page: {line}")
    ship_text = flat(text_of(w.group(1)))
    for line in postage_lines(shop):
        if line not in ship_text:
            problems.append(f"shipping-returns.html: postage does not match walkabout-shop.json: {line}")
    return problems


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    root = os.path.abspath(args[0] if args else ".")
    if "--check" not in sys.argv:
        shop = json.loads(read(root, "assets/walkabout-shop.json"))
        page = read(root, "walkabout.html")
        if not LD.search(page):
            sys.exit("walkabout.html has no <!-- PRODUCT:LD --> block to write into")
        new = LD.sub(lambda m: m.group(1) + block(shop) + m.group(3), page, count=1)
        if new != page:
            with open(os.path.join(root, "walkabout.html"), "w", encoding="utf-8") as f:
                f.write(new)
            print("walkabout.html: Product block written")
        else:
            print("walkabout.html: Product block already up to date")
    problems = out_of_step(root)
    for p in problems:
        print("  - " + p)
    if problems:
        sys.exit(1)
    print("OK: Walkabout catalogue, Product block and shipping page match walkabout-shop.json and the Walkabout page")


if __name__ == "__main__":
    main()
