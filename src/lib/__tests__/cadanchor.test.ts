import { describe, expect, it } from 'vitest';
import { parseDxfString } from '../dxfParser';
import {
  buildAuditReportJson,
  buildGcpCsv,
  buildGeoJson,
  buildGeorefDxf,
  buildKml,
  buildPrjUtm,
  buildPrjWebMercator,
  buildPrjWgs84,
  buildUtmWorldFile,
  buildWorldFile,
  parseGcpCsv,
} from '../exporters';
import {
  computeUtmWorldFile,
  computeWebMercatorWorldFile,
  detectUtmZone,
  inferCadUnitFromScale,
  latLngToLocalMeters,
  latLngToUtm,
  latLngToWebMercator,
  localMetersToLatLng,
  solveGeoreference,
  transformCadPoint,
  transformEntities,
} from '../georefMath';
import { SAMPLE_DATASETS } from '../sampleDxf';
import type { GroundControlPoint } from '../../types/cad';

describe('dxfParser', () => {
  it('parses built-in campus sample with layers, units, and local grid detection', () => {
    const sample = SAMPLE_DATASETS[0];
    const parsed = parseDxfString(sample.dxfContent, sample.fileName);

    expect(parsed.entities.length).toBeGreaterThanOrEqual(14);
    expect(parsed.layers).toContain('BUILDINGS');
    expect(parsed.layers).toContain('PARCEL_BOUNDARY');
    expect(parsed.layers).toContain('CONTROL_MONUMENTS');
    expect(parsed.insunits).toBe(6);
    expect(parsed.insunitsLabel).toBe('Meters');
    expect(parsed.looksLocalGrid).toBe(true);
    expect(parsed.bounds.minX).toBeLessThanOrEqual(0);
    expect(parsed.bounds.maxX).toBeGreaterThanOrEqual(140);
  });

  it('expands BLOCKS via INSERT with translation, scale, and 90-degree rotation', () => {
    const dxf = [
      '0', 'SECTION', '2', 'BLOCKS',
      '0', 'BLOCK', '2', 'BOX', '10', '0', '20', '0',
      '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '10', '21', '0',
      '0', 'ENDBLK',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'INSERT', '8', 'SITE', '2', 'BOX', '10', '100', '20', '50', '41', '2', '42', '2', '50', '90',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const parsed = parseDxfString(dxf, 'block_test.dxf');
    expect(parsed.entities).toHaveLength(1);
    expect(parsed.entities[0].layer).toBe('SITE');
    expect(parsed.entities[0].points[0].x).toBeCloseTo(100, 4);
    expect(parsed.entities[0].points[0].y).toBeCloseTo(50, 4);
    // (10, 0) scaled by 2 -> (20, 0), rotated +90 deg -> (0, 20), translated by (100, 50) -> (100, 70)
    expect(parsed.entities[0].points[1].x).toBeCloseTo(100, 4);
    expect(parsed.entities[0].points[1].y).toBeCloseTo(70, 4);
  });

  it('parses classic POLYLINE/VERTEX/SEQEND, ARC, and bulge LWPOLYLINE', () => {
    const dxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'POLYLINE', '8', 'OLD', '70', '1',
      '0', 'VERTEX', '10', '0', '20', '0',
      '0', 'VERTEX', '10', '10', '20', '0',
      '0', 'VERTEX', '10', '10', '20', '10',
      '0', 'SEQEND',
      '0', 'ARC', '8', 'CURVES', '10', '5', '20', '5', '40', '4', '50', '0', '51', '180',
      '0', 'LWPOLYLINE', '8', 'BULGE', '70', '0', '10', '0', '20', '0', '42', '1', '10', '10', '20', '0',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const parsed = parseDxfString(dxf, 'curves.dxf');
    expect(parsed.entities).toHaveLength(3);
    expect(parsed.entities[0].closed).toBe(true);
    expect(parsed.entities[1].points.length).toBeGreaterThan(6);
    expect(parsed.entities[2].points.length).toBeGreaterThan(4);
  });

  it('parses ELLIPSE and SPLINE entities into smooth polylines', () => {
    const dxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'ELLIPSE', '8', 'ROADS', '10', '50', '20', '50', '11', '20', '21', '0', '40', '0.5', '41', '0', '42', '6.283185',
      '0', 'SPLINE', '8', 'CONTOUR', '70', '0', '11', '0', '21', '0', '11', '10', '21', '15', '11', '25', '21', '5',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');
    const parsed = parseDxfString(dxf, 'curves_p0.dxf');
    expect(parsed.entities).toHaveLength(2);
    expect(parsed.entities[0].kind).toBe('ELLIPSE');
    expect(parsed.entities[0].closed).toBe(true);
    expect(parsed.entities[0].points.length).toBeGreaterThan(20);
    expect(parsed.entities[1].kind).toBe('SPLINE');
    expect(parsed.entities[1].points.length).toBeGreaterThan(8);
  });

  it('rejects AutoCAD Binary DXF cleanly', () => {
    expect(() => parseDxfString('AutoCAD Binary DXF\r\n\x1a\x00')).toThrow(/Binary DXF/i);
  });
});

describe('georefMath', () => {
  it('round-trips WGS84 <-> local tangent metric plane to sub-millimeter precision', () => {
    const origin = { lat: 20.1485, lng: 85.6715 };
    const pt = { lat: 20.1502, lng: 85.6731 };
    const enu = latLngToLocalMeters(pt, origin);
    const back = localMetersToLatLng(enu, origin);
    expect(back.lat).toBeCloseTo(pt.lat, 9);
    expect(back.lng).toBeCloseTo(pt.lng, 9);
  });

  it('recovers exact rotation, uniform scale, and sub-centimeter RMSE for Helmert 4-param fit', () => {
    const origin = { lat: 20.1485, lng: 85.6715 };
    const trueScale = 1.0; // meters
    const trueRotDeg = 32.5;
    const rad = (trueRotDeg * Math.PI) / 180;
    const cadPts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ];
    const gcps: GroundControlPoint[] = cadPts.map((p, idx) => {
      const E = trueScale * (p.x * Math.cos(rad) - p.y * Math.sin(rad)) + 12.5;
      const N = trueScale * (p.x * Math.sin(rad) + p.y * Math.cos(rad)) - 8.2;
      return {
        id: `p${idx}`,
        label: `P${idx + 1}`,
        cad: p,
        map: localMetersToLatLng({ x: E, y: N }, origin),
        enabled: true,
      };
    });

    const sol = solveGeoreference(gcps, 'helmert');
    expect(sol).not.toBeNull();
    expect(sol!.rmseMeters).toBeLessThan(0.005);
    expect(sol!.rotationDeg).toBeCloseTo(trueRotDeg, 2);
    expect(sol!.scaleMetersPerUnit).toBeCloseTo(1.0, 3);
    expect(sol!.inferredUnit).toContain('Meters');
  });

  it('automatically recovers feet-to-meters scale from the imperial survey sample', () => {
    const sample = SAMPLE_DATASETS[1];
    const sol = solveGeoreference(sample.demoGcps, 'helmert');
    expect(sol).not.toBeNull();
    expect(sol!.scaleMetersPerUnit).toBeCloseTo(0.3048, 2);
    expect(sol!.inferredUnit).toContain('Feet');
    expect(sol!.rmseMeters).toBeLessThan(0.5);
  });

  it('solves 6-parameter Affine transform with differential X/Y scaling and returns null for collinear points', () => {
    const origin = { lat: 37.7749, lng: -122.4194 };
    const cadPts = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 0, y: 50 },
      { x: 50, y: 50 },
    ];
    const gcps: GroundControlPoint[] = cadPts.map((p, idx) => ({
      id: `a${idx}`,
      label: `A${idx}`,
      cad: p,
      map: localMetersToLatLng({ x: 1.0 * p.x, y: 1.2 * p.y }, origin),
      enabled: true,
    }));

    const sol = solveGeoreference(gcps, 'affine');
    expect(sol).not.toBeNull();
    expect(sol!.scaleX).toBeCloseTo(1.0, 3);
    expect(sol!.scaleY).toBeCloseTo(1.2, 3);
    expect(sol!.rmseMeters).toBeLessThan(0.005);

    // Collinear CAD points -> singular matrix -> null
    const collinear: GroundControlPoint[] = [0, 10, 20].map((v, i) => ({
      id: `c${i}`,
      label: `C${i}`,
      cad: { x: v, y: v },
      map: localMetersToLatLng({ x: v, y: v }, origin),
      enabled: true,
    }));
    expect(solveGeoreference(collinear, 'affine')).toBeNull();
  });

  it('generates Web Mercator .wld matrix consistent with transformed CAD vertices', () => {
    const sample = SAMPLE_DATASETS[0];
    const sol = solveGeoreference(sample.demoGcps, 'helmert')!;
    const w = computeWebMercatorWorldFile(sol);

    const testCad = { x: 82, y: 46 };
    const expectedMerc = latLngToWebMercator(transformCadPoint(testCad, sol));
    const viaWldX = w.A * testCad.x + w.B * testCad.y + w.C;
    const viaWldY = w.D * testCad.x + w.E * testCad.y + w.F;

    expect(viaWldX).toBeCloseTo(expectedMerc.x, 2);
    expect(viaWldY).toBeCloseTo(expectedMerc.y, 2);
    expect(detectUtmZone(sol.origin)).toEqual({ zone: 45, hemisphere: 'N', epsg: 32645 });
    expect(inferCadUnitFromScale(0.001)).toContain('Millimeters');
  });
});

