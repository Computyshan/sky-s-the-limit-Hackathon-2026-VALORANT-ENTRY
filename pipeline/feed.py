"""Shared helpers for reading the hackathon data repo. Needs Python 3.14+."""
import csv
import json
import os
import pathlib
from compression import zstd

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = pathlib.Path(os.environ.get("STL_DATA_DIR", ROOT.parent / "stl-hackathon-2026-grid-starter"))
OUT = ROOT / "data"          # git-ignored extracts


def table(name):
    with open(DATA_DIR / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def valid_games(title):
    """(game_id, session) -> row, for finished games in sessions GRID marks valid."""
    return {(g["game_id"], int(g["session"])): g for g in table("meta/games.csv")
            if g["title"] == title and g["finished"] == "True" and g["session_valid"] == "True"
            and g["winner_team_id"]}


