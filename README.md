# Sacramento at Blue Hour

A 20-second vertical flyover (1080x1920, 30 fps) of central Sacramento, from Tower Bridge to the State Capitol. The buildings are real footprints, the trees are the City's own tree inventory drawn by species, and the moving lights are SacRT's published schedule for 5:00 to 5:15 PM PST on Tuesday, December 15, 2026. The same scene can be explored in a browser.

## Run it

Needs Node, Python 3.13, and `ffmpeg` and `ffprobe` on PATH.

```
npm install
npx playwright install chromium
npm run data      # download, process, export to public/data, print the counts (add -- --refresh to download again)
npm run dev       # browser version: play/pause, scrubber, Explore for free orbit
npm run build     # TypeScript check and production build (downloads the City trees first if they are missing)
npm run check     # headless tests on the build (run build first)
npm run render    # 600 frames, then output/sacramento-blue-hour.mp4
```

The processed City tree files (`public/data/trees.json`, `trees.bin`) are not in Git. `npm run build` makes them when missing, so a fresh clone or a Vercel deployment needs the City's service to be up, and its counts can drift from the ones below.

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

**Trees: 82,944 drawn**

City of Sacramento "City Maintained Trees", fetched 2026-12-29 06:39 UTC, layer last edited 2026-12-27 12:32 UTC. The extent is -121.600, 38.500 to -121.380, 38.660, the box that rivers and main roads are drawn for. Beyond it there is only fogged ground.

| Reconciliation | Count |
|---|---:|
| Service count, downloaded, unique `ASSET_ID` | 87,196 each |
| Excluded: vacant site | 3,531 |
| Excluded: unplantable site | 427 |
| Excluded: stump | 256 |
| Excluded: dead tree | 35 |
| Excluded: repeated `GISOBJID` | 3 |
| Excluded: no geometry, repeated `ASSET_ID` | 0 |
| **Drawn** | **82,944** |

| Archetype | Leaf state drawn | Whole extent | Study area |
|---|---|---:|---:|
| Broad round | bare | 39,166 | 13,230 |
| Deciduous oak | bare | 10,286 | 1,836 |
| Small ornamental | bare | 9,021 | 1,935 |
| Conifer | full | 6,810 | 917 |
| Upright, columnar | bare | 5,847 | 2,111 |
| Broadleaf evergreen | full | 5,606 | 1,533 |
| Live and cork oak | full | 2,821 | 413 |
| Fan palm | full | 2,036 | 714 |
| Canary date palm | full | 873 | 584 |
| Other or unknown (fallback) | sparse | 478 | 94 |
| **Total** | | **82,944** | **23,367** |

| | Whole extent | Study area |
|---|---:|---:|
| Deciduous | 77.55% | 81.79% |
| Generic fallback | 0.58% | 0.40% |
| Default DBH | 0.37% (303) | 0.58% (135) |

Top 10 species: London plane 11,235; valley oak 5,812; Chinese pistache 4,883; Japanese zelkova 3,894; crape myrtle 3,547; flowering ornamental pear 2,185; coast redwood 1,836; red oak 1,815; red maple 1,631; Modesto ash 1,553.

Top unmapped: "Other" 187, unknown 115, Faxon yucca 97, not recorded 35, banana 15.

**Video:** H.264, yuv420p, 1080x1920, 30 fps, 600 frames, 20.0 s (ffprobe).

## How species become shapes

The table is `pipeline/species_archetypes.json`. The longest matching start of the botanical name wins, so *Quercus suber* beats *Quercus*.

