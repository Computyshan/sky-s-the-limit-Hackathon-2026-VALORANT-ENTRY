"""API plus the built web app. Only grouped results leave this server, never feed rows."""
import pathlib
import re
from functools import lru_cache
from urllib.parse import quote

from fastapi import FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from . import engine, insights as cards, summary as sheet
from .abilities import CLASS_NAMES
from .store import Store, missing

app = FastAPI(title="OppCipher")
app.add_middleware(GZipMiddleware)
DIST = pathlib.Path(__file__).resolve().parent.parent / "web" / "dist"
# Photos and clips for the team banner, one folder per team. See broll/README.md.
BROLL = pathlib.Path(__file__).resolve().parent.parent / "broll"
PHOTOS, VIDEOS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}, {".mp4", ".webm"}


@lru_cache(1)
def store():
    if problem := missing():
        raise HTTPException(503, problem)   # not cached, so it works as soon as the step is done
    return Store()


def filters(team, needs_map=False, **kw):
    s = store()
    if team not in s.by_team:
        raise HTTPException(404, "Unknown team")
    kw = {k: v or None for k, v in kw.items()}
    kw["weapon"] = kw.get("weapon") or "operator"
    if needs_map and not kw.get("map"):
        raise HTTPException(422, "Choose a map")
    if kw.get("map") and kw["map"] not in s.riot["maps"]:
        raise HTTPException(404, "Unknown map")
    return engine.Filters(**kw)


@app.get("/api/meta")
def meta():
    s = store()
    teams = [{"id": t, "name": s.name(t), "maps": len(g), "last": g[-1]["date"][:10], "circuit": g[-1]["event"].split(" - ")[0], "logo": s.logos.get(t)} for t, g in s.by_team.items()]
    return {"teams": sorted(teams, key=lambda t: t["name"].lower()), "maps": {k: {**m, "zones": [{"name": z["name"], "uv": s.uv(k, z["x"], z["y"])} for z in m["zones"]]} for k, m in s.riot["maps"].items()},
            "agents": s.riot["agents"], "classes": CLASS_NAMES, "totals": {"maps": len(s.index), "rounds": sum(g["rounds"] for g in s.index)}}


def broll_files(team):
    """The team's folder is named after it (\"Evil Geniuses\" is evil-geniuses)."""
    s = store()
    if team not in s.by_team:
        raise HTTPException(404, "Unknown team")
    folder = BROLL / re.sub(r"[^a-z0-9]+", "-", s.name(team).lower()).strip("-")
    if not folder.is_dir():
        return folder, []
    return folder, sorted((p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in PHOTOS | VIDEOS), key=lambda p: p.name.lower())


@app.get("/api/broll")
def broll(team: str):
    folder, files = broll_files(team)
    notes = folder / "credits.txt"
    lines = notes.read_text(encoding="utf-8-sig").splitlines() if notes.is_file() else []
    credits = {name.strip(): text.strip() for name, sep, text in (line.partition("|") for line in lines) if sep}
    return {"clips": [{"url": f"/api/broll/{quote(team)}/{quote(p.name)}", "video": p.suffix.lower() in VIDEOS,
                       "credit": credits.get(p.name, credits.get("*", ""))} for p in files]}


@app.get("/api/broll/{team}/{name}")
def broll_file(team: str, name: str):
    # Only a name found in the folder is served, so no path can reach outside it.
    for p in broll_files(team)[1]:
        if p.name == name:
            return FileResponse(p)
    raise HTTPException(404, "No such file")


@app.get("/api/heights")
def heights(map: str):
    """How high the floor is, pooled over every match. `known` is 0 when there is nothing to go on, and the board then treats the map as flat."""
    if map not in store().riot["maps"]:
        raise HTTPException(404, "Unknown map")
    return store().heights.get(map) or {"size": 0, "cell": 0, "known": 0, "low": [], "high": []}


@app.get("/api/options")
def options(team: str, map: str = "", event: str = "", patch: str = "", since: str = "", until: str = "", comp: str = ""):
    return engine.options(store(), team, filters(team, map=map, event=event, patch=patch, since=since, until=until, comp=comp))


@app.get("/api/report")
def report(team: str, map: str = "", event: str = "", patch: str = "", since: str = "", until: str = ""):
    return engine.report(store(), team, filters(team, map=map, event=event, patch=patch, since=since, until=until))


@app.get("/api/utility")
def utility(team: str, map: str = "", side: str = "", event: str = "", patch: str = "", since: str = "", until: str = "", comp: str = "",
            player: str = "", agent: str = "", ability: str = "", cls: str = "", phase: str = "", place: str = ""):
    return engine.utility(store(), team, filters(team, True, map=map, side=side, event=event, patch=patch, since=since, until=until, comp=comp,
                                                 player=player, agent=agent, ability=ability, cls=cls, phase=phase, place=place))


@app.get("/api/operator")
def operator(team: str, map: str = "", side: str = "", event: str = "", patch: str = "", since: str = "", until: str = "", comp: str = "",
             player: str = "", agent: str = "", weapon: str = "operator"):
    return engine.operator(store(), team, filters(team, map=map, side=side, event=event, patch=patch, since=since, until=until, comp=comp,
                                                  player=player, agent=agent, weapon=weapon))


@app.get("/api/insights")
def insights(team: str, us: str = "", map: str = "", side: str = "", event: str = "", patch: str = "", since: str = "", until: str = "", comp: str = ""):
    return cards.insights(store(), team, us or None, filters(team, map=map, side=side, event=event, patch=patch, since=since, until=until, comp=comp))


@app.get("/api/summary")
def summary(team: str, us: str = "", since: str = "", until: str = ""):
    return sheet.summary(store(), team, us or None, filters(team, since=since, until=until))


if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True))
else:
    @app.get("/")
    def not_built():
        return PlainTextResponse('The screens aren\'t built yet. Run "npm install" and "npm run build" in the web folder, then restart this server.', 503)
