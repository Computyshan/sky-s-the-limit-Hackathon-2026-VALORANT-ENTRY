# OppCipher

VALORANT opponent scouting. Finds an opponent's repeated habits in official GRID match data, shows the rounds behind each one, and turns them into a plan on a strategy board. Built for Category 1 of the Sky's The Limit 2026 Cloud9 x JetBrains Hackathon.

1. **Pick a team:** start from the home page with an opponent, or with one of our own rosters to scout ourselves. Opponents are compared with the Cloud9 roster in the same league.
2. **Pick a map:** every map they played, most played first, with the date they last played it. Or open the **match summary**: every map on one printable page, with the last lineup and the clearest habit and answer for each side. Once the maps are decided, pick them to see more on each.
3. **Read the analysis:** one team on one map, on defense or on attack.
   - **Key habits:** what they do more than other teams, numbered on the map, with a suggested answer and how likely it is to last
   - **Utility:** each ability and the places it is used from, as spots or a heatmap, with placeable utility first. Viper's walls are drawn too, with every way a team aims them and the gaps they leave
   - **Operator:** who holds the Operator or Odin, how often, and where in each part of the round
   - **Stats:** results, agents and players, next to our own numbers
   - **Plan board:** draw a plan step by step, add, rename, move or remove steps, see the ground each ability covers at true size and what a recon or flash can see from its height, add notes, and save it as an image or file. Press `?` for the keyboard shortcuts

**Finding your way:** every screen has a home button, and **All teams** takes you back to the team you came from, in its place among the others. On a map, the team logo takes you back to the team and its maps. Click the team name in the header to switch to another one, or the map to open a row of map posters: move with the arrows, the wheel or a swipe, and open the middle one with a click or Enter. Either way you stay on the same screen. Side, dates, player, agent and the rest share one filter bar, and every filter that is on shows as a chip you can remove. Hover over a row to find it on the map, or over an icon to find its row. The address holds the whole view, so you can send it to someone or go back with the browser. "Add to plan board" keeps you where you are, and puts the habit in the plan for that map and opponent.

**Colors:** red is what they do, blue is us and our answer, and white marks what is switched on. Everything else takes the color of the map you are on, so you can tell at a glance which one it is. In a list, the bar under a habit is how often they do it, and the white mark is how often other teams do.

**Moving the map:** scroll to zoom, drag to move, and hold Shift while dragging to turn it. On a touch screen, use two fingers. The buttons next to the map do the same, plus reset, place names and full screen. With the map selected, the keys are `+` `-` `[` `]` `0` `F` and the arrows.

## Run it

Needs [uv](https://docs.astral.sh/uv/), which gets Python 3.14 if you don't have it, and Node 22.12+. Clone the [hackathon data](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter) (about 3 GB) next to this folder, or set `STL_DATA_DIR`.

```bash
uv sync
uv run python pipeline/assets.py     # map, agent and ability images, map colors and calibration
uv run python pipeline/logos.py      # team logos, about 5 minutes. Optional
uv run python pipeline/extract.py    # about 7 minutes on 12 cores, 90 MB
uv run python pipeline/heights.py    # how high the floor is, for the plan board. About 2 minutes. Optional
uv run python pipeline/baseline.py   # what is normal for all teams
uv run python pipeline/backtest.py   # do habits last into later matches?
cd web && npm install && npm run build && cd ..
uv run uvicorn server.main:app       # http://127.0.0.1:8000
```

For a short tour of the app, follow [the demo path](docs/demo.md).

While editing the screens, also run `npm run dev` in `web/`. Tests: `uv run pytest`. They use a made-up match, not hackathon data. How we use branches is in [CONTRIBUTING.md](CONTRIBUTING.md).

## How to read the numbers

- **Rounds, not casts.** Using an ability twice in one round counts once. Percentages only count rounds where that agent was played.
- **Position is where the player stood** when using the ability. The feed doesn't record where utility lands. Viper's wall is the exception: it runs straight from the player the way they faced, so it is drawn on the map. Only utility used at the player's feet is an exact location (`EXACT` in `server/abilities.py`). Everything else is shown as the agent who used it, with a dashed ring and a warning on the map, and utility aimed on a map, like Brimstone's smokes, has no direction arrow.
- **Heights** on the plan board come from how high casters stood, pooled over every match in half metre cells (`pipeline/heights.py`). 79% to 96% of the floor was measured and the rest filled in from around it, except on Summit, which has too few matches and counts as flat. Recon and flashes use them for line of sight. Walls count as endlessly high, and a box only counts if players stood on it.
- **Zone** is the nearest official map callout. Key habits and Utility both count whole zones, so the same habit has the same number on both.
- **Up to the plant.** Utility used after the plant is left out everywhere, except when you pick "After the plant" in the Utility tab.
- **Dates** count back from the team's latest match, which can be months ago. The dates used are shown next to the period.
- **Few rounds** in the Operator tab means fewer than 15 rounds to go on.
- **Evidence** in the Utility tab is strong with 30+ rounds and a 95% lower bound of 40% or more, fair with 15+ rounds and 20% or more, otherwise thin.
- **Holding a weapon** means having it when the round starts. Mid-round pickups aren't in the feed.
- **Forward** means ground where at least 25% of the players standing there in the first 25 seconds, across all matches, are attackers.
- **Suggested answers** are written rules (`server/insights.py`, `server/abilities.py`), filled in with numbers counted from matches.
- **Team logos** are matched on name and shared players. A team without a sure match gets a shield with its initials.
- Maps GRID marks invalid or unfinished are left out.

## Do the habits last?

A habit only helps if the team still has it next week, so we tested it. For every team and map with enough matches, `pipeline/backtest.py` finds habits in the older two thirds with the app's own rules, then checks the newer third. A habit lasted if the team still did it at least 10 points more often than other teams.

| Shown in the app as | Above other teams by | Habits checked | Lasted |
|---|---|---|---|
| Likely to last | 20+ points | 69 | 81% |
| May last | 10 to 20 | 487 | 52% |
| Early sign | 6 to 10 | 1,072 | 35% |
| *Not used: anything done in 30%+ of rounds* | | 2,257 | 36% |

"Above other teams" is measured after pulling small samples toward the other teams, as if 60 of their rounds were added (40 for the Operator and Odin). We chose those settings on the same matches, so treat the table as a good guide rather than a promise. Split into two halves of the teams, "likely to last" came out at 83% and 79%.

The test also decided what to leave out. These looked convincing but mostly disappeared in later matches: favorite plant sites, how fast a team hits, repeating a site after a win, utility used after the plant, and how often a team wins with or without a habit.

The match summary leaves out map ban and pick advice for the same reason. How much better or worse a team did on a map than on its other maps said nothing about its later results there (correlation -0.07 over 128 team and map pairs), and adding map records to a prediction of who wins made it worse. How often a team played a map barely carried over either (0.11 over 359 pairs). Lineups did: teams brought the same five agents as last time on that map 65% of the time.

## Data and licenses

The code is under the [MIT license](LICENSE). Match data is not: it belongs to GRID and Riot Games, is licensed for the hackathon only, and must never be committed. Everything built from it stays in `data/`, which git ignores, and the server only sends grouped results to the browser. Map, agent and ability images belong to Riot Games, are downloaded by `pipeline/assets.py`, and are ignored by git too. So are the team logos, which belong to the teams and are downloaded from vlr.gg by `pipeline/logos.py`. The [Archivo](https://github.com/Omnibus-Type/Archivo) font is under the SIL Open Font License.

OppCipher isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
