import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Eye, EyeOff, Layers, Maximize2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import type { GroundControlPoint, ParsedDxf, Point2D } from '../types/cad';

interface CadCanvasProps {
  dxf: ParsedDxf | null;
  visibleLayers: Set<string>;
  onToggleLayer: (layer: string) => void;
  gcps: GroundControlPoint[];
  pendingCadPoint: Point2D | null;
  pickMode: 'cad' | 'map' | 'idle';
  snapEnabled: boolean;
  snapRadiusPx: number;
  theme: 'light' | 'dark';
  onPickCadPoint: (pt: Point2D) => void;
  onDropFile: (file: File) => void;
}

interface ViewTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function CadCanvas({
  dxf,
  visibleLayers,
  onToggleLayer,
  gcps,
  pendingCadPoint,
  pickMode,
  snapEnabled,
  snapRadiusPx,
  theme,
  onPickCadPoint,
  onDropFile,
}: CadCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 600, height: 420 });
  const [view, setView] = useState<ViewTransform>({ scale: 1, offsetX: 0, offsetY: 0 });
  const [cursorCad, setCursorCad] = useState<Point2D | null>(null);
  const [snappedPt, setSnappedPt] = useState<Point2D | null>(null);
  const [showLayers, setShowLayers] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origOffsetX: 0, origOffsetY: 0 });

  // Deduplicated snap vertices from visible entities
  const snapVertices = useMemo(() => {
    if (!dxf) return [];
    const seen = new Set<string>();
    const pts: Point2D[] = [];
    for (const e of dxf.entities) {
      if (!visibleLayers.has(e.layer)) continue;
      // Only snap to primary endpoints/corners (skip dense tessellated arc interior if huge)
      const stride = e.points.length > 24 ? Math.ceil(e.points.length / 12) : 1;
      for (let i = 0; i < e.points.length; i += stride) {
        const p = e.points[i];
        const key = `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          pts.push(p);
        }
      }
      if (e.points.length > 1) {
        const last = e.points[e.points.length - 1];
        const key = `${last.x.toFixed(3)},${last.y.toFixed(3)}`;
        if (!seen.has(key)) {
          seen.add(key);
          pts.push(last);
        }
      }
    }
    return pts;
  }, [dxf, visibleLayers]);

  const fitView = useCallback(() => {
    if (!dxf) return;
    const pad = 44;
    const availW = Math.max(100, size.width - pad * 2);
    const availH = Math.max(100, size.height - pad * 2);
    const s = Math.min(availW / dxf.bounds.width, availH / dxf.bounds.height);
    const cx = (dxf.bounds.minX + dxf.bounds.maxX) / 2;
    const cy = (dxf.bounds.minY + dxf.bounds.maxY) / 2;
    setView({
      scale: Number.isFinite(s) && s > 0 ? s : 1,
      offsetX: size.width / 2 - cx * s,
      offsetY: size.height / 2 + cy * s,
    });
  }, [dxf, size.width, size.height]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        const h = Math.floor(entry.contentRect.height);
        if (w > 40 && h > 40) {
          setSize({ width: w, height: h });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    fitView();
  }, [dxf?.fileName, fitView]);

  const cadToScreen = useCallback(
    (p: Point2D) => ({
      x: p.x * view.scale + view.offsetX,
      y: -p.y * view.scale + view.offsetY,
    }),
    [view],
  );

  const screenToCad = useCallback(
    (sx: number, sy: number): Point2D => ({
      x: (sx - view.offsetX) / view.scale,
      y: -(sy - view.offsetY) / view.scale,
    }),
    [view],
  );

  const findSnapTarget = useCallback(
    (sx: number, sy: number): Point2D | null => {
      if (!snapEnabled || snapVertices.length === 0) return null;
      let best: Point2D | null = null;
      let bestDistSq = snapRadiusPx * snapRadiusPx;
      for (const v of snapVertices) {
        const sc = cadToScreen(v);
        const dx = sc.x - sx;
        const dy = sc.y - sy;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          best = v;
        }
      }
      return best;
    },
    [snapEnabled, snapRadiusPx, snapVertices, cadToScreen],
  );

  // Render CAD geometry, subtle grid, snap indicator & GCP pins
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isDark = theme === 'dark';

    ctx.fillStyle = isDark ? '#09090b' : '#fafafa';
    ctx.fillRect(0, 0, size.width, size.height);

    // Subtle drafting grid
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(24,24,27,0.05)';
    ctx.lineWidth = 1;
    const gridStep = 40;
    const gx0 = ((view.offsetX % gridStep) + gridStep) % gridStep;
    const gy0 = ((view.offsetY % gridStep) + gridStep) % gridStep;
    ctx.beginPath();
    for (let x = gx0; x < size.width; x += gridStep) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.height);
    }
    for (let y = gy0; y < size.height; y += gridStep) {
      ctx.moveTo(0, y);
      ctx.lineTo(size.width, y);
    }
    ctx.stroke();

    // Origin crosshair (0, 0)
    const orig = cadToScreen({ x: 0, y: 0 });
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(24,24,27,0.14)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(orig.x, 0);
    ctx.lineTo(orig.x, size.height);
    ctx.moveTo(0, orig.y);
    ctx.lineTo(size.width, orig.y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!dxf) return;

    // Draw entities
    for (const e of dxf.entities) {
      if (!visibleLayers.has(e.layer)) continue;

      if (e.kind === 'POINT') {
        const s = cadToScreen(e.points[0]);
        ctx.strokeStyle = isDark ? '#e4e4e7' : '#27272a';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x - 5, s.y);
        ctx.lineTo(s.x + 5, s.y);
        ctx.moveTo(s.x, s.y - 5);
        ctx.lineTo(s.x, s.y + 5);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }

      if (e.kind === 'TEXT' && e.text) {
        const s = cadToScreen(e.points[0]);
        ctx.fillStyle = isDark ? '#a1a1aa' : '#52525b';
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(e.text, s.x + 4, s.y - 4);
        continue;
      }

      if (e.points.length < 2) continue;
      ctx.strokeStyle = isDark ? '#e4e4e7' : '#18181b';
      ctx.lineWidth = e.closed ? 1.5 : 1.25;
      ctx.beginPath();
      const first = cadToScreen(e.points[0]);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < e.points.length; i++) {
        const p = cadToScreen(e.points[i]);
        ctx.lineTo(p.x, p.y);
      }
      if (e.closed) ctx.closePath();
      ctx.stroke();
    }

    // Draw snap indicator
    if (snappedPt && pickMode === 'cad') {
      const s = cadToScreen(snappedPt);
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - 7);
      ctx.lineTo(s.x + 7, s.y);
      ctx.lineTo(s.x, s.y + 7);
      ctx.lineTo(s.x - 7, s.y);
      ctx.closePath();
      ctx.stroke();
    }

    // Draw pending CAD point
    if (pendingCadPoint) {
      const s = cadToScreen(pendingCadPoint);
      ctx.strokeStyle = '#2563eb';
      ctx.fillStyle = 'rgba(37, 99, 235, 0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw committed GCP pins
    gcps.forEach((g, idx) => {
      const s = cadToScreen(g.cad);
      const color = g.enabled ? '#d97706' : '#71717a';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x - 13, s.y);
      ctx.lineTo(s.x + 13, s.y);
      ctx.moveTo(s.x, s.y - 13);
      ctx.lineTo(s.x, s.y + 13);
      ctx.stroke();

      // Label tag
      const tag = `P${idx + 1}`;
      ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      const tw = ctx.measureText(tag).width;
      ctx.fillStyle = color;
      ctx.fillRect(s.x + 11, s.y - 19, tw + 10, 17);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag, s.x + 16, s.y - 7);
    });
  }, [dxf, visibleLayers, gcps, pendingCadPoint, snappedPt, pickMode, view, size, theme, cadToScreen]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setView((prev) => {
      const nextScale = Math.max(1e-4, Math.min(1e5, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        offsetX: sx - (sx - prev.offsetX) * ratio,
        offsetY: sy - (sy - prev.offsetY) * ratio,
      };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: view.offsetX,
      origOffsetY: view.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setView((prev) => ({
          ...prev,
          offsetX: dragRef.current.origOffsetX + dx,
          offsetY: dragRef.current.origOffsetY + dy,
        }));
        return;
      }
    }

    const snap = findSnapTarget(sx, sy);
    setSnappedPt(snap);
    setCursorCad(snap ?? screenToCad(sx, sy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    e.currentTarget.releasePointerCapture(e.pointerId);

    if (!wasMoved && dxf && pickMode === 'cad') {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const snap = findSnapTarget(sx, sy);
      onPickCadPoint(snap ?? screenToCad(sx, sy));
    }
  };

  const handleZoomBtn = (factor: number) => {
    const sx = size.width / 2;
    const sy = size.height / 2;
    setView((prev) => {
      const nextScale = Math.max(1e-4, Math.min(1e5, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        offsetX: sx - (sx - prev.offsetX) * ratio,
        offsetY: sy - (sy - prev.offsetY) * ratio,
      };
    });
  };

  return (
    <div
      className={`pane cad-pane ${dragOver ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onDropFile(f);
      }}
    >
      <div className="pane-header">
        <div className="pane-title-group">
          <span className="pane-title">CAD Space (Local DXF)</span>
          {dxf && (
            <span className="pane-meta">
              {dxf.entities.length} entities · {dxf.insunitsLabel}
            </span>
          )}
        </div>
        <div className="pane-actions">
          {dxf && (
            <>
              <button
                type="button"
                className={`icon-btn ${showLayers ? 'active' : ''}`}
                onClick={() => setShowLayers((v) => !v)}
                title="Toggle CAD layers"
                aria-label="Toggle CAD layers"
              >
                <Layers size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => handleZoomBtn(1.25)}
                title="Zoom in"
                aria-label="Zoom in CAD"
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => handleZoomBtn(0.8)}
                title="Zoom out"
                aria-label="Zoom out CAD"
              >
                <ZoomOut size={15} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={fitView}
                title="Fit drawing"
                aria-label="Fit CAD drawing"
              >
                <Maximize2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="canvas-stage" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className={`cad-canvas ${pickMode === 'cad' ? 'crosshair-cursor' : 'grab-cursor'}`}
          style={{ width: size.width, height: size.height }}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setCursorCad(null);
            setSnappedPt(null);
          }}
        />

        {!dxf && (
          <div className="empty-overlay">
            <Upload size={26} strokeWidth={1.6} />
            <p className="empty-title">Drop an ASCII .dxf file here</p>
            <p className="empty-sub">Files stay 100% local in your browser — zero uploads.</p>
          </div>
        )}

        {showLayers && dxf && (
          <div className="floating-popover">
            <div className="popover-header">Layers ({dxf.layers.length})</div>
            <div className="layer-list">
              {dxf.layers.map((layer) => {
                const visible = visibleLayers.has(layer);
                return (
                  <button
                    key={layer}
                    type="button"
                    className={`layer-row ${visible ? '' : 'muted'}`}
                    onClick={() => onToggleLayer(layer)}
                  >
                    {visible ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>{layer}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {dxf && (
          <div className="coord-pill">
            <Crosshair size={12} />
            <span>
              {cursorCad ? `X ${cursorCad.x.toFixed(2)}, Y ${cursorCad.y.toFixed(2)}` : 'Move cursor to inspect'}
            </span>
            {snappedPt && pickMode === 'cad' && <span className="snap-badge">SNAP</span>}
          </div>
        )}
      </div>
    </div>
  );
}
