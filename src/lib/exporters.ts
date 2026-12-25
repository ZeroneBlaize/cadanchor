import type { GeorefSolution, GroundControlPoint, TransformedEntity } from '../types/cad';
import { computeWebMercatorWorldFile, detectUtmZone } from './georefMath';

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

export function buildPrjWgs84(): string {
  return 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]\n';
}

export function buildPrjWebMercator(): string {
  return 'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]\n';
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
