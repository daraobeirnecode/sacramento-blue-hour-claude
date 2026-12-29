"""Study area, sources and rules. Everything that changes the numbers lives here."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "public" / "data"

# The brief's box (-121.515,38.565,-121.465,38.590) widened so that the west bank, the
# confluence and the American River are inside the frame.
WEST, SOUTH, EAST, NORTH = -121.525, 38.558, -121.455, 38.604
# Rivers and main roads only, so they run on into the fog instead of stopping at the edge.
CONTEXT = (-121.600, 38.500, -121.380, 38.660)

CRS = "EPSG:32610"
OVERTURE_RELEASE = "2026-12-16.0"
GTFS_URL = "https://apps.sacrt.com/gtfs/srtd/google_transit.zip"
OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

LEVEL_M = 3.2
DEFAULT_M = 6.0

SERVICE_DATE = "20261215"  # a Tuesday
WINDOW = (17 * 3600, 17 * 3600 + 15 * 60)
LEAD_S = 60  # sampled before the window opens so trails exist on the first frame
STEP_S = 2
