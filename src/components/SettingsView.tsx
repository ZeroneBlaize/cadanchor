import { Download, FolderOpen, Lock, Moon, Sun } from 'lucide-react';
import { downloadTextFile } from '../lib/exporters';
import { SAMPLE_DATASETS, type SampleDataset } from '../lib/sampleDxf';
import type { AppSettings, BasemapId } from '../types/cad';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onLoadSample: (sample: SampleDataset, withDemoGcps: boolean) => void;
}

export function SettingsView({ settings, onUpdateSettings, onLoadSample }: SettingsViewProps) {
  return (
    <div className="page-container narrow">
      <h1>Settings & Sample Drawings</h1>
      <p className="muted-text">
        Configure drafting snap behavior, appearance, and load built-in unreferenced DXF samples.
      </p>

      <section className="card settings-card">
        <h2>Workspace Preferences</h2>

        <div className="setting-row">
          <div>
            <strong>Appearance</strong>
            <p className="muted-text">Switch between Swiss Light paper and Dark obsidian surfaces.</p>
          </div>
          <div className="segmented-mini">
            <button
              type="button"
              className={settings.theme === 'light' ? 'active' : ''}
              onClick={() => onUpdateSettings({ theme: 'light' })}
            >
              <Sun size={13} /> Light
            </button>
            <button
              type="button"
              className={settings.theme === 'dark' ? 'active' : ''}
              onClick={() => onUpdateSettings({ theme: 'dark' })}
            >
              <Moon size={13} /> Dark
            </button>
          </div>
        </div>

        <div className="setting-row">
          <div>
            <strong>Default Basemap</strong>
            <p className="muted-text">Tile layer displayed behind your transformed DXF overlay.</p>
          </div>
          <select
            value={settings.basemap}
            onChange={(e) => onUpdateSettings({ basemap: e.target.value as BasemapId })}
            aria-label="Default basemap"
          >
            <option value="positron">Swiss Monochrome (OSM)</option>
            <option value="osm">OpenStreetMap Street</option>
            <option value="satellite">Esri World Imagery (Satellite)</option>
            <option value="dark">Dark Slate (OSM)</option>
          </select>
        </div>

        <div className="setting-row">
          <div>
            <strong>CAD Vertex Snapping</strong>
            <p className="muted-text">Magnetically lock control points onto exact CAD corners and monuments.</p>
          </div>
          <label className="switch-label">
            <input
              type="checkbox"
              checked={settings.snapEnabled}
              onChange={(e) => onUpdateSettings({ snapEnabled: e.target.checked })}
            />
            <span>{settings.snapEnabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="setting-row">
          <div>
            <strong>Snap Radius ({settings.snapRadiusPx} px)</strong>
            <p className="muted-text">Screen-pixel distance threshold for CAD vertex lock-on.</p>
          </div>
          <input
            type="range"
            min={8}
            max={28}
            step={2}
            value={settings.snapRadiusPx}
            onChange={(e) => onUpdateSettings({ snapRadiusPx: Number.parseInt(e.target.value, 10) })}
            aria-label="Snap radius in pixels"
          />
        </div>
      </section>

      <section className="card settings-card">
        <h2>Built-In Sample DXF Drawings</h2>
        <p className="muted-text">
          Test Helmert/Affine least-squares fitting immediately or download a raw ASCII <code>.dxf</code> file to test
          drag-and-drop.
        </p>

        <div className="sample-list">
          {SAMPLE_DATASETS.map((sample) => (
            <div key={sample.id} className="sample-item">
              <div>
                <strong>{sample.title}</strong>
                <p className="muted-text">{sample.description}</p>
              </div>
              <div className="sample-actions">
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => onLoadSample(sample, true)}
                >
                  <FolderOpen size={13} /> Load + Demo GCPs
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => onLoadSample(sample, false)}
                >
                  Load Unpinned
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => downloadTextFile(sample.dxfContent, sample.fileName, 'application/dxf')}
                >
                  <Download size={13} /> Raw .dxf
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card settings-card privacy-box">
        <div className="privacy-head">
          <Lock size={16} />
          <h2>Local-First Privacy Boundary</h2>
        </div>
        <p className="muted-text">
          CADAnchor parses DXF files, solves Helmert/Affine matrices, and builds GeoJSON, KML, WLD, and PRJ files
          entirely inside your browser tab. Zero CAD geometry or site coordinates are uploaded to any backend server.
          Network requests are limited strictly to public basemap tiles (OSM / CARTO / Esri).
        </p>
      </section>
    </div>
  );
}
