import type { GroundControlPoint } from '../types/cad';

export interface SampleDataset {
  id: string;
  title: string;
  description: string;
  fileName: string;
  dxfContent: string;
  demoGcps: GroundControlPoint[];
}

function makeLwPolyline(layer: string, pts: [number, number][], closed = false): string {
  const lines = [
    '0',
    'LWPOLYLINE',
    '8',
    layer,
    '90',
    String(pts.length),
    '70',
    closed ? '1' : '0',
  ];
  for (const [x, y] of pts) {
    lines.push('10', x.toFixed(3), '20', y.toFixed(3));
  }
  return lines.join('\n');
}

function makeLine(layer: string, x1: number, y1: number, x2: number, y2: number): string {
  return ['0', 'LINE', '8', layer, '10', x1.toFixed(3), '20', y1.toFixed(3), '11', x2.toFixed(3), '21', y2.toFixed(3)].join(
    '\n',
  );
}

function makeCircle(layer: string, cx: number, cy: number, r: number): string {
  return ['0', 'CIRCLE', '8', layer, '10', cx.toFixed(3), '20', cy.toFixed(3), '40', r.toFixed(3)].join('\n');
}

function makePoint(layer: string, x: number, y: number): string {
  return ['0', 'POINT', '8', layer, '10', x.toFixed(3), '20', y.toFixed(3)].join('\n');
}

function makeText(layer: string, x: number, y: number, label: string): string {
  return ['0', 'TEXT', '8', layer, '10', x.toFixed(3), '20', y.toFixed(3), '40', '2.5', '1', label].join('\n');
}

function wrapDxf(insunits: number, entities: string[]): string {
  return [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    String(insunits),
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
    ...entities,
    '0',
    'ENDSEC',
    '0',
    'EOF',
    '',
  ].join('\n');
}

// 1. Engineering Campus Site Plan (Local meters, drafted with origin at (0,0), rotated ~18° on site)
const CAMPUS_DXF = wrapDxf(6, [
  // Outer site boundary
  makeLwPolyline(
    'PARCEL_BOUNDARY',
    [
      [0, 0],
      [140, 0],
      [140, 95],
      [90, 110],
      [0, 95],
    ],
    true,
  ),
  // Main academic block footprint (L-shaped)
  makeLwPolyline(
    'BUILDINGS',
    [
      [20, 22],
      [82, 22],
      [82, 46],
      [48, 46],
      [48, 74],
      [20, 74],
    ],
    true,
  ),
  // Geotech lab annex
  makeLwPolyline(
    'BUILDINGS',
    [
      [96, 30],
      [126, 30],
      [126, 72],
      [96, 72],
    ],
    true,
  ),
  // Access road centerline
  makeLwPolyline(
    'ROAD_CL',
    [
      [-10, 10],
      [68, 10],
      [88, 20],
      [88, 105],
    ],
    false,
  ),
  // Stormwater drainage channel
  makeLine('DRAINAGE', 10, 88, 132, 88),
  makeLine('DRAINAGE', 132, 88, 132, 12),
  // Circular detention basin / plaza
  makeCircle('UTILITIES', 70, 64, 11),
  // Survey control monuments (ideal GCP corners)
  makePoint('CONTROL_MONUMENTS', 0, 0),
  makePoint('CONTROL_MONUMENTS', 140, 0),
  makePoint('CONTROL_MONUMENTS', 140, 95),
  makePoint('CONTROL_MONUMENTS', 0, 95),
  // Labels
  makeText('ANNOTATIONS', 24, 34, 'MAIN_BLOCK'),
  makeText('ANNOTATIONS', 100, 50, 'LAB_ANNEX'),
  makeText('ANNOTATIONS', 2, 3, 'BM-1'),
  makeText('ANNOTATIONS', 131, 3, 'BM-2'),
  makeText('ANNOTATIONS', 131, 91, 'BM-3'),
]);

// 2. Imperial Survey Lot (Drafted in local Feet with $INSUNITS=0 unset, testing automatic feet detection)
const SURVEY_FEET_DXF = wrapDxf(0, [
  makeLwPolyline(
    'LOT_LINES',
    [
      [0, 0],
      [320, 0],
      [320, 210],
      [0, 210],
    ],
    true,
  ),
  makeLwPolyline(
    'SETBACK',
    [
      [25, 25],
      [295, 25],
      [295, 185],
      [25, 185],
    ],
    true,
  ),
  makeLwPolyline(
    'FOOTPRINT',
    [
      [60, 55],
      [215, 55],
      [215, 145],
      [60, 145],
    ],
    true,
  ),
  makeCircle('WELLS', 260, 105, 18),
  makePoint('MONUMENTS', 0, 0),
  makePoint('MONUMENTS', 320, 0),
  makePoint('MONUMENTS', 320, 210),
  makeText('LABELS', 88, 100, 'WAREHOUSE_A'),
  makeText('LABELS', 242, 105, 'TANK_01'),
]);

export const SAMPLE_DATASETS: SampleDataset[] = [
  {
    id: 'campus-site-m',
    title: 'Site Plan (Local Meters, 18° Rotation)',
    description:
      'Unreferenced 140×110 m engineering site plan drafted at (0,0) with buildings, road centerline, drainage, and 4 survey monuments.',
    fileName: 'campus_site_local_m.dxf',
    dxfContent: CAMPUS_DXF,
    demoGcps: [
      {
        id: 'gcp_demo_1',
        label: 'P1 (BM-1 SW)',
        cad: { x: 0, y: 0 },
        map: { lat: 20.14815, lng: 85.67085 },
        enabled: true,
      },
      {
        id: 'gcp_demo_2',
        label: 'P2 (BM-2 SE)',
        cad: { x: 140, y: 0 },
        map: { lat: 20.14854, lng: 85.67212 },
        enabled: true,
      },
      {
        id: 'gcp_demo_3',
        label: 'P3 (BM-3 NE)',
        cad: { x: 140, y: 95 },
        map: { lat: 20.14936, lng: 85.67184 },
        enabled: true,
      },
    ],
  },
  {
    id: 'survey-lot-ft',
    title: 'Survey Parcel (Local Feet, Unset Units)',
    description:
      '320×210 ft commercial lot with $INSUNITS=0 unset — demonstrates automatic feet-to-meters scale recovery (~0.3048 m/unit).',
    fileName: 'survey_parcel_local_ft.dxf',
    dxfContent: SURVEY_FEET_DXF,
    demoGcps: [
      {
        id: 'gcp_ft_1',
        label: 'P1 (SW Corner)',
        cad: { x: 0, y: 0 },
        map: { lat: 37.7742, lng: -122.4194 },
        enabled: true,
      },
      {
        id: 'gcp_ft_2',
        label: 'P2 (SE Corner)',
        cad: { x: 320, y: 0 },
        map: { lat: 37.7742, lng: -122.418292 },
        enabled: true,
      },
      {
        id: 'gcp_ft_3',
        label: 'P3 (NE Corner)',
        cad: { x: 320, y: 210 },
        map: { lat: 37.774776, lng: -122.418292 },
        enabled: true,
      },
    ],
  },
];
