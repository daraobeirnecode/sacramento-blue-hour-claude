# Sacramento at Blue Hour

A 20-second vertical flyover (1080x1920, 30 fps) of central Sacramento, from Tower Bridge to the State Capitol. The buildings are real footprints and the moving lights are SacRT's published schedule for 5:00 to 5:15 PM PST on Tuesday, December 15, 2026. The same scene can be explored in a browser.

## Run it

Needs Node, Python 3.13, and `ffmpeg` and `ffprobe` on PATH.

```
npm install
npx playwright install chromium
npm run data      # download, process, export to public/data, print the counts (add -- --refresh to download again)
npm run dev       # browser version: play/pause, scrubber, Explore for free orbit
npm run build     # TypeScript check and production build
npm run check     # headless tests on the build (run build first)
npm run render    # 600 frames, then output/sacramento-blue-hour.mp4
```

`npm run data` creates `.venv` on first use. `node scripts/shots.mjs 0 10 20` saves single frames to `output/check`. The MP4 is not in Git; `npm run render` makes it.

## Verified numbers

All from `public/data/stats.json`, written by the pipeline. OpenStreetMap as of 2026-12-29 04:51 UTC, Overture release 2026-12-16.0, SacRT feed "SEP26 GTFS" (valid 2026-08-09 to 2027-01-02). OSM changes daily, so `--refresh` will shift the counts slightly.

**Buildings: 15,027**

| Height method | Count | Share |
|---|---:|---:|
| `osm_height`: OSM `height` tag | 67 | 0.45% |
| `overture_height`: Overture `height` | 9,529 | 63.41% |
| `osm_levels`: OSM levels x 3.2 m | 202 | 1.34% |
| `overture_floors`: Overture floors x 3.2 m | 0 | 0.00% |
| `default`: fixed 6 m | 5,229 | 34.80% |

The rule takes the first that exists, in that order. 9,596 buildings (63.86%) have a height attribute and 5,431 (36.14%) do not.

**Transit**

| | |
|---|---|
| Service date and window | Tuesday 2026-12-15, 17:00 to 17:15 PST |
| Trips in the study area during the window | 39 (10 light rail, 29 bus) |
| Peak vehicles at once | 27 at 17:05:00 (8 light rail, 19 bus) |
| Trips running in the whole SacRT system | 171 |
| Routes in the area | Light rail Blue, Gold, Green; bus 11, 30, 38, 51, 62, 67, 68, 86, 88, 103, 106, 129, 142 |

**Landmarks**, placed from OSM features and projected to EPSG:32610. `npm run check` repeats the projection with separate code and agrees within 0.1 m.

| Label | Latitude, longitude | OSM feature |
|---|---|---|
| Tower Bridge | 38.580622, -121.508519 | way/646981661 |
| Golden 1 Center | 38.580205, -121.499506 | way/313991370 |
| State Capitol | 38.576649, -121.493695 | dome of relation/20084 |

**Video:** H.264, yuv420p, 1080x1920, 30 fps, 600 frames, 20.0 s (ffprobe).

## What is measured and what is not

- **Overture heights are estimates.** All 9,529 come from Microsoft's machine-learned building data, not a survey. They run low on some towers: 30 buildings have an Overture height far below what their OSM level count implies (Plaza Five Fifty Five is 30 m with 16 levels). The rule puts a height ahead of levels, so those are drawn too short.
- **Vehicles follow the timetable, not GPS.** Positions are interpolated along the route shape between scheduled stops. The feed gives whole minutes, so stops sharing a minute are spread by distance. One second of video is 45 seconds of service. Vehicles and their glow are drawn larger than life.
- **Buildings come from OSM only.** Footprints that exist only in Overture are not added.
- **34 buildings are drawn from OSM 3D parts** (Capitol, Ziggurat and others), but each still counts once.
- **Illustrative, not data:** which windows are lit, street lamp positions, lighting and sky colours, Tower Bridge truss and portal detail (footprint and 49 m height are from OSM), and the Capitol cupola between the mapped 46 m dome and the tagged 64 m height. The ground is flat.

The study area is -121.525, 38.558 to -121.455, 38.604. That is wider than the brief's box so both rivers fit. Rivers and main roads continue past it into the fog.

## How it works

- `pipeline/` downloads the sources in parallel, repairs and projects geometry, applies the height rule and samples vehicle positions every 2 s.
- `src/timeline.ts` holds the one time value (0 to 20 s) that drives the camera, clock and vehicles.
- `src/city.ts`, `src/transit.ts` and `src/shaders.ts` build and light the scene.
- `scripts/render.mjs` shares the frames between four pages. Each frame depends only on its own time, and `npm run check` confirms two pages draw the same 3D picture bit for bit. Set `RENDER_PAGES` to change the number.

## Credits

Data: OpenStreetMap contributors (ODbL), Overture Maps Foundation, Sacramento Regional Transit GTFS. Style inspired by Milan Janosov's blue-hour city videos. Typeface: Barlow (OFL).
