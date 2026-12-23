"""Download Riot map, agent and ability images plus map calibration from valorant-api.com.

The large scenes and portraits are up to 5 MB each, so they are saved smaller as WebP.
Images go to web/public/riot/ (git-ignored: they are Riot's, not ours) and the lookup
table the server needs goes to data/riot.json."""
import io
import json
import math
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageChops, ImageOps

from feed import OUT, ROOT

API = "https://valorant-api.com/v1/"
IMG = ROOT / "web" / "public" / "riot"
# GRID ability id -> name used by the API, where stripping punctuation isn't enough
ALIASES = {"nebuladissipate": "nebula", "stars": "astralform"}
# The colour the app takes on for each map, picked by eye from its scene. Averaging the scene gives sky blue for half of them.
HUES = {"abyss": 240, "ascent": 308, "bind": 62, "breeze": 205, "corrode": 335, "fracture": 130, "haven": 42, "icebox": 272,
        "lotus": 160, "pearl": 188, "split": 225, "summit": 88, "sunset": 14}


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
        data = get(url)
        if path.suffix == ".webp":
            image = Image.open(io.BytesIO(data)).convert("RGBA")
            # Portraits have wide empty margins, which would make every agent look small.
            image = image.crop(image.getchannel("A").getbbox())
            image.thumbnail((1600, 1100))
            image.save(path, quality=82)
        else:
            path.write_bytes(data)


def paint(light, chroma, hue):
    """An oklch colour as red, green and blue, so the floor plans match the colours in styles.css."""
    a, b = chroma * math.cos(math.radians(hue)), chroma * math.sin(math.radians(hue))
    l, m, s = (light + .3963 * a + .2158 * b) ** 3, (light - .1056 * a - .0639 * b) ** 3, (light - .0895 * a - 1.2915 * b) ** 3
    linear = 4.0767 * l - 3.3077 * m + .231 * s, -1.2684 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s
    return tuple(round(255 * min(1, max(0, 12.92 * c if c < .0031 else 1.055 * c ** (1 / 2.4) - .055))) for c in linear)


def floor(key):
    """The grey floor plan again in the map's own colour, with the plant sites in gold."""
    plan = Image.open(IMG / "maps" / f"{key}.png").convert("RGBA")
    red, _, blue, alpha = plan.split()
    grey, hue = plan.convert("L"), HUES.get(key, 240)
    def tint(*tones):
        return ImageOps.colorize(grey, *(paint(*t) for t in tones[::2]), mid=paint(*tones[1]), midpoint=112)
    ground = tint((.27, .05, hue), (.365, .065, hue), (.9, .04, hue))
    ground.paste(tint((.36, .07, 90), (.5, .1, 90), (.95, .05, 90)), mask=ImageChops.subtract(red, blue).point(lambda d: 255 * (d > 12)))
    ground.putalpha(alpha.point(lambda a: min(255, a * 4 // 3)))
    (IMG / "floors").mkdir(exist_ok=True)
    ground.save(IMG / "floors" / f"{key}.webp", quality=90)


def main():
    jobs, maps, agents = [], {}, {}
    for m in json.loads(get(API + "maps"))["data"]:
        if not m["xMultiplier"] or not m["displayIcon"]:
            continue
        key = slug(m["displayName"])
        jobs += [(m["displayIcon"], f"maps/{key}.png"), (m["listViewIcon"], f"banners/{key}.png"), (m["splash"], f"scenes/{key}.webp")]
        maps[key] = {"name": m["displayName"], "img": f"/riot/maps/{key}.png", "banner": f"/riot/banners/{key}.png", "scene": f"/riot/scenes/{key}.webp",
                     "floor": f"/riot/floors/{key}.webp", "hue": HUES.get(key, 240),
                     # image u = y * xm + xa, v = x * ym + ya, with x and y in metres
                     "xm": m["xMultiplier"] * 100, "xa": m["xScalarToAdd"], "ym": m["yMultiplier"] * 100, "ya": m["yScalarToAdd"],
                     "zones": [{"name": f"{c['superRegionName'].replace(' Side', '')} {c['regionName']}", "area": c["superRegionName"],
                                "x": c["location"]["x"] / 100, "y": c["location"]["y"] / 100} for c in m["callouts"]]}
    for a in json.loads(get(API + "agents?isPlayableCharacter=true"))["data"]:
        key = a["displayName"].lower()
        file = slug(key)
        jobs += [(a["displayIconSmall"], f"agents/{file}.png"), (a["fullPortrait"], f"portraits/{file}.webp")]
        abilities = {}
        for b in a["abilities"]:
            if b["displayIcon"]:
                name = f"abilities/{file}-{slug(b['displayName'])}.png"
                jobs.append((b["displayIcon"], name))
                abilities[slug(b["displayName"])] = {"name": b["displayName"].title() if b["displayName"].isupper() else b["displayName"], "img": f"/riot/{name}"}
        agents[key] = {"name": a["displayName"], "role": a["role"]["displayName"], "img": f"/riot/agents/{file}.png", "portrait": f"/riot/portraits/{file}.webp", "abilities": abilities}
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(save, jobs))
        list(pool.map(floor, maps))
    OUT.mkdir(exist_ok=True)
    (OUT / "riot.json").write_text(json.dumps({"maps": maps, "agents": agents, "aliases": ALIASES}))
    print(f"{len(maps)} maps, {len(agents)} agents, {len(jobs)} images")


if __name__ == "__main__":
    main()
