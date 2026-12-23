"""Download team logos. The hackathon data has none, so they come from vlr.gg event pages.

Images go to web/public/logos/ (git-ignored: they belong to the teams) and the team -> image
lookup goes to data/logos.json. Teams without a sure match keep the app's default badge.
Only event ids are sent. Pages are kept in data/vlr/, so a second run makes no requests."""
import html
import json
import re
import time
import unicodedata
import urllib.request
from collections import defaultdict
from difflib import SequenceMatcher

from feed import OUT, ROOT, table

SITE = "https://www.vlr.gg"
IMG = ROOT / "web" / "public" / "logos"
PAUSE = 0.7   # seconds between requests
# vlr.gg pages for the tournaments in the hackathon data
EVENTS = [2274, 2282, 2335, 2338, 2340, 2342, 2344, 2347, 2354, 2371, 2375, 2381, 2388, 2418, 2419, 2438, 2463, 2464, 2473, 2477, 2481, 2493,
          2501, 2507, 2517, 2539, 2548, 2582, 2593, 2595, 2596, 2606, 2617, 2788, 2789, 2804, 2805, 2806, 2807, 2840, 2850, 2869, 2870, 2871,
          2887, 2902, 2904, 2909, 2943, 2944, 2993, 3006, 3014, 3028, 3035, 3037, 3065, 3068, 3082, 3086]

# Same team under another name on vlr.gg, checked by hand. Still needs three players in common.
RENAMED = {"Team Liquid Visa": "Team Liquid Brazil", "FENNEL HOTELAVA": "FENNEL GC", "CNE GC": "CNE Changers", "Team Brave Soldiers (2)": "TBS Esports GC"}


def get(url):
    time.sleep(PAUSE)
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (asset fetch)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def plain(s):
    """Lower case, no accents, and without GRID's "(2)" suffixes."""
    s = unicodedata.normalize("NFKD", re.sub(r"\s*\(\d+\)$", "", s)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def short(s):
    """The name without words organisations add or drop between seasons."""
    words = re.sub(r"\(\d+\)$", "", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower())
    return re.sub(r"[^a-z0-9]", "", re.sub(r"\b(gc|esports?|e-sports|gaming|team|clan)\b", "", words))


def saved(path, url):
    if not path.exists():
        path.write_bytes(get(SITE + url))
    return path.read_text(encoding="utf-8")


def entries():
    """vlr team id -> its names, newest logo and every player listed for it."""
    cache = OUT / "vlr"
    cache.mkdir(parents=True, exist_ok=True)
    teams = defaultdict(lambda: {"names": set(), "logo": None, "players": set()})
    pages = []
    for e in EVENTS:
        page = saved(cache / f"{e}.html", f"/event/{e}")
        pages.append(page)
        # The event page only lists teams from its last stage. The earlier stages have the ones knocked out before it.
        own = re.search(rf"/event/{e}/([a-z0-9-]+)/", page)
        for stage in sorted(set(re.findall(rf"/event/{e}/{own[1]}/([a-z0-9-]+)", page))) if own else []:
            if re.search("swiss|group|closed|regular|main", stage):
                pages.append(saved(cache / f"{e}-{stage}.html", f"/event/{e}/{own[1]}/{stage}"))
    for page in pages:
        for block in page.split('<div class="wf-card event-team">')[1:]:
            head = re.search(r'event-team-name" href="/team/(\d+)/[^"]*">(.*?)</a>', block, re.S)
            logo = re.search(r'<img src="([^"]+)" class="event-team-players-mask-team"', block)
            if not head:
                continue
            t = teams[head[1]]
            t["names"].add(html.unescape(re.sub(r"<[^>]+>", "", head[2])).strip())
            t["players"] |= {plain(html.unescape(re.sub(r"<[^>]+>", "", p))) for p in re.findall(r'event-team-players-item">(.*?)</a>', block, re.S)} - {""}
            if logo and "owcdn.net" in logo[1]:
                t["logo"] = logo[1]
    return teams


def main():
    vlr = {k: t for k, t in entries().items() if t["logo"]}
    names, players = {}, defaultdict(set)
    for t in table("meta/teams.csv"):
        if t["title"] == "val":
            names[t["team_id"]] = [t["name"], *filter(None, [RENAMED.get(t["name"])]), *filter(None, (n.strip() for n in t["other_names"].split(";")))]
    for r in table("meta/rosters.csv"):
        if r["title"] == "val":
            players[r["team_id"]].add(plain(r["player_name"]))

    # Players move between teams, so a shared roster alone proves nothing: the name has to fit as well.
    found, unsure = {}, []
    for team, called in names.items():
        best = (0, 0, 0, None)
        for key, v in vlr.items():
            shared = len(players[team] & v["players"])
            alike = lambda a, b: 1.0 if plain(a) and plain(a) == plain(b) else 0.95 if short(a) and short(a) == short(b) else SequenceMatcher(None, short(a), short(b)).ratio()
            like, now = (max(alike(a, b) for a in some for b in v["names"]) for some in (called, called[:1]))
            # A team that changed its name can be listed under both. The name it uses now decides.
            best = max(best, (like + min(shared, 5) * 0.2 + now * 0.1, like, shared, key), key=lambda x: x[0])
        _, like, shared, key = best
        if key and (like >= 0.95 and shared >= 2 or like >= 0.7 and shared >= 3):
            found[team] = key
        else:
            unsure.append((called[0], sorted(vlr[key]["names"])[0] if key else "-", round(like, 2), shared))

    IMG.mkdir(parents=True, exist_ok=True)
    out = {}
    for team, key in found.items():
        url = vlr[key]["logo"]
        path = IMG / f"{key}{re.search(r'\.\w+$', url)[0]}"
        if not path.exists():
            path.write_bytes(get(re.sub(r"^//", "https://", url)))
        out[team] = f"/logos/{path.name}"
    (OUT / "logos.json").write_text(json.dumps(out))
    print(f"{len(out)} of {len(names)} teams have a logo")
    for row in sorted(unsure, key=lambda r: -r[2]):
        print("  no sure match: {} (closest: {}, name {}, {} shared players)".format(*row))


if __name__ == "__main__":
    main()
