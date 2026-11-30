#!/usr/bin/env python3
"""
Rewrite the price tables on the website from assets/pricing.json.

    python3 pipeline/tools/build_pricing.py .            (run inside the website folder)
    python3 pipeline/tools/build_pricing.py . --check    (changes nothing: says whether the pages match)

assets/pricing.json is the one place trip prices live. The enquiry auto-reply
(api/enquiry.js) reads it live; this script builds the same figures into the
pages, so the email and the website cannot quote different money.

On each page listed under "pages" in the file it rewrites:
  * everything between the <!-- PRICE:TABLE --> markers (both packages in the
    order the file lists them, what each includes, who it suits if the file
    says, the tables and the footnote under them)
  * the "Price guide — <season>" line above the tables
  * the "Boat-only from $X pp · fully catered from $Y pp." line
  * the "From $X AUD" spec tile near the top of the page
  * the lowPrice / highPrice range search engines read
The last three are the cheapest and dearest figures in the table, worked out
here so nobody has to remember to change them.

Running it twice changes nothing the second time.

It refuses to build from a file that looks wrong (a missing figure, a full
package cheaper than boat only, a price that drops as the trip gets longer or
the group gets smaller). Those are typo catchers: a wrong public price is the
one mistake this file can make.

NOTHING PRIVATE goes in pricing.json: it is a public file. Prices, package
names and what is included, nothing else.
"""
import html
import json
import os
import re
import sys
from datetime import date

BLOCK = re.compile(r"^([ \t]*)<!-- PRICE:TABLE —[^\n]*-->\n.*?^[ \t]*<!-- /PRICE:TABLE -->", re.S | re.M)
NOTE = "generated from assets/pricing.json by pipeline/tools/build_pricing.py. Don't edit here."
FOOT_STYLE = "color:var(--slate);font-size:.85rem;margin-top:1.4rem"

TOP_KEYS = {"_readme", "updated", "season", "tables"}
TABLE_KEYS = {"pages", "columns", "footnote", "packages"}
PACKAGE_KEYS = {"key", "name", "note", "includes", "rows"}
PACKAGE_OPTIONAL = {"suits"}   # one line under the inclusions: who the package is mainly for
ROW_KEYS = {"days", "nights", "prices", "most_booked"}


def esc(text):
    return html.escape(text, quote=False)


def money(n):
    return f"${n:,}"


def figures(table, key=None):
    return [p for pkg in table["packages"] if key in (None, pkg["key"])
            for row in pkg["rows"] for p in row["prices"]]


def build_block(table):
    """Both packages side by side, then the footnote: the lines between the markers."""
    span = len(table["columns"]) + 1
    head = "".join(f'<th>{esc(c)}<span class="pp">per person</span></th>' for c in table["columns"])
    out = ['<div class="pricecols">']
    for i, pkg in enumerate(table["packages"]):
        if i:
            out.append("")
        out += ['  <div class="pricepkg">',
                f'    <h3>{esc(pkg["name"])}</h3>',
                f'    <p class="pricenote">{esc(pkg["note"])}</p>',
                '    <ul class="checklist">']
        out += [f"      <li>{esc(item)}</li>" for item in pkg["includes"]]
        out.append('    </ul>')
        if pkg.get("suits"):
            out.append(f'    <p class="pricenote">{esc(pkg["suits"])}</p>')
        out += ['    <div class="pricetable grouped">',
                '      <table>',
                f'        <thead><tr><th>Nights</th>{head}</tr></thead>',
                '        <tbody>']
        days = None
        for row in pkg["rows"]:
            if row["days"] != days:
                days = row["days"]
                pop = any(r.get("most_booked") for r in pkg["rows"] if r["days"] == days)
                badge = ' <span class="pop">Most booked</span>' if pop else ""
                out.append(f'          <tr class="grouphdr"><td colspan="{span}">{days} days fishing{badge}</td></tr>')
            cells = "".join(f"<td>{money(p)}</td>" for p in row["prices"])
            cls = ' class="hl"' if row.get("most_booked") else ""
            out.append(f'          <tr{cls}><td>{row["nights"]} nights</td>{cells}</tr>')
        out += ['        </tbody>', '      </table>', '    </div>', '  </div>']
    out += ['</div>', f'<p class="small" style="{FOOT_STYLE}">{esc(table["footnote"])}</p>']
    return out


