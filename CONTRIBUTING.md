# How we use branches

| Branch | What it is for | How changes get in |
|---|---|---|
| `main` | The version we could submit today. It always runs | A pull request from `valorant-scouting`, looked over by a teammate |
| `valorant-scouting` | Finished work, collected for the next pull request | A merge from a short branch, after the checks below pass |
| `feature/…`, `fix/…`, `docs/…` | One change each, for example `fix/map-menu-link` | Commit freely |

## Making a change

```bash
git switch valorant-scouting
git switch -c feature/short-name      # or fix/ or docs/

# work, then add files by name
git add web/src/Switch.tsx
git diff --cached --name-only         # no data/ and no web/public/riot/
git commit

git switch valorant-scouting
git merge --no-ff feature/short-name  # keeps the change together in the history
git branch -d feature/short-name
```

If someone else merged first, run `git merge valorant-scouting` on your own branch and sort out any conflicts there.

## Before merging

- `uv run pytest` passes, and `npm run build` works in `web/`.
- You opened the screens you changed, on a wide window and at phone width.
- Nothing from `data/`, `web/public/riot/` or `web/public/logos/` is in the commit. The match data is licensed for the hackathon only, so committing it counts as sharing it, even in a private repository.

## Rules

- Don't commit to `main` directly, and don't force-push `main` or `valorant-scouting`.
- Write commit titles as an instruction, in plain words: "Show times played on the map cards".
- For a version we submit, tag `main`: `git tag -a v1.0 -m "Hackathon submission"`.
