import type {
  DxfEntity,
  GcpResidual,
  GeorefSolution,
  GroundControlPoint,
  LatLng,
  Point2D,
  TransformedEntity,
  TransformModel,
} from '../types/cad';

// WGS84 ellipsoid constants
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const WEB_MERCATOR_R = 6378137.0;

/**
 * Computes meters per degree of latitude and longitude at a reference latitude
 * using exact WGS84 meridian (M) and prime vertical (N) radii of curvature.
 */
function metersPerDegree(latDeg: number): { mPerDegLat: number; mPerDegLng: number } {
  const phi = latDeg * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const denom = Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi);
  const N = WGS84_A / denom;
  const M = (WGS84_A * (1 - WGS84_E2)) / (denom * denom * denom);
  return {
    mPerDegLat: M * DEG2RAD,
    mPerDegLng: N * cosPhi * DEG2RAD,
  };
}

/** Project WGS84 (lat, lng) into local tangent metric plane (east, north) in meters. */
export function latLngToLocalMeters(pt: LatLng, origin: LatLng): Point2D {
  const { mPerDegLat, mPerDegLng } = metersPerDegree(origin.lat);
  return {
    x: (pt.lng - origin.lng) * mPerDegLng,
    y: (pt.lat - origin.lat) * mPerDegLat,
  };
}

/** Inverse-project local tangent metric plane (east, north) back to WGS84 (lat, lng). */
export function localMetersToLatLng(enu: Point2D, origin: LatLng): LatLng {
  const { mPerDegLat, mPerDegLng } = metersPerDegree(origin.lat);
  return {
    lat: origin.lat + enu.y / mPerDegLat,
    lng: origin.lng + enu.x / mPerDegLng,
  };
}

/** Forward Web Mercator (EPSG:3857) projection in meters. */
export function latLngToWebMercator(pt: LatLng): Point2D {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, pt.lat));
  const x = WEB_MERCATOR_R * pt.lng * DEG2RAD;
  const y = WEB_MERCATOR_R * Math.log(Math.tan(Math.PI / 4 + (clampedLat * DEG2RAD) / 2));
  return { x, y };
}

/** Determine UTM zone number (1..60) and hemisphere for a WGS84 point. */
export function detectUtmZone(pt: LatLng): { zone: number; hemisphere: 'N' | 'S'; epsg: number } {
  const zone = Math.max(1, Math.min(60, Math.floor((pt.lng + 180) / 6) + 1));
  const hemisphere = pt.lat >= 0 ? 'N' : 'S';
  const epsg = (hemisphere === 'N' ? 32600 : 32700) + zone;
  return { zone, hemisphere, epsg };
}

/**
 * Forward WGS84 -> UTM Transverse Mercator projection (Snyder / Karney series,
 * sub-millimeter precision within zone) returning Easting/Northing in meters.
 */
export function latLngToUtm(
  pt: LatLng,
  forcedZone?: { zone: number; hemisphere: 'N' | 'S' },
): { easting: number; northing: number; zone: number; hemisphere: 'N' | 'S'; epsg: number } {
  const z = forcedZone ?? detectUtmZone(pt);
  const k0 = 0.9996;
  const e2 = WGS84_E2;
  const ePrime2 = e2 / (1 - e2);

  const phi = pt.lat * DEG2RAD;
  const lonOrigin = ((z.zone - 1) * 6 - 180 + 3) * DEG2RAD;
  const lam = pt.lng * DEG2RAD;

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);

  const N = WGS84_A / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const T = tanPhi * tanPhi;
  const C = ePrime2 * cosPhi * cosPhi;
  const A = cosPhi * (lam - lonOrigin);

  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M =
    WGS84_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ePrime2) * A ** 5) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        tanPhi *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ePrime2) * A ** 6) / 720));

  if (z.hemisphere === 'S') {
    northing += 10000000.0;
  }

  const epsg = (z.hemisphere === 'N' ? 32600 : 32700) + z.zone;
  return { easting, northing, zone: z.zone, hemisphere: z.hemisphere, epsg };
}