def rebuild(text, pr, table):
    """The page text with every price on it taken from the file. Raises
    ValueError if a place a price belongs is missing from the page."""
    def swap(m):
        indent = m.group(1)
        lines = [f"<!-- PRICE:TABLE — {NOTE} -->"] + build_block(table) + ["<!-- /PRICE:TABLE -->"]
        return "\n".join(indent + line if line else "" for line in lines)

    text, n = BLOCK.subn(swap, text)
    if n != 1:
        raise ValueError(f"expected one PRICE:TABLE block, found {n}")

    low, high = min(figures(table)), max(figures(table))
    singles = [
        ("the 'Price guide' line above the tables",
         r'(<p class="eyebrow">Price guide — )[^<]+(</p>)',
         lambda m: m.group(1) + esc(pr["season"]) + m.group(2)),
        ("the 'Boat-only from … fully catered from …' line",
         r'(<span class="pricefrom">Boat-only from )\$[\d,]+( pp · fully catered from )\$[\d,]+( pp\.</span>)',
         lambda m: m.group(1) + money(min(figures(table, "boat"))) + m.group(2)
         + money(min(figures(table, "full"))) + m.group(3)),
        ("the 'Cost per person' spec tile",
         r'(<div class="lbl">Cost per person</div><div class="val">From )\$[\d,]+( AUD</div>)',
         lambda m: m.group(1) + money(low) + m.group(2)),
        ("the lowPrice/highPrice range for search engines",
         r'"lowPrice":"\d+","highPrice":"\d+"',
         lambda m: f'"lowPrice":"{low}","highPrice":"{high}"'),
    ]
    for what, pattern, repl in singles:
        text, n = re.subn(pattern, repl, text)
        if n != 1:
            raise ValueError(f"expected {what} once, found it {n} times")
    return text


def check(pr):
    """Refuse to build from a file that would publish something wrong."""
    errors = []
    extra = set(pr) - TOP_KEYS
    if extra:
        errors.append(f"unexpected field(s) {sorted(extra)} — this file is public, prices only")
    if not isinstance(pr.get("season"), str) or not pr.get("season", "").strip():
        errors.append('"season" is missing (the "2027/28 bookings" label)')
    try:
        date.fromisoformat(pr.get("updated", ""))
    except (TypeError, ValueError):
        errors.append('"updated" must be a date, YYYY-MM-DD')

    for name, t in pr.get("tables", {}).items():
        extra = set(t) - TABLE_KEYS
        if extra:
            errors.append(f"{name}: unexpected field(s) {sorted(extra)} — this file is public, prices only")
        if TABLE_KEYS - set(t):
            errors.append(f"{name}: missing {sorted(TABLE_KEYS - set(t))}")
            continue
        cols = t["columns"]
        by_key = {p.get("key"): p for p in t["packages"]}
        if set(by_key) != {"full", "boat"} or len(t["packages"]) != 2:
            errors.append(f'{name}: needs exactly two packages, with "key" full and boat')
            continue
        for pkg in t["packages"]:
            where = f'{name} {pkg.get("name", pkg["key"])}'
            extra = set(pkg) - PACKAGE_KEYS - PACKAGE_OPTIONAL
            if extra:
                errors.append(f"{where}: unexpected field(s) {sorted(extra)} — this file is public, prices only")
            if "suits" in pkg and (not isinstance(pkg["suits"], str) or not pkg["suits"].strip()):
                errors.append(f'{where}: "suits" must be a sentence, or left out')
            if PACKAGE_KEYS - set(pkg):
                errors.append(f"{where}: missing {sorted(PACKAGE_KEYS - set(pkg))}")
                continue
            before = None
            for row in pkg["rows"]:
                at = f'{where}, {row.get("days")} days / {row.get("nights")} nights'
                extra = set(row) - ROW_KEYS
                if extra:
                    errors.append(f"{at}: unexpected field(s) {sorted(extra)} — this file is public, prices only")
                prices = row.get("prices")
                if not all(isinstance(row.get(k), int) for k in ("days", "nights")) \
                        or not isinstance(prices, list) or len(prices) != len(cols) \
                        or not all(isinstance(p, int) and not isinstance(p, bool) and p > 0 for p in prices):
                    errors.append(f"{at}: needs days, nights and {len(cols)} whole-dollar prices ({', '.join(cols)})")
                    before = None
                    continue
                for a, b, ca, cb in zip(prices, prices[1:], cols, cols[1:]):
                    if b < a:
                        errors.append(f"{at}: {cb} ({money(b)}) is cheaper per person than {ca} ({money(a)}) — typo?")
                if before and any(p <= q for p, q in zip(prices, before["prices"])):
                    errors.append(f"{at}: not dearer than the {before['days']} days / {before['nights']} nights "
                                  "row above it — typo?")
                before = row
        full, boat = by_key["full"], by_key["boat"]
        if set(full) >= PACKAGE_KEYS and set(boat) >= PACKAGE_KEYS:
            shape = lambda pkg: [(r.get("days"), r.get("nights")) for r in pkg["rows"]]
            if shape(full) != shape(boat):
                errors.append(f"{name}: the two packages must list the same days and nights, in the same order")
            else:
                for f, b in zip(full["rows"], boat["rows"]):
                    if isinstance(f.get("prices"), list) and isinstance(b.get("prices"), list) \
                            and any(x <= y for x, y in zip(f["prices"], b["prices"])):
                        errors.append(f"{name}, {f['days']} days / {f['nights']} nights: "
                                      "full package is not dearer than boat only — typo?")
    if not pr.get("tables"):
        errors.append('"tables" is missing')
    return errors


