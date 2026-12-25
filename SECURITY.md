# Security Policy

## Reporting a Vulnerability

If you discover a security issue, parser bug, or unsafe export edge case in **CADAnchor**, please report it responsibly before opening a public issue:

- **Contact:** [zeroneblaize+github@gmail.com](mailto:zeroneblaize+github@gmail.com)
- **Expected response:** Initial acknowledgment within 72 hours.

## Security & Privacy Architecture

- **100% Client-Side Execution:** All `.dxf` parsing, Helmert/Affine least-squares fitting, coordinate projection, and GeoJSON/KML/WLD/PRJ generation run locally inside your browser. Zero CAD geometry or site coordinates are ever transmitted to a backend server.
- **No API Keys or Secrets:** CADAnchor uses public basemap tile endpoints (CARTO, OpenStreetMap, Esri) directly from the browser with no private keys or user tracking.
- **Input & Export Guardrails:**
  - Enforces a 25 MB client file-size boundary and cleanly rejects binary DXF headers.
  - Bounds `INSERT` block expansion depth to prevent cyclic block recursion denial-of-service.
  - XML-escapes all DXF layer names and annotation text in KML exports (`&`, `<`, `>`, `"`, `'`) to prevent markup injection.
