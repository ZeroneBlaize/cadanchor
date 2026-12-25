import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, ShieldCheck } from 'lucide-react';
import {
  buildAuditReportJson,
  buildGeoJson,
  buildGeorefDxf,
  buildKml,
  buildPrjUtm,
  buildPrjWebMercator,
  buildPrjWgs84,
  buildUtmWorldFile,
  buildWorldFile,
  downloadTextFile,
} from '../lib/exporters';
import { detectUtmZone } from '../lib/georefMath';
import type { GeorefSolution, GroundControlPoint, ParsedDxf, TransformedEntity } from '../types/cad';

interface ExportViewProps {
  dxf: ParsedDxf | null;
  visibleLayers: Set<string>;
  onToggleLayer: (layer: string) => void;
  onSetAllLayers: (checked: boolean) => void;
  gcps: GroundControlPoint[];
  solution: GeorefSolution | null;
  transformedEntities: TransformedEntity[];
}

type FormatTab = 'dxf' | 'geojson' | 'kml' | 'wldUtm' | 'wld' | 'prj' | 'audit';

export function ExportView({
  dxf,
  visibleLayers,
  onToggleLayer,
  onSetAllLayers,
  gcps,
  solution,
  transformedEntities,
}: ExportViewProps) {
  const [format, setFormat] = useState<FormatTab>('dxf');
  const [copied, setCopied] = useState(false);

  const baseName = useMemo(() => (dxf ? dxf.fileName.replace(/\.dxf$/i, '') : 'drawing'), [dxf]);

  const outputs = useMemo(() => {
    if (!dxf || !solution) return null;
    const utmZone = detectUtmZone(solution.origin);
    return {
      dxf: {
        label: `Georef DXF (UTM ${utmZone.zone}${utmZone.hemisphere})`,
        fileName: `${baseName}_utm${utmZone.zone}${utmZone.hemisphere}.dxf`,
        mime: 'application/dxf;charset=utf-8',
        content: buildGeorefDxf(transformedEntities, solution),
      },
      geojson: {
        label: 'GeoJSON (WGS84)',
        fileName: `${baseName}_georef.geojson`,
        mime: 'application/geo+json;charset=utf-8',
        content: buildGeoJson(transformedEntities, solution, dxf.fileName),
      },
      kml: {
        label: 'Google Earth KML',
        fileName: `${baseName}_georef.kml`,
        mime: 'application/vnd.google-earth.kml+xml;charset=utf-8',
        content: buildKml(transformedEntities, solution, dxf.fileName),
      },
      wldUtm: {
        label: `UTM .wld (EPSG:${utmZone.epsg})`,
        fileName: `${baseName}_utm${utmZone.zone}${utmZone.hemisphere}.wld`,
        mime: 'text/plain;charset=utf-8',
        content: buildUtmWorldFile(solution),
      },
      wld: {
        label: 'Web Mercator .wld',
        fileName: `${baseName}_3857.wld`,
        mime: 'text/plain;charset=utf-8',
        content: buildWorldFile(solution),
      },
      prj: {
        label: 'Projection (.prj)',
        fileName: `${baseName}_utm${utmZone.zone}${utmZone.hemisphere}.prj`,
        mime: 'text/plain;charset=utf-8',
        content: buildPrjUtm(utmZone),
        wgs84Prj: buildPrjWgs84(),
        mercatorPrj: buildPrjWebMercator(),
      },
      audit: {
        label: 'Audit Report (.json)',
        fileName: `${baseName}_audit.json`,
        mime: 'application/json;charset=utf-8',
        content: buildAuditReportJson(dxf.fileName, gcps, solution),
      },
    };
  }, [dxf, solution, transformedEntities, baseName, gcps]);

  if (!dxf || !solution || !outputs) {
    return (
      <div className="page-container">
        <div className="card empty-card">
          <FileCode2 size={28} strokeWidth={1.5} />
          <h2>No solved transform yet</h2>
          <p>
            Load a <code>.dxf</code> drawing in the Workspace and pair at least <strong>2 Ground Control Points</strong>{' '}
            (Helmert) or <strong>3 GCPs</strong> (Affine) to unlock GeoJSON, KML, QGIS World File, and PRJ exports.
          </p>
        </div>
      </div>
    );
  }

  const activeOutput = outputs[format];
  const utm = detectUtmZone(solution.origin);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeOutput.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="page-container">
      <div className="export-header">
        <div>
          <h1>Export Georeferenced Outputs</h1>
          <p className="muted-text">
            {dxf.fileName} · {transformedEntities.length} transformed entities across {visibleLayers.size} active layers
          </p>
        </div>
        <div className="badge-row">
          <span className="metric-chip">
            <ShieldCheck size={14} /> RMSE {solution.rmseMeters.toFixed(3)} m
          </span>
          <span className="metric-chip">UTM {utm.zone}{utm.hemisphere} (EPSG:{utm.epsg})</span>
        </div>
      </div>

      <div className="metrics-grid">
        <div className="stat-card">
          <span className="stat-label">Model</span>
          <strong>{solution.model === 'helmert' ? 'Helmert (4-param)' : 'Affine (6-param)'}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Scale</span>
          <strong>{solution.scaleMetersPerUnit.toFixed(5)} m/unit</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Rotation</span>
          <strong>{solution.rotationDeg.toFixed(2)}°</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Inferred Unit</span>
          <strong>{solution.inferredUnit}</strong>
        </div>
      </div>

      <div className="export-layout">
        <div className="card export-sidebar">
          <div className="layer-head-row">
            <h3>Included CAD Layers</h3>
            <div className="layer-quick-btns">
              <button type="button" className="btn tiny" onClick={() => onSetAllLayers(true)}>
                All
              </button>
              <button type="button" className="btn tiny" onClick={() => onSetAllLayers(false)}>
                None
              </button>
            </div>
          </div>
          <div className="layer-checks">
            {dxf.layers.map((layer) => (
              <label key={layer} className="check-row">
                <input
                  type="checkbox"
                  checked={visibleLayers.has(layer)}
                  onChange={() => onToggleLayer(layer)}
                />
                <span>{layer}</span>
              </label>
            ))}
          </div>

          <h3>One-Click Downloads</h3>
          <div className="download-stack">
            <button
              type="button"
              className="btn primary"
              onClick={() => downloadTextFile(outputs.dxf.content, outputs.dxf.fileName, outputs.dxf.mime)}
            >
              <Download size={14} /> Download Georef DXF (UTM)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.wldUtm.content, outputs.wldUtm.fileName, outputs.wldUtm.mime)}
            >
              <Download size={14} /> Download UTM .wld (EPSG:{utm.epsg})
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.prj.content, outputs.prj.fileName, outputs.prj.mime)}
            >
              <Download size={14} /> Download UTM .prj (EPSG:{utm.epsg})
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.geojson.content, outputs.geojson.fileName, outputs.geojson.mime)}
            >
              <Download size={14} /> Download GeoJSON (.geojson)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.kml.content, outputs.kml.fileName, outputs.kml.mime)}
            >
              <Download size={14} /> Download KML (.kml)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.wld.content, outputs.wld.fileName, outputs.wld.mime)}
            >
              <Download size={14} /> Download QGIS World File (.wld)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.prj.mercatorPrj, `${baseName}_3857.prj`, outputs.prj.mime)}
            >
              <Download size={14} /> Download EPSG:3857 .prj (for .wld)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => downloadTextFile(outputs.audit.content, outputs.audit.fileName, outputs.audit.mime)}
            >
              <Download size={14} /> Download Audit JSON
            </button>
          </div>
        </div>

        <div className="card preview-panel">
          <div className="preview-toolbar">
            <div className="segmented-mini" role="tablist" aria-label="Export preview format">
              {(Object.keys(outputs) as FormatTab[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={format === k}
                  className={format === k ? 'active' : ''}
                  onClick={() => setFormat(k)}
                >
                  {outputs[k].label}
                </button>
              ))}
            </div>

            <div className="preview-actions">
              <button type="button" className="btn small" onClick={handleCopy}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                className="btn small primary"
                onClick={() =>
                  downloadTextFile(activeOutput.content, activeOutput.fileName, activeOutput.mime)
                }
              >
                <Download size={13} /> Save
              </button>
            </div>
          </div>

          <pre className="code-preview">
            <code>
              {activeOutput.content.length > 18000
                ? `${activeOutput.content.slice(0, 18000)}\n\n... (${activeOutput.content.length.toLocaleString()} bytes total — use Download to save full file)`
                : activeOutput.content}
            </code>
          </pre>
        </div>
      </div>
    </div>
  );
}
