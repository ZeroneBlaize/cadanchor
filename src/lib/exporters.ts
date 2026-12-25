import type { GeorefSolution, GroundControlPoint, TransformedEntity } from '../types/cad';
import { computeUtmWorldFile, computeWebMercatorWorldFile, detectUtmZone, latLngToUtm } from './georefMath';

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function roundCoord(n: number): number {
  return Math.round(n * 1e7) / 1e7;
}

export function buildGeoJson(
  entities: TransformedEntity[],
  solution: GeorefSolution,
  sourceFileName: string,
): string {
  const features = entities
    .map((e) => {
      if (e.coords.length === 0) return null;
      const baseProps: Record<string, string | boolean | undefined> = {
        layer: e.layer,
        entityType: e.kind,
      };
      if (e.text) baseProps.label = e.text;

      if (e.kind === 'POINT' || e.kind === 'TEXT' || e.coords.length === 1) {
        const c = e.coords[0];
        return {
          type: 'Feature',
          properties: baseProps,
          geometry: {
            type: 'Point',
            coordinates: [roundCoord(c.lng), roundCoord(c.lat)],
          },
        };
      }

      const ring = e.coords.map((c) => [roundCoord(c.lng), roundCoord(c.lat)]);
      if (e.closed && ring.length >= 3) {
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          ring.push([first[0], first[1]]);
        }
        return {
          type: 'Feature',
          properties: baseProps,
          geometry: {
            type: 'Polygon',
            coordinates: [ring],
          },
        };
      }

      return {
        type: 'Feature',
        properties: baseProps,
        geometry: {
          type: 'LineString',
          coordinates: ring,
        },
      };
    })
    .filter(Boolean);

  const fc = {
    type: 'FeatureCollection',
    name: sourceFileName.replace(/\.dxf$/i, ''),
    metadata: {
      generator: 'CADAnchor (browser-local DXF georeferencer)',
      crs: 'EPSG:4326',
      model: solution.model,
      gcpCount: solution.activeGcpCount,
      rmseMeters: Number(solution.rmseMeters.toFixed(4)),
      scaleMetersPerUnit: Number(solution.scaleMetersPerUnit.toFixed(6)),
      rotationDeg: Number(solution.rotationDeg.toFixed(4)),
      inferredUnit: solution.inferredUnit,
    },
    features,
  };

  return JSON.stringify(fc, null, 2);
}

