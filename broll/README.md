# Team b-roll

Photos and clips in a team's folder play as a faint slideshow behind its name and agents on the "Which map?" screen.
A team with no folder, or an empty one, shows the plain team colour as before.

- One folder per team, named in lower case with dashes: `evil-geniuses`, `cloud9`, `nrg`, `cloud9-gc`.
- Photos: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`. Clips: `.mp4` (H.264) or `.webm`.
- They play in file name order, so `01.jpg`, `02.mp4`, `03.jpg`.
- Photos show for 6 seconds. Clips play muted, up to 12 seconds.
- Wide images work best, about 1920 px across. The left side is covered by the team colour, and the rest is shown in one tone.
- Reload the page after adding files. No rebuild is needed.

## Credits

Add `credits.txt` to a team's folder to show who made each file. `*` covers every file without its own line.

    * | Photo: Riot Games
    02.mp4 | Clip: name of the source

Everything here except this file is ignored by git, because it belongs to its owners.
Only use media you're allowed to show.
