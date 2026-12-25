# Credits & Attributions

**CADAnchor** is an open-source, browser-local CAD (`.dxf`) georeferencing studio released under the **MIT License** (see [`LICENSE`](LICENSE)).

## Core Open-Source Libraries & Data

- **[React](https://react.dev/)**, **[TypeScript](https://www.typescriptlang.org/)**, and **[Vite](https://vite.dev/)** — application UI, strict static typing, and zero-backend production bundling.
- **[Leaflet](https://leafletjs.com/)** (BSD-2-Clause) — interactive WGS84 map canvas, vector overlays, and draggable ground control point markers.
- **[Lucide Icons](https://lucide.dev/)** (ISC) — crisp vector interface iconography.
- **[Vitest](https://vitest.dev/)** & **[ESLint](https://eslint.org/)** — automated geodetic/parser unit testing and linting.
- **Public Basemap Tile Providers:**
  - Map data &copy; [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).
  - Light/Dark basemap tiles &copy; [CARTO](https://carto.com/attributions).
  - Satellite imagery tiles &copy; Esri World Imagery.

## Geodetic & CAD Standards Referenced

- **WGS84 Ellipsoid** (`EPSG:4326`) & **Web Mercator Auxiliary Sphere** (`EPSG:3857`) projection formulas.
- **AutoCAD ASCII DXF Reference** (`HEADER/$INSUNITS`, `BLOCKS`, `ENTITIES` group codes).
- **RFC 7946 GeoJSON**, **OGC KML 2.2**, and **GDAL/QGIS 6-line World File (`.wld`)** specifications.