describe('exporters', () => {
  it('builds valid GeoJSON, XML-escaped KML, 6-line .wld, .prj, and audit JSON', () => {
    const sample = SAMPLE_DATASETS[0];
    const parsed = parseDxfString(sample.dxfContent, sample.fileName);
    const sol = solveGeoreference(sample.demoGcps, 'helmert')!;
    const transformed = transformEntities(parsed.entities, sol);

    const geojson = JSON.parse(buildGeoJson(transformed, sol, parsed.fileName));
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features.length).toBe(transformed.length);
    expect(geojson.metadata.crs).toBe('EPSG:4326');

    const kml = buildKml(transformed, sol, 'site & <plot>.dxf');
    expect(kml).toContain('xmlns="http://www.opengis.net/kml/2.2"');
    expect(kml).toContain('site &amp; &lt;plot&gt;');

    const wldLines = buildWorldFile(sol).trim().split('\n');
    expect(wldLines).toHaveLength(6);

    expect(buildPrjWgs84()).toContain('GCS_WGS_1984');
    expect(buildPrjWebMercator()).toContain('WGS_1984_Web_Mercator_Auxiliary_Sphere');

    const audit = JSON.parse(buildAuditReportJson(parsed.fileName, sample.demoGcps, sol));
    expect(audit.recommendedUtmZone).toContain('EPSG:32645');
    expect(audit.groundControlPoints).toHaveLength(3);

    // P0: Georeferenced UTM DXF export round-trips cleanly through parseDxfString
    const utm = latLngToUtm(sol.origin);
    expect(utm.epsg).toBe(32645);
    expect(utm.easting).toBeGreaterThan(300000);
    expect(utm.northing).toBeGreaterThan(2000000);

    const georefDxf = buildGeorefDxf(transformed, sol);
    expect(georefDxf).toContain('$INSUNITS\n70\n6');
    const reparsed = parseDxfString(georefDxf, 'out_utm.dxf');
    expect(reparsed.entities.length).toBe(transformed.length);
    expect(reparsed.looksLocalGrid).toBe(false);

    expect(buildPrjUtm({ zone: 45, hemisphere: 'N', epsg: 32645 })).toContain('WGS_1984_UTM_Zone_45N');

    // P1: Auto-UTM .wld matrix matches exact UTM projection without Web Mercator scale distortion
    const utmWld = computeUtmWorldFile(sol);
    const samplePt = { x: 82, y: 46 };
    const expectedUtm = latLngToUtm(transformCadPoint(samplePt, sol), { zone: utmWld.zone, hemisphere: utmWld.hemisphere });
    expect(utmWld.A * samplePt.x + utmWld.B * samplePt.y + utmWld.C).toBeCloseTo(expectedUtm.easting, 2);
    expect(utmWld.D * samplePt.x + utmWld.E * samplePt.y + utmWld.F).toBeCloseTo(expectedUtm.northing, 2);
    expect(buildUtmWorldFile(sol).trim().split('\n')).toHaveLength(6);

    // P0: GCP CSV export & import round-trip
    const csv = buildGcpCsv(sample.demoGcps);
    const loadedGcps = parseGcpCsv(csv);
    expect(loadedGcps).toHaveLength(sample.demoGcps.length);
    expect(loadedGcps[0].map.lat).toBeCloseTo(sample.demoGcps[0].map.lat, 5);
  });
});
