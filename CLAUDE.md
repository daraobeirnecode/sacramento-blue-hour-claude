# CLAUDE.md — Sacramento at Blue Hour

Read `BRIEF.md` in full before starting. You are building this project end to end in `C:\Projects\sacramento-blue-hour-claude`.

## Environment Notes (Windows)
- Node, npm, Python 3.13, and git are on PATH.
- Use a local Python virtual environment (`.venv`) if installing Python packages (`geopandas`, `shapely`, `pyproj`, `osmnx`, `duckdb`, `overturemaps`, `requests`, etc.) so system Python stays clean.
- If `ffmpeg` is not on PATH, install `ffmpeg-static` (and `ffprobe-static` if helpful) via npm and use its binary path in the render script.
- For Playwright on Windows, Chromium headless with WebGL enabled (`--use-gl=angle`, `--use-angle=swiftshader` or hardware GPU if available; verify WebGL actually renders buildings and not a blank canvas!).
- Do NOT touch any sibling directories outside `C:\Projects\sacramento-blue-hour-claude`.
- Do NOT push to any remote git repo; commit locally when finished and verified.

## Acceptance Criteria
1. `npm run data` succeeds using real public data (OSM + Overture Maps height supplementation + SacRT GTFS) and prints exact counts and height-method shares.
2. `npm run build` exits 0 with zero TypeScript errors.
3. App loads in headless Playwright with zero console/page errors and renders visible 3D buildings, rivers, glowing transit, and crisp 9:16 overlays.
4. `npm run render` produces `output/sacramento-blue-hour.mp4` (1080x1920, 30 fps, ~20 s, H.264 `yuv420p`).
5. `README.md` documents exact verified numbers from the actual data run.