export function buildKml(
  entities: TransformedEntity[],
  solution: GeorefSolution,
  sourceFileName: string,
): string {
  const byLayer = new Map<string, TransformedEntity[]>();
  for (const e of entities) {
    const arr = byLayer.get(e.layer) || [];
    arr.push(e);
    byLayer.set(e.layer, arr);
  }

  const folders: string[] = [];
  for (const [layer, items] of byLayer.entries()) {
    const placemarks = items
      .map((e) => {
        if (e.coords.length === 0) return '';
        const name = xmlEscape(e.text || `${layer} (${e.kind})`);
        if (e.kind === 'POINT' || e.kind === 'TEXT' || e.coords.length === 1) {
          const c = e.coords[0];
          return `      <Placemark>
        <name>${name}</name>
        <Point><coordinates>${roundCoord(c.lng)},${roundCoord(c.lat)},0</coordinates></Point>
      </Placemark>`;
        }

        const coordList = e.coords.map((c) => `${roundCoord(c.lng)},${roundCoord(c.lat)},0`);
        if (e.closed && coordList.length >= 3) {
          if (coordList[0] !== coordList[coordList.length - 1]) {
            coordList.push(coordList[0]);
          }
          return `      <Placemark>
        <name>${name}</name>
        <Polygon>
          <outerBoundaryIs><LinearRing><coordinates>${coordList.join(' ')}</coordinates></LinearRing></outerBoundaryIs>
        </Polygon>
      </Placemark>`;
        }

        return `      <Placemark>
        <name>${name}</name>
        <LineString><tessellate>1</tessellate><coordinates>${coordList.join(' ')}</coordinates></LineString>
      </Placemark>`;
      })
      .filter(Boolean)
      .join('\n');

    folders.push(`    <Folder>
      <name>${xmlEscape(layer)}</name>
${placemarks}
    </Folder>`);
  }

  const docName = xmlEscape(sourceFileName.replace(/\.dxf$/i, ''));
  const desc = xmlEscape(
    `Georeferenced with CADAnchor | Model: ${solution.model} | RMSE: ${solution.rmseMeters.toFixed(3)} m | Rotation: ${solution.rotationDeg.toFixed(2)} deg`,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${docName}</name>
    <description>${desc}</description>
${folders.join('\n')}
  </Document>
</kml>
`;
}

export function buildWorldFile(solution: GeorefSolution): string {
  const w = computeWebMercatorWorldFile(solution);
  return [
    w.A.toFixed(10),
    w.D.toFixed(10),
    w.B.toFixed(10),
    w.E.toFixed(10),
    w.C.toFixed(6),
    w.F.toFixed(6),
  ].join('\n') + '\n';
}

export function buildUtmWorldFile(solution: GeorefSolution): string {
  const w = computeUtmWorldFile(solution);
  return [
    w.A.toFixed(10),
    w.D.toFixed(10),
    w.B.toFixed(10),
    w.E.toFixed(10),
    w.C.toFixed(6),
    w.F.toFixed(6),
  ].join('\n') + '\n';
}

export function buildPrjWgs84(): string {
  return 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]\n';
}

export function buildPrjWebMercator(): string {
  return 'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]\n';
}

export function buildPrjUtm(utm: { zone: number; hemisphere: 'N' | 'S'; epsg: number }): string {
  const cm = (utm.zone - 1) * 6 - 180 + 3;
  const falseNorthing = utm.hemisphere === 'S' ? '10000000.0' : '0.0';
  return `PROJCS["WGS_1984_UTM_Zone_${utm.zone}${utm.hemisphere}",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${falseNorthing}],PARAMETER["Central_Meridian",${cm.toFixed(1)}],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]\n`;
}

/**
 * Build a clean ASCII DXF (AC1015 / R2000) written directly in UTM metric coordinates
 * (EPSG:326xx / 327xx) with $INSUNITS = 6 (Meters) for direct AutoCAD / Civil 3D / QGIS import.
 */
export function buildGeorefDxf(
  entities: TransformedEntity[],
  solution: GeorefSolution,
): string {
  const utm = detectUtmZone(solution.origin);
  const projected = entities.map((e) => ({
    ...e,
    utmPts: e.coords.map((c) => {
      const u = latLngToUtm(c, utm);
      return { x: u.easting, y: u.northing };
    }),
  }));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of projected) {
    for (const p of e.utmPts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }

  const lines: string[] = [
    '999',
    `Georeferenced by CADAnchor | CRS: EPSG:${utm.epsg} (WGS84 UTM ${utm.zone}${utm.hemisphere}) | RMSE: ${solution.rmseMeters.toFixed(3)} m`,
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '6',
    '9', '$EXTMIN', '10', minX.toFixed(4), '20', minY.toFixed(4), '30', '0.0',
    '9', '$EXTMAX', '10', maxX.toFixed(4), '20', maxY.toFixed(4), '30', '0.0',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  for (const e of projected) {
    if (e.utmPts.length === 0) continue;
    const layer = (e.layer || '0').replace(/[\r\n]/g, ' ');
    if (e.kind === 'POINT' || (e.utmPts.length === 1 && e.kind !== 'TEXT')) {
      const p = e.utmPts[0];
      lines.push('0', 'POINT', '8', layer, '10', p.x.toFixed(4), '20', p.y.toFixed(4), '30', '0.0');
    } else if (e.kind === 'TEXT') {
      const p = e.utmPts[0];
      const txt = (e.text || '').replace(/[\r\n]/g, ' ');
      lines.push(
        '0', 'TEXT', '8', layer,
        '10', p.x.toFixed(4), '20', p.y.toFixed(4), '30', '0.0',
        '40', '2.5',
        '1', txt,
      );
    } else if (e.utmPts.length === 2 && !e.closed) {
      const [p1, p2] = e.utmPts;
      lines.push(
        '0', 'LINE', '8', layer,
        '10', p1.x.toFixed(4), '20', p1.y.toFixed(4), '30', '0.0',
        '11', p2.x.toFixed(4), '21', p2.y.toFixed(4), '31', '0.0',
      );
    } else {
      lines.push(
        '0', 'LWPOLYLINE', '8', layer,
        '90', String(e.utmPts.length),
        '70', e.closed ? '1' : '0',
      );
      for (const p of e.utmPts) {
        lines.push('10', p.x.toFixed(4), '20', p.y.toFixed(4));
      }
    }
  }

  lines.push('0', 'ENDSEC', '0', 'EOF', '');
  return lines.join('\n');
}

export function buildGcpCsv(gcps: GroundControlPoint[]): string {
  const header = 'label,cad_x,cad_y,lat,lng,enabled';
  const rows = gcps.map((g) => {
    const safeLabel = g.label.includes(',') ? `"${g.label.replace(/"/g, '""')}"` : g.label;
    return `${safeLabel},${g.cad.x.toFixed(4)},${g.cad.y.toFixed(4)},${g.map.lat.toFixed(7)},${g.map.lng.toFixed(7)},${g.enabled}`;
  });
  return `${[header, ...rows].join('\n')}\n`;
}

