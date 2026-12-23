"""Download Riot map, agent and ability images plus map calibration from valorant-api.com.

Images go to web/public/riot/ (git-ignored: they are Riot's, not ours) and the lookup
table the server needs goes to data/riot.json."""
import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from feed import OUT, ROOT

API = "https://valorant-api.com/v1/"
IMG = ROOT / "web" / "public" / "riot"
# GRID ability id -> name used by the API, where stripping punctuation isn't enough
ALIASES = {"nebuladissipate": "nebula", "stars": "astralform"}


def slug(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (asset fetch)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def save(job):
    url, name = job
    path = IMG / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(get(url))


def main():
    jobs, maps, agents = [], {}, {}
    for m in json.loads(get(API + "maps"))["data"]:
        if not m["xMultiplier"] or not m["displayIcon"]:
            continue
        key = slug(m["displayName"])
        jobs += [(m["displayIcon"], f"maps/{key}.png"), (m["listViewIcon"], f"banners/{key}.png")]
        maps[key] = {"name": m["displayName"], "img": f"/riot/maps/{key}.png", "banner": f"/riot/banners/{key}.png",
                     # image u = y * xm + xa, v = x * ym + ya, with x and y in metres
                     "xm": m["xMultiplier"] * 100, "xa": m["xScalarToAdd"], "ym": m["yMultiplier"] * 100, "ya": m["yScalarToAdd"],
                     "zones": [{"name": f"{c['superRegionName'].replace(' Side', '')} {c['regionName']}", "area": c["superRegionName"],
                                "x": c["location"]["x"] / 100, "y": c["location"]["y"] / 100} for c in m["callouts"]]}
    for a in json.loads(get(API + "agents?isPlayableCharacter=true"))["data"]:
        key = a["displayName"].lower()
        file = slug(key)
        jobs.append((a["displayIconSmall"], f"agents/{file}.png"))
        abilities = {}
        for b in a["abilities"]:
            if b["displayIcon"]:
                name = f"abilities/{file}-{slug(b['displayName'])}.png"
                jobs.append((b["displayIcon"], name))
                abilities[slug(b["displayName"])] = {"name": b["displayName"].title() if b["displayName"].isupper() else b["displayName"], "img": f"/riot/{name}"}
        agents[key] = {"name": a["displayName"], "role": a["role"]["displayName"], "img": f"/riot/agents/{file}.png", "abilities": abilities}
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(save, jobs))
    OUT.mkdir(exist_ok=True)
    (OUT / "riot.json").write_text(json.dumps({"maps": maps, "agents": agents, "aliases": ALIASES}))
    print(f"{len(maps)} maps, {len(agents)} agents, {len(jobs)} images")


if __name__ == "__main__":
    main()
