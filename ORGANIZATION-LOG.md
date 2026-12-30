# ORGANIZATION-LOG — chlopkow-legends (formerly arek-w-chlopkowie)

## 2026-09-27
- Created as `Hermes\image-gen\2026-09-27-arek-pixel-game\` (sprite generation for Arek).
- Renamed `game/` -> `docs/` so GitHub Pages can serve it from `main:/docs`.
- Moved the whole folder to `Hermes\projects\games\arek-w-chlopkowie\`.
- 2026-09-27: added docs/js/church.js (interior room), gen/PROMPTS-church.md, test/church_test.py, .claude/skills/add-interior/.
- 2026-09-27 (audit): archived HANDOFF.md -> `_archive/2026-09-27_HANDOFF-before-audit.md` and PLAN.md -> `_archive/2026-09-27_PLAN-village-assets.md`; wrote a consolidated HANDOFF.md and PLAN.md.
- 2026-09-27 (audit): split minigames out of `docs/js/features.js` into `docs/js/minigames.js`; added `osm/geo.py` (shared map geometry) and `test/run_all.py`.

## 2026-09-28
- Added project-local `AGENTS.md` with project aliases, safe working rules, and pointers to recent related sessions.
- Registered `chlopkow-bolonia` under `personal-life` in the hub portfolio and project routing so “Chłopków Bolonia”, “Arek game”, and “Arek w Chłopkowie” resolve to this folder.
- Cleaned `docs/audio/` to final playable assets only: retained Ogg/Opus files used by the game, removed duplicate download/encoding variants, and archived source/intermediate files under `_archive/2026-09-28-audio-source-files/`.
- Reworked the recorded soundtrack policy in `docs/js/music.js`: the printed Polka Dziadek is the entrance-screen track only (`TITLE_TRACKS`), village and field share one default zone that picks randomly from `DEFAULT_TRACKS` (six tracks, never repeating back to back), and the default playlist speed follows activity linearly from 0.4x to 1.3x. Added `track-ona-tanczy.ogg` (492 KB, 16 kbps/24 kHz mono) and archived its 1.0 MB uncompressed master.

## 2026-11-27
- Rebrand finished: GitHub repo `itstomekk/chlopkow-bolonia` renamed to `itstomekk/chlopkow-legends` (Pages `main:/docs`, https://itstomekk.github.io/chlopkow-legends/). A new redirect-only repo `itstomekk/chlopkow-bolonia` keeps the old Pages address working (path, query and hash kept).
- Local folders renamed: `Hermes\projects\games\arek-w-chlopkowie` -> `Hermes\projects\games\chlopkow-legends`, and each worktree `arek-w-chlopkowie-<feature>` -> `chlopkow-legends-<feature>` (`git worktree move`, then `git worktree repair`). Old paths in generator logs, manifests, `plans/` and `_archive/` are historical records and were left as they are. Rollback: rename back and run `git worktree repair`.

## 2026-12-22
- Seven feature worktrees moved inside this folder with `git worktree move` (Tomek's approval, task #31). No merge, commit or push; uncommitted, untracked and ignored files moved with them.

| Old | New | Branch |
|---|---|---|
| `games\chlopkow-legends-cywilizacja` | `games\chlopkow-legends\worktrees\cywilizacja` | `feat/cywilizacja-narodow` |
| `games\chlopkow-legends-integrate` | `games\chlopkow-legends\worktrees\integrate` | `integrate/parallax` |
| `games\chlopkow-legends-integrate2` | `games\chlopkow-legends\worktrees\integrate2` | `integrate/parallax-next` |
| `games\chlopkow-legends-mapmem` | `games\chlopkow-legends\worktrees\mapmem` | `feat/map-memory` |
| `games\chlopkow-legends-parallax` | `games\chlopkow-legends\worktrees\parallax` | `feat/brawl-farmyard-parallax` |
| `games\chlopkow-legends-release` | `games\chlopkow-legends\worktrees\release` | `publish/sanki-tiles` |
| `games\chlopkow-legends-sanki-feedback` | `games\chlopkow-legends\worktrees\sanki-feedback` | `feat/sanki-playtest-feedback` |

- `worktrees/` added to `.gitignore`. Current paths updated in `AGENTS.md`, `HANDOFF.md`, `PLAN.md`, `IDEAS.md`. Notes inside each worktree keep their old paths, so its uncommitted state stays exactly as it was.
- Backup: `AppData\Local\hermes\backups\chlopkow-worktrees-20261222\` (SHA-256 manifest of every file, copies of all uncommitted/untracked/ignored files, git worktree metadata, the edited docs).
- Rollback: `git worktree move worktrees/<name> ../chlopkow-legends-<name>` for each row, then restore the docs from the backup.