export function parseGcpCsv(raw: string): GroundControlPoint[] {
  const lines = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: GroundControlPoint[] = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    if (parts.length < 5) continue;
    const cadX = Number.parseFloat(parts[1]);
    const cadY = Number.parseFloat(parts[2]);
    const lat = Number.parseFloat(parts[3]);
    const lng = Number.parseFloat(parts[4]);
    if (!Number.isFinite(cadX) || !Number.isFinite(cadY) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    const enabled = parts[5] !== undefined ? parts[5].toLowerCase() !== 'false' : true;
    out.push({
      id: `gcp_csv_${Date.now()}_${i}`,
      label: parts[0] || `P${out.length + 1}`,
      cad: { x: cadX, y: cadY },
      map: { lat, lng },
      enabled,
    });
  }
  return out;
}

export function buildAuditReportJson(
  sourceFileName: string,
  gcps: GroundControlPoint[],
  solution: GeorefSolution,
): string {
  const utm = detectUtmZone(solution.origin);
  return JSON.stringify(
    {
      tool: 'CADAnchor',
      sourceFileName,
      model: solution.model,
      recommendedUtmZone: `EPSG:${utm.epsg} (UTM ${utm.zone}${utm.hemisphere})`,
      originWgs84: solution.origin,
      metrics: {
        activeGcpCount: solution.activeGcpCount,
        rmseMeters: Number(solution.rmseMeters.toFixed(4)),
        maxResidualMeters: Number(solution.maxResidualMeters.toFixed(4)),
        scaleMetersPerUnit: Number(solution.scaleMetersPerUnit.toFixed(6)),
        scaleX: Number(solution.scaleX.toFixed(6)),
        scaleY: Number(solution.scaleY.toFixed(6)),
        rotationDeg: Number(solution.rotationDeg.toFixed(4)),
        shearDeg: Number(solution.shearDeg.toFixed(4)),
        inferredUnit: solution.inferredUnit,
      },
      localEnuAffineMatrix: solution.matrix,
      webMercatorWorldFile: computeWebMercatorWorldFile(solution),
      warnings: solution.warnings,
      groundControlPoints: gcps.map((g) => {
        const res = solution.residuals.find((r) => r.id === g.id);
        return {
          label: g.label,
          enabled: g.enabled,
          cad: g.cad,
          wgs84: g.map,
          residualMeters: res ? Number(res.radialErrorM.toFixed(4)) : null,
        };
      }),
    },
    null,
    2,
  );
}

export function downloadTextFile(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
