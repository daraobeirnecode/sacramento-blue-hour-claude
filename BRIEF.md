# Brief: Sacramento at Blue Hour (3D City Render & Vertical Video)

## Goal
Build a 20-second 9:16 (1080x1920, 30 fps, H.264 MP4) blue-hour flyover of central Sacramento (Old Sacramento, Downtown, Midtown, between the Sacramento River and the American River, roughly bbox `-121.515,38.565` to `-121.465,38.590`, adjust slightly if needed to frame Tower Bridge, Old Sacramento, Downtown, State Capitol, Golden 1 Center, Midtown, and both rivers cleanly), in the style of Milan Janosov's blue-hour 3D city videos:
- Dark blue twilight sky
- Merged extruded building meshes with warm lit windows/edges
- Atmospheric fog and subtle bloom
- Sacramento River, American River, and parks
- Glowing moving transit vehicles

## Data (all public)
1. **Buildings, roads, water, parks:** OpenStreetMap via OSMnx (Python) or Overpass; supplement building heights from Overture Maps buildings (via the `overturemaps` Python CLI or DuckDB on Overture's public S3/Azure GeoParquet) where OSM lacks height.
   - **Height rule:** measured height (OSM `height` or Overture `height`) -> `building:levels` (or Overture `num_floors`) x 3.2 m -> fixed default.
   - Record the method per building (e.g. `osm_height`, `overture_height`, `osm_levels`, `overture_floors`, `default`) and print the exact count and share (%) of each.
2. **Transit:** SacRT static GTFS `https://apps.sacrt.com/gtfs/srtd/google_transit.zip`.
   - Pick one weekday service date the feed actually covers (it currently runs through Jan 2, 2027).
   - Take a 5:00-5:15 PM PST window.
   - Interpolate vehicle positions along route shapes between scheduled stop times (schedule-based, not live GPS).
   - Light rail and buses in distinct glowing colors.

## Processing
- Python (`geopandas`, `shapely`, `pyproj`) projected to `EPSG:32610` (UTM Zone 10N), centered on a local origin for precision in WebGL.
- Clip to study area, repair invalid geometries, export compact scene JSON/binary into the web app (e.g., `public/data/`).

## Render
- **Stack:** Vite + TypeScript + `three` (three.js).
- Merge buildings into a few meshes (by height/roof/material class or single merged BufferGeometry with vertex attributes for window glow and warm edges).
- Instanced glowing points/sprites/meshes for transit vehicles (distinct light rail vs bus colors, plus subtle glowing trails if visually clean).
- One shared time value (e.g., `t` in `[0, 1]` or seconds `[0, 20]`) driving both camera motion and transit vehicle positions.
- **Camera move:** smooth cinematic flyover starting near Tower Bridge and sweeping across Old Sacramento / Downtown / Golden 1 Center toward the State Capitol (and Midtown skyline).
- **Overlays (clean, legible at 1080x1920 vertical 9:16):**
  - Big title: `SACRAMENTO`
  - One-line subtitle (e.g. blue-hour context + service date)
  - Running clock (PST, e.g. `5:00 PM PST` -> `5:15 PM PST`)
  - 2-3 landmark labels placed at real projected coordinates: `Tower Bridge`, `State Capitol`, `Golden 1 Center`
  - Bottom credits: `Data: OpenStreetMap contributors, Overture Maps, SacRT GTFS`
- **Interactive mode:** also support an interactive orbit mode (e.g. toggleable or active when not in headless render mode, with play/pause and time scrubber) so Dara can explore the 3D scene in a browser.

## Export & Scripts
- Deterministic frame capture with Playwright: step the shared time value per frame (600 frames for 20s at 30fps, no real-time dependence), capture 1080x1920 PNG frames, encode with ffmpeg to `output/sacramento-blue-hour.mp4` (H.264, `yuv420p`, 1080x1920, 30 fps).
- Package scripts in `package.json`:
  - `npm run data` — runs Python data pipeline and prints exact stats
  - `npm run dev` — starts Vite dev server
  - `npm run build` — TypeScript check + Vite production build
  - `npm run render` — captures all 600 deterministic frames and encodes `output/sacramento-blue-hour.mp4`
- `README.md` with exact verified counts (buildings, % measured vs estimated height by method, vehicles at peak, total trips in window, service date & window, how to run each script).

## Honesty & Quality Rules
- Never fabricate counts, heights, or schedules.
- Landmark labels must be placed at real coordinates (verify WGS84 -> EPSG:32610 -> scene coordinates).
- Verify zero browser console errors in headless Playwright, verify MP4 with ffprobe, and visually inspect sample rendered frames to ensure the composition, lighting, buildings, rivers, transit glow, and typography look cinematic and legible.