/** Solve a 3x3 linear system A*x = b via Gaussian elimination with partial pivoting. */
function solve3x3(A: number[][], b: number[]): [number, number, number] | null {
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(M[pivotRow][col]) < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const piv = M[col][col];
    for (let r = col + 1; r < 3; r++) {
      const factor = M[r][col] / piv;
      for (let c = col; c < 4; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let sum = M[r][3];
    for (let c = r + 1; c < 3; c++) sum -= M[r][c] * x[c];
    x[r] = sum / M[r][r];
  }
  return [x[0], x[1], x[2]];
}

export function inferCadUnitFromScale(metersPerUnit: number): string {
  const candidates: { label: string; factor: number }[] = [
    { label: 'Millimeters (mm)', factor: 0.001 },
    { label: 'Centimeters (cm)', factor: 0.01 },
    { label: 'Inches (in)', factor: 0.0254 },
    { label: 'Feet (ft)', factor: 0.3048 },
    { label: 'Meters (m)', factor: 1.0 },
    { label: 'Kilometers (km)', factor: 1000.0 },
  ];

  let best = candidates[4];
  let bestRelErr = Infinity;
  for (const c of candidates) {
    const relErr = Math.abs(metersPerUnit - c.factor) / c.factor;
    if (relErr < bestRelErr) {
      bestRelErr = relErr;
      best = c;
    }
  }
  if (bestRelErr <= 0.12) {
    return `${best.label} (~${(bestRelErr * 100).toFixed(1)}% fit)`;
  }
  return `Custom (${metersPerUnit.toFixed(4)} m/unit)`;
}

/**
 * Solve a 2D Helmert (4-param similarity, >=2 GCPs) or Affine (6-param, >=3 GCPs)
 * least-squares fit in the local WGS84 tangent metric plane.
 */
export function solveGeoreference(
  gcps: GroundControlPoint[],
  model: TransformModel,
): GeorefSolution | null {
  const active = gcps.filter((g) => g.enabled);
  const minRequired = model === 'affine' ? 3 : 2;
  if (active.length < minRequired) return null;

  // Origin at centroid of enabled map GCPs
  const origin: LatLng = {
    lat: active.reduce((s, g) => s + g.map.lat, 0) / active.length,
    lng: active.reduce((s, g) => s + g.map.lng, 0) / active.length,
  };

  const src = active.map((g) => g.cad);
  const dst = active.map((g) => latLngToLocalMeters(g.map, origin));

  let a = 1;
  let b = 0;
  let tx = 0;
  let c = 0;
  let d = 1;
  let ty = 0;

  if (model === 'helmert') {
    // Similarity transform: E = p*x - q*y + tx, N = q*x + p*y + ty
    const mx = src.reduce((s, p) => s + p.x, 0) / src.length;
    const my = src.reduce((s, p) => s + p.y, 0) / src.length;
    const mE = dst.reduce((s, p) => s + p.x, 0) / dst.length;
    const mN = dst.reduce((s, p) => s + p.y, 0) / dst.length;

    let denom = 0;
    let numP = 0;
    let numQ = 0;
    for (let i = 0; i < src.length; i++) {
      const dx = src[i].x - mx;
      const dy = src[i].y - my;
      const dE = dst[i].x - mE;
      const dN = dst[i].y - mN;
      denom += dx * dx + dy * dy;
      numP += dx * dE + dy * dN;
      numQ += dx * dN - dy * dE;
    }

    if (denom < 1e-12) return null;
    const p = numP / denom;
    const q = numQ / denom;

    a = p;
    b = -q;
    tx = mE - (a * mx + b * my);
    c = q;
    d = p;
    ty = mN - (c * mx + d * my);
  } else {
    // 6-parameter Affine via normal equations (X^T X) coef = X^T y
    let sxx = 0,
      sxy = 0,
      sx = 0,
      syy = 0,
      sy = 0;
    let sxE = 0,
      syE = 0,
      sE = 0;
    let sxN = 0,
      syN = 0,
      sN = 0;
    const n = src.length;

    for (let i = 0; i < n; i++) {
      const { x, y } = src[i];
      const { x: E, y: N } = dst[i];
      sxx += x * x;
      sxy += x * y;
      sx += x;
      syy += y * y;
      sy += y;
      sxE += x * E;
      syE += y * E;
      sE += E;
      sxN += x * N;
      syN += y * N;
      sN += N;
    }

    const normalMatrix = [
      [sxx, sxy, sx],
      [sxy, syy, sy],
      [sx, sy, n],
    ];
    const solE = solve3x3(normalMatrix, [sxE, syE, sE]);
    const solN = solve3x3(normalMatrix, [sxN, syN, sN]);
    if (!solE || !solN) return null;
    [a, b, tx] = solE;
    [c, d, ty] = solN;
  }

  const residuals: GcpResidual[] = active.map((g, i) => {
    const predE = a * src[i].x + b * src[i].y + tx;
    const predN = c * src[i].x + d * src[i].y + ty;
    const eastErrorM = predE - dst[i].x;
    const northErrorM = predN - dst[i].y;
    const radialErrorM = Math.hypot(eastErrorM, northErrorM);
    return {
      id: g.id,
      label: g.label,
      eastErrorM,
      northErrorM,
      radialErrorM,
    };
  });

  const sumSq = residuals.reduce((s, r) => s + r.radialErrorM * r.radialErrorM, 0);
  const rmseMeters = Math.sqrt(sumSq / residuals.length);
  const maxResidualMeters = residuals.reduce((m, r) => Math.max(m, r.radialErrorM), 0);

  const scaleX = Math.hypot(a, c);
  const scaleY = Math.hypot(b, d);
  const scaleMetersPerUnit = (scaleX + scaleY) / 2;
  const rotationDeg = Math.atan2(c, a) * RAD2DEG;

  // Measure orthogonality deviation between transformed X and Y axes
  const dot = a * b + c * d;
  const cosAngle = scaleX > 1e-12 && scaleY > 1e-12 ? Math.max(-1, Math.min(1, dot / (scaleX * scaleY))) : 0;
  const shearDeg = Math.abs(90 - Math.acos(cosAngle) * RAD2DEG);

  const warnings: string[] = [];
  if (active.length === minRequired) {
    warnings.push(
      `Exact minimum (${minRequired} GCPs) gives 0.00 m residual by definition — add 1+ check point to measure true accuracy.`,
    );
  }
  if (rmseMeters > 5) {
    warnings.push(`High RMSE (${rmseMeters.toFixed(2)} m) — double-check control point pairings or try Affine mode.`);
  }
  if (model === 'affine' && shearDeg > 5) {
    warnings.push(`Significant non-orthogonal shear (${shearDeg.toFixed(1)}°) detected — check if GCPs are swapped or collinear.`);
  }
  if (a * d - b * c < 0) {
    warnings.push('Negative determinant detected — drawing is mirrored (check GCP order).');
  }

  return {
    model,
    origin,
    matrix: { a, b, tx, c, d, ty },
    scaleMetersPerUnit,
    scaleX,
    scaleY,
    rotationDeg,
    shearDeg,
    rmseMeters,
    maxResidualMeters,
    residuals,
    inferredUnit: inferCadUnitFromScale(scaleMetersPerUnit),
    activeGcpCount: active.length,
    warnings,
  };
}

export function transformCadPoint(pt: Point2D, sol: GeorefSolution): LatLng {
  const { a, b, tx, c, d, ty } = sol.matrix;
  const enu: Point2D = {
    x: a * pt.x + b * pt.y + tx,
    y: c * pt.x + d * pt.y + ty,
  };
  return localMetersToLatLng(enu, sol.origin);
}

export function transformEntities(
  entities: DxfEntity[],
  sol: GeorefSolution,
  visibleLayers?: Set<string>,
): TransformedEntity[] {
  const out: TransformedEntity[] = [];
  for (const e of entities) {
    if (visibleLayers && !visibleLayers.has(e.layer)) continue;
    const coords = e.points.map((p) => transformCadPoint(p, sol));
    out.push({
      id: e.id,
      kind: e.kind,
      layer: e.layer,
      coords,
      closed: e.closed,
      text: e.text,
    });
  }
  return out;
}

/**
 * Compute a 6-line QGIS/GDAL world file (.wld) mapping CAD (x, y) directly into
 * Web Mercator (EPSG:3857) coordinates by sampling three basis vectors through the solution.
 */
export function computeWebMercatorWorldFile(sol: GeorefSolution): {
  A: number;
  D: number;
  B: number;
  E: number;
  C: number;
  F: number;
} {
  const p0 = latLngToWebMercator(transformCadPoint({ x: 0, y: 0 }, sol));
  const px = latLngToWebMercator(transformCadPoint({ x: 1, y: 0 }, sol));
  const py = latLngToWebMercator(transformCadPoint({ x: 0, y: 1 }, sol));

  return {
    A: px.x - p0.x,
    D: px.y - p0.y,
    B: py.x - p0.x,
    E: py.y - p0.y,
    C: p0.x,
    F: p0.y,
  };
}

/**
 * Compute a 6-line QGIS/ArcGIS world file (.wld) mapping CAD (x, y) directly into
 * local WGS84 UTM metric coordinates (EPSG:326xx / 327xx) without Web Mercator scale distortion.
 */
export function computeUtmWorldFile(sol: GeorefSolution): {
  A: number;
  D: number;
  B: number;
  E: number;
  C: number;
  F: number;
  zone: number;
  hemisphere: 'N' | 'S';
  epsg: number;
} {
  const utm = detectUtmZone(sol.origin);
  const p0 = latLngToUtm(transformCadPoint({ x: 0, y: 0 }, sol), utm);
  const px = latLngToUtm(transformCadPoint({ x: 1, y: 0 }, sol), utm);
  const py = latLngToUtm(transformCadPoint({ x: 0, y: 1 }, sol), utm);

  return {
    A: px.easting - p0.easting,
    D: px.northing - p0.northing,
    B: py.easting - p0.easting,
    E: py.northing - p0.northing,
    C: p0.easting,
    F: p0.northing,
    zone: utm.zone,
    hemisphere: utm.hemisphere,
    epsg: utm.epsg,
  };
}
