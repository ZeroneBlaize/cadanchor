import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Map as MapIcon, Search } from 'lucide-react';
import type { BasemapId, GroundControlPoint, LatLng, TransformedEntity } from '../types/cad';

interface MapPaneProps {
  basemap: BasemapId;
  onChangeBasemap: (id: BasemapId) => void;
  gcps: GroundControlPoint[];
  transformedEntities: TransformedEntity[];
  pickMode: 'cad' | 'map' | 'idle';
  overlayOpacity: number;
  onChangeOverlayOpacity: (v: number) => void;
  onPickMapPoint: (pt: LatLng) => void;
  onMoveGcpMapPoint: (id: string, pt: LatLng) => void;
}

const BASEMAP_TILES: Record<
  BasemapId,
  { label: string; url: string; attribution: string; maxZoom: number; tileFilterClass?: string }
> = {
  positron: {
    label: 'Mono',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    tileFilterClass: 'tiles-mono',
  },
  osm: {
    label: 'Street',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
  },
  dark: {
    label: 'Dark',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
    tileFilterClass: 'tiles-dark',
  },
};

function makePinIcon(label: string, enabled: boolean): L.DivIcon {
  const cls = enabled ? 'map-gcp-pin' : 'map-gcp-pin disabled';
  return L.divIcon({
    className: 'map-gcp-pin-wrapper',
    html: `<div class="${cls}"><span>${label}</span></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function MapPane({
  basemap,
  onChangeBasemap,
  gcps,
  transformedEntities,
  pickMode,
  overlayOpacity,
  onChangeOverlayOpacity,
  onPickMapPoint,
  onMoveGcpMapPoint,
}: MapPaneProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const pinGroupRef = useRef<L.LayerGroup | null>(null);
  const pickModeRef = useRef(pickMode);
  const onPickRef = useRef(onPickMapPoint);
  const onMoveRef = useRef(onMoveGcpMapPoint);

  const [jumpInput, setJumpInput] = useState('');
  const [jumpError, setJumpError] = useState<string | null>(null);
  const [cursorLatLng, setCursorLatLng] = useState<LatLng | null>(null);

  pickModeRef.current = pickMode;
  onPickRef.current = onPickMapPoint;
  onMoveRef.current = onMoveGcpMapPoint;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      center: [20.1487, 85.6715],
      zoom: 17,
      zoomControl: true,
    });

    const overlayGroup = L.layerGroup().addTo(map);
    const pinGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    overlayGroupRef.current = overlayGroup;
    pinGroupRef.current = pinGroup;

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (pickModeRef.current === 'map') {
        onPickRef.current({ lat: ev.latlng.lat, lng: ev.latlng.lng });
      }
    });

    map.on('mousemove', (ev: L.LeafletMouseEvent) => {
      setCursorLatLng({ lat: ev.latlng.lat, lng: ev.latlng.lng });
    });

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(mapElRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      overlayGroupRef.current = null;
      pinGroupRef.current = null;
    };
  }, []);

  // Update basemap tile layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    const spec = BASEMAP_TILES[basemap];
    const layer = L.tileLayer(spec.url, {
      attribution: spec.attribution,
      maxZoom: spec.maxZoom,
    }).addTo(map);
    tileRef.current = layer;
  }, [basemap]);

  // Update transformed DXF vector overlay
  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const strokeColor = basemap === 'satellite' || basemap === 'dark' ? '#60a5fa' : '#2563eb';
    const fillColor = basemap === 'satellite' || basemap === 'dark' ? '#3b82f6' : '#2563eb';

    for (const e of transformedEntities) {
      if (e.coords.length === 0) continue;
      if (e.kind === 'POINT' || e.kind === 'TEXT' || e.coords.length === 1) {
        const c = e.coords[0];
        const m = L.circleMarker([c.lat, c.lng], {
          radius: 4,
          color: strokeColor,
          weight: 1.5,
          fillOpacity: overlayOpacity * 0.6,
          opacity: overlayOpacity,
        });
        if (e.text) {
          m.bindTooltip(e.text, { direction: 'top', offset: [0, -4] });
        }
        m.addTo(group);
        continue;
      }

      const latlngs = e.coords.map((c) => [c.lat, c.lng] as [number, number]);
      if (e.closed && latlngs.length >= 3) {
        L.polygon(latlngs, {
          color: strokeColor,
          weight: 2,
          opacity: overlayOpacity,
          fillColor,
          fillOpacity: overlayOpacity * 0.14,
        }).addTo(group);
      } else {
        L.polyline(latlngs, {
          color: strokeColor,
          weight: 2,
          opacity: overlayOpacity,
        }).addTo(group);
      }
    }
  }, [transformedEntities, overlayOpacity, basemap]);

  // Update draggable GCP map markers
  useEffect(() => {
    const group = pinGroupRef.current;
    if (!group) return;
    group.clearLayers();

    gcps.forEach((g, idx) => {
      const marker = L.marker([g.map.lat, g.map.lng], {
        icon: makePinIcon(`P${idx + 1}`, g.enabled),
        draggable: true,
        title: `${g.label} (drag to fine-tune)`,
      });
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onMoveRef.current(g.id, { lat: pos.lat, lng: pos.lng });
      });
      marker.addTo(group);
    });
  }, [gcps]);

  const handleFitOverlay = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: [number, number][] = [];
    for (const e of transformedEntities) {
      for (const c of e.coords) pts.push([c.lat, c.lng]);
    }
    if (pts.length === 0) {
      for (const g of gcps) pts.push([g.map.lat, g.map.lng]);
    }
    if (pts.length > 0) {
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 19 });
    }
  };

  // Auto-fit when a new set of demo/solved entities appears
  const lastFitCountRef = useRef(0);
  useEffect(() => {
    if (transformedEntities.length > 0 && lastFitCountRef.current === 0) {
      handleFitOverlay();
    }
    lastFitCountRef.current = transformedEntities.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transformedEntities.length]);

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = jumpInput
      .trim()
      .split(/[,\s]+/)
      .map((s) => Number.parseFloat(s));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      const [lat, lng] = parts;
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        mapRef.current?.setView([lat, lng], 18);
        setJumpError(null);
        return;
      }
    }
    setJumpError('Enter "lat, lng" (e.g. 20.1485, 85.6715)');
  };

  return (
    <div className="pane map-pane">
      <div className="pane-header">
        <div className="pane-title-group">
          <MapIcon size={14} />
          <span className="pane-title">World Map (WGS84)</span>
        </div>

        <div className="pane-actions">
          <div className="segmented-mini" role="group" aria-label="Basemap switcher">
            {(Object.keys(BASEMAP_TILES) as BasemapId[]).map((id) => (
              <button
                key={id}
                type="button"
                className={basemap === id ? 'active' : ''}
                onClick={() => onChangeBasemap(id)}
              >
                {BASEMAP_TILES[id].label}
              </button>
            ))}
          </div>

          <label className="opacity-control" title="Overlay opacity">
            <span>{Math.round(overlayOpacity * 100)}%</span>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={overlayOpacity}
              onChange={(e) => onChangeOverlayOpacity(Number.parseFloat(e.target.value))}
              aria-label="Overlay opacity"
            />
          </label>

          <button
            type="button"
            className="icon-btn"
            onClick={handleFitOverlay}
            title="Fit map to overlay"
            aria-label="Fit map to overlay"
          >
            <LocateFixed size={15} />
          </button>
        </div>
      </div>

      <div className="map-stage">
        <div
          ref={mapElRef}
          className={`leaflet-host ${BASEMAP_TILES[basemap].tileFilterClass || ''} ${pickMode === 'map' ? 'map-pick-cursor' : ''}`}
          aria-label="Interactive WGS84 map"
        />

        <form className="jump-bar" onSubmit={handleJump}>
          <Search size={13} />
          <input
            type="text"
            value={jumpInput}
            onChange={(e) => {
              setJumpInput(e.target.value);
              if (jumpError) setJumpError(null);
            }}
            placeholder="Jump to lat, lng (e.g. 20.1485, 85.6715)"
            aria-label="Jump to coordinates"
          />
          <button type="submit">Go</button>
          {jumpError && <span className="jump-err">{jumpError}</span>}
        </form>

        {cursorLatLng && (
          <div className="coord-pill map-coord">
            {cursorLatLng.lat.toFixed(6)}, {cursorLatLng.lng.toFixed(6)}
          </div>
        )}
      </div>
    </div>
  );
}