def load(site):
    with open(os.path.join(site, "assets", "pricing.json"), encoding="utf-8") as f:
        return json.load(f)


def plan(site, pr):
    """[(page, text now, text it should be)] for every page that shows prices."""
    todo = []
    for name, table in pr["tables"].items():
        for page in table["pages"]:
            with open(os.path.join(site, page), encoding="utf-8") as f:
                before = f.read()
            try:
                todo.append((page, before, rebuild(before, pr, table)))
            except ValueError as e:
                sys.exit(f"{page}: {e} — nothing was changed")
    return todo


def out_of_step(site):
    """Problems, as plain sentences, if the pages and pricing.json disagree.
    Empty list = all good. Used by prelaunch_audit.py and site_check.py."""
    try:
        pr = load(site)
        errors = check(pr)
        if errors:
            return ["assets/pricing.json needs fixing: " + e for e in errors]
        return [f"{page}: the prices on the page are not the ones in assets/pricing.json "
                "(run python3 pipeline/tools/build_pricing.py .)"
                for page, before, after in plan(site, pr) if before != after]
    except SystemExit as e:
        return [str(e)]
    except (OSError, ValueError, KeyError, TypeError) as e:
        return [f"could not check prices: {type(e).__name__}: {e}"]


def main():
    args = sys.argv[1:]
    only_check = "--check" in args
    args = [a for a in args if a != "--check"]
    if len(args) != 1:
        sys.exit("usage: build_pricing.py <site folder> [--check]")
    site = args[0]

    if only_check:
        problems = out_of_step(site)
        if problems:
            sys.exit("PRICES OUT OF STEP:\n" + "\n".join(" - " + p for p in problems))
        print("prices: every page matches assets/pricing.json")
        return

    pr = load(site)
    errors = check(pr)
    if errors:
        sys.exit("pricing.json needs fixing, nothing was changed:\n" + "\n".join(" - " + e for e in errors))
    changed = 0
    for page, before, after in plan(site, pr):
        if after != before:
            with open(os.path.join(site, page), "w", encoding="utf-8") as f:
                f.write(after)
            changed += 1
        print(f"{page}: prices {'updated' if after != before else 'already up to date'}")
    print(f"done: {changed} page(s) rewritten ({pr['season']})")


if __name__ == "__main__":
    main()
