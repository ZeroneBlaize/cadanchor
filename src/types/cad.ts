export interface Point2D {
  x: number;
  y: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export type DxfEntityKind = 'LINE' | 'POLYLINE' | 'CIRCLE' | 'ARC' | 'ELLIPSE' | 'SPLINE' | 'POINT' | 'TEXT';

export interface DxfEntity {
  id: string;
  kind: DxfEntityKind;
  layer: string;
  points: Point2D[];
  closed: boolean;
  text?: string;
  colorIndex?: number;
}

export interface DxfBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export type DxfUnitCode = 0 | 1 | 2 | 4 | 5 | 6 | 21;

export interface ParsedDxf {
  fileName: string;
  entities: DxfEntity[];
  layers: string[];
  bounds: DxfBounds;
  insunits: number;
  insunitsLabel: string;
  looksLocalGrid: boolean;
  warnings: string[];
  vertexCount: number;
}

export interface GroundControlPoint {
  id: string;
  label: string;
  cad: Point2D;
  map: LatLng;
  enabled: boolean;
}

export type TransformModel = 'helmert' | 'affine';

export interface GcpResidual {
  id: string;
  label: string;
  eastErrorM: number;
  northErrorM: number;
  radialErrorM: number;
}

export interface GeorefSolution {
  model: TransformModel;
  /** Origin of the local tangent metric plane (WGS84 degrees). */
  origin: LatLng;
  /**
   * 2D affine mapping from CAD (x, y) -> Local Metric ENU (east, north) in meters:
   *   E = a * x + b * y + tx
   *   N = c * x + d * y + ty
   */
  matrix: {
    a: number;
    b: number;
    tx: number;
    c: number;
    d: number;
    ty: number;
  };
  /** Average meters per CAD drawing unit. */
  scaleMetersPerUnit: number;
  /** X-axis and Y-axis scales (equal for Helmert). */
  scaleX: number;
  scaleY: number;
  /** Counter-clockwise rotation angle in degrees (-180..180). */
  rotationDeg: number;
  /** Non-orthogonal shear angle in degrees (0 for Helmert). */
  shearDeg: number;
  /** Root-mean-square radial error across enabled GCPs in meters. */
  rmseMeters: number;
  maxResidualMeters: number;
  residuals: GcpResidual[];
  inferredUnit: string;
  activeGcpCount: number;
  warnings: string[];
}

export interface TransformedEntity {
  id: string;
  kind: DxfEntityKind;
  layer: string;
  coords: LatLng[];
  closed: boolean;
  text?: string;
}

export type BasemapId = 'positron' | 'osm' | 'satellite' | 'dark';

export interface AppSettings {
  theme: 'light' | 'dark';
  basemap: BasemapId;
  snapEnabled: boolean;
  snapRadiusPx: number;
  overlayOpacity: number;
}
