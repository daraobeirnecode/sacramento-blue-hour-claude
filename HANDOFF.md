# HANDOFF
Updated: 2026-12-28 · Machine: darao · Agent: Claude Code (Opus 5.6)

## Current Status
The scene now draws 82,944 City of Sacramento trees by species, bare or in leaf for mid-December. Pushes to `master` deploy on Vercel.

## Last Completed
Added the City tree pipeline, species mapping, ten tree shapes, and the Explore legend and species details. Checked with `npm run data`, `npm run build` (also from a clean copy without tree files), `npm run check` (all passed, no console or page errors) and `npm run render` (H.264, 1080x1920, 30 fps, 600 frames, 20 s). Frames were inspected by eye.

## Waiting on Dara
- Watch `output/sacramento-blue-hour.mp4` and approve the trees.
- Decide whether the processed tree files may be committed. They are left out because the global rules say never to commit City of Sacramento data, so each deployment downloads them from the City's service.
- Decide whether OSM levels should override Overture's estimated height where they clearly disagree (30 buildings, see the README).

## Next Exact Step
Dara watches `output/sacramento-blue-hour.mp4` (not in Git; elsewhere run `npm install`, `npx playwright install chromium`, `npm run data`, then `npm run render`).
