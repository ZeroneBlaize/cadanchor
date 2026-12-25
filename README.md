![CADAnchor banner](docs/social-preview.png)

# CADAnchor

**Live App:** https://zeroneblaize.github.io/cadanchor/

CADAnchor is a browser-local **2-point CAD (`.dxf`) georeferencer and CRS repair studio**. Drop any unreferenced local `(0, 0)` engineering or architectural `.dxf` drawing, snap 2 or more Ground Control Points (GCPs) onto real-world corners (or type/import surveyed CSV coordinates), inspect per-point residual errors in meters, filter CAD layers, and export a **georeferenced UTM `.dxf` (`$INSUNITS=6`)**, **UTM `.prj`**, **WGS84 GeoJSON**, **Google Earth KML**, **QGIS World Files (`.wld`)**, and a reproducible **JSON audit report**.

Everything runs 100% client-side in your browser — zero server uploads, zero API keys, and zero desktop QGIS install required.

---

## Why CADAnchor Exists

Most site plans, building footprints, and survey sketches exported from AutoCAD or Civil 3D are drafted on an **arbitrary local grid** starting at `(0, 0)` with unknown rotation, missing `$INSUNITS` metadata (feet vs. meters), and no Coordinate Reference System. Existing online DXF converters expect drawings that already carry real EPSG coordinates — otherwise your site lands on Null Island `(0, 0)` in the Atlantic Ocean.

CADAnchor closes that gap in three steps:

1. **Drop any ASCII `.dxf`** — parses `LINE`, `LWPOLYLINE` (with bulge arcs & closed flags), `POLYLINE`/`VERTEX`, `CIRCLE`, `ARC`, `ELLIPSE`, `SPLINE`, `POINT`, `TEXT`/`MTEXT`, and `BLOCKS`/`INSERT` transforms locally.
2. **Pair 2+ Ground Control Points** — magnetic vertex snapping locks onto exact CAD building corners or survey monuments (`BM-1`, `BM-2`, ...), paired against OpenStreetMap Monochrome, Street, Esri Satellite, or Dark basemaps. Drag any map pin, type exact surveyed `CAD X/Y` & `Lat/Lng` coordinates directly, or import/export a `gcps.csv` table.
3. **Solve & Export** — computes exact **Helmert 4-parameter similarity** (`2+` GCPs) or **Affine 6-parameter** (`3+` GCPs) least-squares fits in a true **WGS84 local tangent metric plane (ENU)**, reports per-point radial residuals and total RMSE in meters, infers drawing units (`Meters`, `Feet`, `Millimeters`, `Inches`), filters layers (`All`/`None`), and exports **Georeferenced UTM `.dxf`**, **UTM `.prj`**, **GeoJSON**, **KML**, and **QGIS `.wld`**.

---

## Screenshots

### Split CAD & WGS84 Map Workspace (Desktop)
![CADAnchor split CAD and map workspace](docs/screenshots/desktop.png)

### Export & Diagnostics View (GeoJSON / KML / QGIS `.wld` / `.prj` / Audit JSON)
![CADAnchor export and transform diagnostics](docs/screenshots/export.png)

### Mobile Workspace (`390×844`)
![CADAnchor mobile responsive map workspace](docs/screenshots/mobile.png)

---

## Geodetic & Mathematical Accuracy

- **True Local Tangent Plane (`src/lib/georefMath.ts`):** Target WGS84 GCPs are projected into a local metric East-North plane using exact WGS84 meridian ($M$) and prime vertical ($N$) radii of curvature at the GCP centroid — avoiding the longitude foreshortening distortion caused by fitting directly in raw degrees.
- **Helmert 4-Parameter Similarity (`2+` GCPs):** Preserves right angles and uniform aspect ratio ($E = a x - b y + t_x$, $N = b x + a y + t_y$). Best for rigid CAD plans drafted to scale.
- **Affine 6-Parameter Least Squares (`3+` GCPs):** Solves normal equations via 3×3 partial-pivoting Gaussian elimination to absorb differential X/Y stretch or paper scan shear, with automatic collinearity/singularity detection and mirror-determinant warnings.
- **QGIS Interoperability:** Generates both a distortion-free **Auto-UTM (`EPSG:326xx/327xx`) `.wld` + `.prj` pair** and a Web Mercator (`EPSG:3857`) `.wld` + `.prj` pair so you can drop the world file directly beside the original `.dxf` in QGIS or ArcGIS.

---

## Local Development & Verification

Requires Node.js `>=20` (tested on Node 24 LTS):

```bash
git clone https://github.com/ZeroneBlaize/cadanchor.git
cd cadanchor
npm install
npm run dev
```

Run the full verification suite (`tsc --noEmit`, ESLint, Vitest geodetic/parser/exporter tests, and production Vite build):

```bash
npm run verify
```

---

## Privacy, Security & Licensing

- **100% Client-Side:** DXF geometry never leaves your device. See [`SECURITY.md`](SECURITY.md) for parser and KML-escaping boundaries.
- **Credits:** See [`CREDITS.md`](CREDITS.md) for open-source and basemap tile attributions.
- **License:** Released under the **MIT License** ([`LICENSE`](LICENSE)).
- **Contact:** [zeroneblaize+github@gmail.com](mailto:zeroneblaize+github@gmail.com)