| Archetype | Main species |
|---|---|
| Broad round | Platanus, Ulmus, Celtis, Zelkova, Pistacia, Fraxinus; also Acer, Tilia, Nyssa, Juglans, Populus, Salix |
| Deciduous oak | Quercus, including valley, red, scarlet and blue oak |
| Live and cork oak | Q. agrifolia, wislizeni, suber, virginiana, ilex |
| Upright, columnar | Ginkgo, Pyrus, Liquidambar, Liriodendron; also Taxodium and Metasequoia, which drop their needles |
| Small ornamental | Lagerstroemia, Prunus, Cercis, Malus, Cornus, Japanese and trident maple |
| Broadleaf evergreen | Magnolia grandiflora, camphor, privet, citrus, olive, eucalyptus, evergreen pear |
| Fan palm | Washingtonia, plus Syagrus and Trachycarpus |
| Canary date palm | Phoenix |
| Conifer | Sequoia, Cedrus, Pinus, Cupressus, Calocedrus; also Casuarina, which only looks like one |

- **Names.** 3,499 records had no proper botanical name. 2,755 were matched to another record's common name and 744 by a word in the common name.
- **Size.** The City records trunk diameter (DBH) as a range, such as "13 to 18" inches. The class midpoint goes into a height and a crown-width curve per archetype. Missing values use the median class of the same archetype. The curves are illustrative, not measured heights.
- **Reuse.** The common-name matching, the DBH classes, the site and stump filter and the genus groups started from Dara's [sac-city-of-trees](https://github.com/daraobeirnecode/sac-city-of-trees).

## What is measured and what is not

- **Only City-maintained trees are drawn.** Trees on State, county and private land are not in the inventory, so Capitol Park looks emptier than it is. West Sacramento has none.
- **Tree positions, species and DBH class are data. Height, crown, branches and bareness are not.** Every deciduous tree is drawn bare, though some still hold leaves in mid-December. 41 riverbank trees fall inside the simplified water outline and stand at water level.

- **Overture heights are estimates.** All 9,529 come from Microsoft's machine-learned building data, not a survey. They run low on some towers: 30 buildings have an Overture height far below what their OSM level count implies (Plaza Five Fifty Five is 30 m with 16 levels). The rule puts a height ahead of levels, so those are drawn too short.
- **Vehicles follow the timetable, not GPS.** Positions are interpolated along the route shape between scheduled stops. The feed gives whole minutes, so stops sharing a minute are spread by distance. One second of video is 45 seconds of service. Vehicles and their glow are drawn larger than life.
- **Buildings come from OSM only.** Footprints that exist only in Overture are not added.
- **34 buildings are drawn from OSM 3D parts** (Capitol, Ziggurat and others), but each still counts once.
- **Illustrative, not data:** which windows are lit, street lamp positions, lighting and sky colours, Tower Bridge truss and portal detail (footprint and 49 m height are from OSM), and the Capitol cupola between the mapped 46 m dome and the tagged 64 m height. The ground is flat.

The study area is -121.525, 38.558 to -121.455, 38.604. That is wider than the brief's box so both rivers fit. Rivers and main roads continue past it into the fog.

## How it works

- `pipeline/trees.mjs` downloads and maps the trees. It is plain Node so that a deployment can run it without Python.
- Each archetype is one instanced mesh. Every frame uploads only the trees in view, 5,000 to 15,000 in the film. On an RTX 5060 laptop, Explore holds 60 fps at 1920x1080.
- `src/explore.ts` is the tree legend and the species details on hover or click, in Explore only.
- `pipeline/` downloads the sources in parallel, repairs and projects geometry, applies the height rule and samples vehicle positions every 2 s.
- `src/timeline.ts` holds the one time value (0 to 20 s) that drives the camera, clock and vehicles.
- `src/city.ts`, `src/transit.ts`, `src/trees.ts` and `src/shaders.ts` build and light the scene.
- `scripts/render.mjs` shares the frames between four pages. Each frame depends only on its own time, and `npm run check` confirms two pages draw the same 3D picture. The GPU occasionally rounds one or two colour values by one level, with or without trees, so the check allows up to six such values out of 8.3 million. Set `RENDER_PAGES` to change the number.

## Credits

Data: OpenStreetMap contributors (ODbL), Overture Maps Foundation, Sacramento Regional Transit GTFS, City of Sacramento (City Maintained Trees, [data.cityofsacramento.org](https://data.cityofsacramento.org)). Style inspired by Milan Janosov's blue-hour city videos. Typeface: Barlow (OFL).
