import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Compass,
  Download,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CadCanvas } from './components/CadCanvas';
import { ExportView } from './components/ExportView';
import { MapPane } from './components/MapPane';
import { SettingsView } from './components/SettingsView';
import { parseDxfString } from './lib/dxfParser';
import { buildGcpCsv, downloadTextFile, parseGcpCsv } from './lib/exporters';
import { solveGeoreference, transformEntities } from './lib/georefMath';
import { SAMPLE_DATASETS, type SampleDataset } from './lib/sampleDxf';
import type {
  AppSettings,
  GroundControlPoint,
  LatLng,
  ParsedDxf,
  Point2D,
  TransformModel,
} from './types/cad';

type ActiveTab = 'workspace' | 'export' | 'settings';
type MobilePane = 'cad' | 'map' | 'gcps';

const SETTINGS_KEY = 'cadanchor_settings_v1';

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        basemap: parsed.basemap || 'positron',
        snapEnabled: parsed.snapEnabled ?? true,
        snapRadiusPx: parsed.snapRadiusPx ?? 14,
        overlayOpacity: parsed.overlayOpacity ?? 0.9,
      };
    }
  } catch {
    // ignore storage failures
  }
  return {
    theme: 'light',
    basemap: 'positron',
    snapEnabled: true,
    snapRadiusPx: 14,
    overlayOpacity: 0.9,
  };
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [activeTab, setActiveTab] = useState<ActiveTab>('workspace');
  const [mobilePane, setMobilePane] = useState<MobilePane>('cad');

  // Start loaded with the sample local-meter campus DXF + demo GCPs so first-time users see a live solved overlay immediately
  const initialSample = SAMPLE_DATASETS[0];
  const [dxf, setDxf] = useState<ParsedDxf | null>(() =>
    parseDxfString(initialSample.dxfContent, initialSample.fileName),
  );
  const [visibleLayers, setVisibleLayers] = useState<Set<string>>(() => {
    const parsed = parseDxfString(initialSample.dxfContent, initialSample.fileName);
    return new Set(parsed.layers);
  });
  const [gcps, setGcps] = useState<GroundControlPoint[]>(() => initialSample.demoGcps);
  const [model, setModel] = useState<TransformModel>('helmert');

  const [pickMode, setPickMode] = useState<'cad' | 'map' | 'idle'>('idle');
  const [pendingCadPoint, setPendingCadPoint] = useState<Point2D | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gcpCsvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const solution = useMemo(() => solveGeoreference(gcps, model), [gcps, model]);

  const transformedEntities = useMemo(() => {
    if (!dxf || !solution) return [];
    return transformEntities(dxf.entities, solution, visibleLayers);
  }, [dxf, solution, visibleLayers]);

  const handleLoadDxfText = (text: string, fileName: string, presetGcps: GroundControlPoint[] = []) => {
    try {
      const parsed = parseDxfString(text, fileName);
      setDxf(parsed);
      setVisibleLayers(new Set(parsed.layers));
      setGcps(presetGcps);
      setPendingCadPoint(null);
      setPickMode(presetGcps.length === 0 ? 'cad' : 'idle');
      setErrorMsg(null);
      setActiveTab('workspace');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse DXF file.');
    }
  };

  const handleFileSelected = async (file: File) => {
    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('DXF exceeds 25 MB browser limit.');
      return;
    }
    const text = await file.text();
    handleLoadDxfText(text, file.name, []);
  };

  const handleLoadSample = (sample: SampleDataset, withDemoGcps: boolean) => {
    handleLoadDxfText(sample.dxfContent, sample.fileName, withDemoGcps ? sample.demoGcps : []);
  };

  const handleToggleLayer = (layer: string) => {
    setVisibleLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
  };

  const handleSetAllLayers = (checked: boolean) => {
    if (!dxf) return;
    setVisibleLayers(checked ? new Set(dxf.layers) : new Set());
  };

  const handleEditGcpCoord = (
    id: string,
    field: 'cadX' | 'cadY' | 'lat' | 'lng',
    raw: string,
  ) => {
    const val = Number.parseFloat(raw);
    if (!Number.isFinite(val)) return;
    setGcps((prev) =>
      prev.map((g) => {
        if (g.id !== id) return g;
        if (field === 'cadX') return { ...g, cad: { ...g.cad, x: val } };
        if (field === 'cadY') return { ...g, cad: { ...g.cad, y: val } };
        if (field === 'lat' && val >= -90 && val <= 90) return { ...g, map: { ...g.map, lat: val } };
        if (field === 'lng' && val >= -180 && val <= 180) return { ...g, map: { ...g.map, lng: val } };
        return g;
      }),
    );
  };

  const handleImportGcpCsv = async (file: File) => {
    const text = await file.text();
    const parsed = parseGcpCsv(text);
    if (parsed.length === 0) {
      setErrorMsg('No valid GCP rows found. Expected CSV: label,cad_x,cad_y,lat,lng');
      return;
    }
    setGcps(parsed);
    setPickMode('idle');
    setErrorMsg(null);
  };

  const handleStartAddGcp = () => {
    setPendingCadPoint(null);
    setPickMode('cad');
    setMobilePane('cad');
  };

  const handlePickCadPoint = (pt: Point2D) => {
    setPendingCadPoint(pt);
    setPickMode('map');
    setMobilePane('map');
  };

  const handlePickMapPoint = (pt: LatLng) => {
    if (!pendingCadPoint) return;
    const nextNum = gcps.length + 1;
    const newGcp: GroundControlPoint = {
      id: `gcp_${Date.now()}_${nextNum}`,
      label: `P${nextNum}`,
      cad: pendingCadPoint,
      map: pt,
      enabled: true,
    };
    setGcps((prev) => [...prev, newGcp]);
    setPendingCadPoint(null);
    setPickMode('idle');
  };

  const handleMoveGcpMapPoint = (id: string, pt: LatLng) => {
    setGcps((prev) => prev.map((g) => (g.id === id ? { ...g, map: pt } : g)));
  };

  const handleToggleGcp = (id: string) => {
    setGcps((prev) => prev.map((g) => (g.id === id ? { ...g, enabled: !g.enabled } : g)));
  };

  const handleDeleteGcp = (id: string) => {
    setGcps((prev) => prev.filter((g) => g.id !== id));
  };

  const activeCount = gcps.filter((g) => g.enabled).length;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Compass size={16} />
          </div>
          <span className="brand-name">CADAnchor</span>
          {dxf && <span className="file-pill" title={dxf.fileName}>{dxf.fileName}</span>}
        </div>

        <nav className="main-nav" aria-label="Primary navigation">
          <button
            type="button"
            className={activeTab === 'workspace' ? 'active' : ''}
            onClick={() => setActiveTab('workspace')}
          >
            Workspace
          </button>
          <button
            type="button"
            className={activeTab === 'export' ? 'active' : ''}
            onClick={() => setActiveTab('export')}
          >
            <Download size={14} /> Export
          </button>
          <button
            type="button"
            className={activeTab === 'settings' ? 'active' : ''}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={14} /> Settings
          </button>
        </nav>

        <div className="topbar-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".dxf"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileSelected(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn small open-dxf-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Open local .dxf file"
            aria-label="Open local .dxf file"
          >
            <Upload size={14} /> <span className="hide-xs">Open .dxf</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              const nextTheme = settings.theme === 'light' ? 'dark' : 'light';
              const nextBasemap =
                nextTheme === 'dark' && settings.basemap === 'positron'
                  ? 'dark'
                  : nextTheme === 'light' && settings.basemap === 'dark'
                    ? 'positron'
                    : settings.basemap;
              updateSettings({ theme: nextTheme, basemap: nextBasemap });
            }}
            title="Toggle theme"
            aria-label="Toggle light and dark theme"
          >
            {settings.theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="alert-banner" role="alert">
          <AlertTriangle size={15} />
          <span>{errorMsg}</span>
          <button type="button" className="icon-btn" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X size={14} />
          </button>
        </div>
      )}

      {activeTab === 'workspace' && (
        <main className="workspace-main">
          <div className="workflow-bar">
            <div className="workflow-left">
              {pickMode === 'idle' ? (
                <button type="button" className="btn small primary" onClick={handleStartAddGcp}>
                  <Plus size={14} /> Add Control Point
                </button>
              ) : (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setPickMode('idle');
                    setPendingCadPoint(null);
                  }}
                >
                  <X size={14} /> Cancel Pin
                </button>
              )}

              <div className="step-status" role="status">
                {pickMode === 'cad' && (
                  <span>
                    <strong>Step 1 of 2:</strong> Click a corner or monument in the CAD drawing.
                  </span>
                )}
                {pickMode === 'map' && (
                  <span>
                    <strong>Step 2 of 2:</strong> Click the matching real-world location on the map.
                  </span>
                )}
                {pickMode === 'idle' && solution && (
                  <span>
                    Solved · <strong>RMSE {solution.rmseMeters.toFixed(2)} m</strong> · Rot{' '}
                    {solution.rotationDeg.toFixed(1)}° · {solution.inferredUnit}
                  </span>
                )}
                {pickMode === 'idle' && !solution && (
                  <span>
                    Add at least <strong>{model === 'affine' ? 3 : 2}</strong> control points to georeference.
                  </span>
                )}
              </div>
            </div>

            <div className="workflow-right">
              <div className="segmented-mini" role="group" aria-label="Transform model">
                <button
                  type="button"
                  className={model === 'helmert' ? 'active' : ''}
                  onClick={() => setModel('helmert')}
                  title="4-parameter similarity transform (uniform scale + rotation, 2+ GCPs)"
                >
                  Helmert (2+)
                </button>
                <button
                  type="button"
                  className={model === 'affine' ? 'active' : ''}
                  onClick={() => setModel('affine')}
                  title="6-parameter affine transform (independent X/Y scale + shear, 3+ GCPs)"
                >
                  Affine (3+)
                </button>
              </div>

              <button
                type="button"
                className="btn small"
                onClick={() => handleLoadSample(SAMPLE_DATASETS[1], true)}
                title="Load feet-unit survey sample"
              >
                <Sparkles size={13} /> Feet Sample
              </button>
            </div>
          </div>

          <div className="mobile-pane-tabs" role="tablist" aria-label="Mobile workspace panes">
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'cad'}
              className={mobilePane === 'cad' ? 'active' : ''}
              onClick={() => setMobilePane('cad')}
            >
              1. CAD Space
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'map'}
              className={mobilePane === 'map' ? 'active' : ''}
              onClick={() => setMobilePane('map')}
            >
              2. World Map
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'gcps'}
              className={mobilePane === 'gcps' ? 'active' : ''}
              onClick={() => setMobilePane('gcps')}
            >
              GCPs ({activeCount})
            </button>
          </div>

          <div className={`split-workspace mobile-show-${mobilePane}`}>
            <CadCanvas
              dxf={dxf}
              visibleLayers={visibleLayers}
              onToggleLayer={handleToggleLayer}
              gcps={gcps}
              pendingCadPoint={pendingCadPoint}
              pickMode={pickMode}
              snapEnabled={settings.snapEnabled}
              snapRadiusPx={settings.snapRadiusPx}
              theme={settings.theme}
              onPickCadPoint={handlePickCadPoint}
              onDropFile={(f) => void handleFileSelected(f)}
            />

            <MapPane
              basemap={settings.basemap}
              onChangeBasemap={(basemap) => updateSettings({ basemap })}
              gcps={gcps}
              transformedEntities={transformedEntities}
              pickMode={pickMode}
              overlayOpacity={settings.overlayOpacity}
              onChangeOverlayOpacity={(overlayOpacity) => updateSettings({ overlayOpacity })}
              onPickMapPoint={handlePickMapPoint}
              onMoveGcpMapPoint={handleMoveGcpMapPoint}
            />
          </div>

          <section className={`gcp-dock mobile-dock-${mobilePane}`} aria-label="Ground Control Points">
            <div className="gcp-dock-head">
              <div className="gcp-dock-title">
                <strong>Ground Control Points ({activeCount}/{gcps.length} active)</strong>
                <span className="muted-text">Drag map pins or type exact surveyed coordinates.</span>
              </div>
              <div className="gcp-dock-actions">
                <input
                  ref={gcpCsvInputRef}
                  type="file"
                  accept=".csv,.txt"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportGcpCsv(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => gcpCsvInputRef.current?.click()}
                >
                  Import CSV
                </button>
                {gcps.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() =>
                        downloadTextFile(
                          buildGcpCsv(gcps),
                          `${(dxf?.fileName || 'drawing').replace(/\.dxf$/i, '')}_gcps.csv`,
                          'text/csv;charset=utf-8',
                        )
                      }
                    >
                      Export CSV
                    </button>
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() => {
                        setGcps([]);
                        setPendingCadPoint(null);
                        setPickMode('cad');
                      }}
                    >
                      Clear All
                    </button>
                  </>
                )}
              </div>
            </div>

            {solution && solution.warnings.length > 0 && (
              <div className="dock-warning">
                <AlertTriangle size={13} />
                <span>{solution.warnings[0]}</span>
              </div>
            )}

            <div className="gcp-table-wrap">
              <table className="gcp-table">
                <thead>
                  <tr>
                    <th>Use</th>
                    <th>Point</th>
                    <th>CAD (X, Y)</th>
                    <th>Map (Lat, Lng)</th>
                    <th>Residual (m)</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {gcps.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-row">
                        No control points yet. Click <strong>Add Control Point</strong> to pair a CAD corner with the map.
                      </td>
                    </tr>
                  ) : (
                    gcps.map((g, idx) => {
                      const res = solution?.residuals.find((r) => r.id === g.id);
                      return (
                        <tr key={g.id} className={g.enabled ? '' : 'row-muted'}>
                          <td>
                            <input
                              type="checkbox"
                              checked={g.enabled}
                              onChange={() => handleToggleGcp(g.id)}
                              aria-label={`Enable ${g.label}`}
                            />
                          </td>
                          <td>
                            <span className="pin-chip">P{idx + 1}</span> {g.label}
                          </td>
                          <td className="mono">
                            <div className="coord-pair">
                              <input
                                type="number"
                                step="any"
                                className="coord-input"
                                aria-label={`${g.label} CAD X`}
                                value={Number(g.cad.x.toFixed(3))}
                                onChange={(e) => handleEditGcpCoord(g.id, 'cadX', e.target.value)}
                              />
                              <input
                                type="number"
                                step="any"
                                className="coord-input"
                                aria-label={`${g.label} CAD Y`}
                                value={Number(g.cad.y.toFixed(3))}
                                onChange={(e) => handleEditGcpCoord(g.id, 'cadY', e.target.value)}
                              />
                            </div>
                          </td>
                          <td className="mono">
                            <div className="coord-pair">
                              <input
                                type="number"
                                step="0.00001"
                                className="coord-input wide"
                                aria-label={`${g.label} Latitude`}
                                value={Number(g.map.lat.toFixed(6))}
                                onChange={(e) => handleEditGcpCoord(g.id, 'lat', e.target.value)}
                              />
                              <input
                                type="number"
                                step="0.00001"
                                className="coord-input wide"
                                aria-label={`${g.label} Longitude`}
                                value={Number(g.map.lng.toFixed(6))}
                                onChange={(e) => handleEditGcpCoord(g.id, 'lng', e.target.value)}
                              />
                            </div>
                          </td>
                          <td className="mono">
                            {res ? `${res.radialErrorM.toFixed(3)} m` : '—'}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="icon-btn danger"
                              onClick={() => handleDeleteGcp(g.id)}
                              aria-label={`Remove ${g.label}`}
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      )}

      {activeTab === 'export' && (
        <ExportView
          dxf={dxf}
          visibleLayers={visibleLayers}
          onToggleLayer={handleToggleLayer}
          onSetAllLayers={handleSetAllLayers}
          gcps={gcps}
          solution={solution}
          transformedEntities={transformedEntities}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          settings={settings}
          onUpdateSettings={updateSettings}
          onLoadSample={handleLoadSample}
        />
      )}
    </div>
  );
}

export default App;
