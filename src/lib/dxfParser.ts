import type { DxfBounds, DxfEntity, ParsedDxf, Point2D } from '../types/cad';

interface GroupPair {
  code: number;
  value: string;
}

interface BlockDef {
  name: string;
  base: Point2D;
  entities: DxfEntity[];
}

const INSUNITS_LABELS: Record<number, string> = {
  0: 'Unitless (unspecified)',
  1: 'Inches',
  2: 'Feet',
  3: 'Miles',
  4: 'Millimeters',
  5: 'Centimeters',
  6: 'Meters',
  7: 'Kilometers',
  21: 'US Survey Feet',
};

const DEG2RAD = Math.PI / 180;

function parsePairs(raw: string): GroupPair[] {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: GroupPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const codeStr = lines[i].trim();
    if (!codeStr) continue;
    const code = Number.parseInt(codeStr, 10);
    if (Number.isNaN(code)) continue;
    pairs.push({ code, value: lines[i + 1].trim() });
  }
  return pairs;
}

function num(v: string | undefined, fallback = 0): number {
  if (v === undefined) return fallback;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

function tessellateArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  segmentsPerCircle = 48,
): Point2D[] {
  if (r <= 0) return [{ x: cx, y: cy }];
  let sweep = endDeg - startDeg;
  while (sweep <= 0) sweep += 360;
  const steps = Math.max(6, Math.round((sweep / 360) * segmentsPerCircle));
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const ang = (startDeg + (sweep * i) / steps) * DEG2RAD;
    pts.push({ x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) });
  }
  return pts;
}

function tessellateBulge(p1: Point2D, p2: Point2D, bulge: number): Point2D[] {
  if (Math.abs(bulge) < 1e-6) return [p2];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return [p2];

  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  if (sinHalf < 1e-9) return [p2];
  const radius = chord / (2 * sinHalf);

  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;
  const halfChord = chord / 2;
  const distToCenter = Math.sqrt(Math.max(0, radius * radius - halfChord * halfChord));

  // Perpendicular unit vector pointing left of p1->p2
  const nx = -dy / chord;
  const ny = dx / chord;
  const sign = bulge > 0 ? (Math.abs(theta) > Math.PI ? -1 : 1) : Math.abs(theta) > Math.PI ? 1 : -1;
  const cx = midX + sign * distToCenter * nx;
  const cy = midY + sign * distToCenter * ny;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.min(32, Math.round((Math.abs(theta) / (2 * Math.PI)) * 36)));
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    out.push({ x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) });
  }
  return out;
}

function tessellateEllipse(
  cx: number,
  cy: number,
  mx: number,
  my: number,
  ratio: number,
  startParam: number,
  endParam: number,
  segments = 48,
): Point2D[] {
  const majorLen = Math.hypot(mx, my);
  if (majorLen < 1e-9) return [{ x: cx, y: cy }];
  const minorRatio = Math.max(1e-4, Math.min(10, ratio));
  // Minor axis is major axis rotated +90 deg scaled by ratio
  const nx = -my * minorRatio;
  const ny = mx * minorRatio;
  let sweep = endParam - startParam;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const steps = Math.max(8, Math.round((sweep / (2 * Math.PI)) * segments));
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = startParam + (sweep * i) / steps;
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);
    pts.push({
      x: cx + mx * cosT + nx * sinT,
      y: cy + my * cosT + ny * sinT,
    });
  }
  return pts;
}

function evaluateSplinePoints(pts: Point2D[], closed: boolean): Point2D[] {
  if (pts.length <= 2) return pts;
  // Smooth Catmull-Rom / uniform cubic interpolation across control/fit points
  const src = closed ? [...pts, pts[0]] : pts;
  const out: Point2D[] = [];
  const subs = 6;
  for (let i = 0; i < src.length - 1; i++) {
    const p0 = src[Math.max(0, i - 1)];
    const p1 = src[i];
    const p2 = src[i + 1];
    const p3 = src[Math.min(src.length - 1, i + 2)];
    for (let s = 0; s < subs; s++) {
      const t = s / subs;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  out.push(src[src.length - 1]);
  return out;
}

function cleanMText(raw: string): string {
  return raw
    .replace(/\\P/g, ' ')
    .replace(/\\[A-Za-z][^;]*;/g, '')
    .replace(/[{}]/g, '')
    .trim();
}

function parseEntityStream(
  pairs: GroupPair[],
  startIdx: number,
  endIdx: number,
  blocks: Map<string, BlockDef>,
  idPrefix: string,
  depth = 0,
): DxfEntity[] {
  const entities: DxfEntity[] = [];
  let i = startIdx;
  let seq = 0;

  const nextId = () => `${idPrefix}_${++seq}`;

  while (i < endIdx) {
    if (pairs[i].code !== 0) {
      i++;
      continue;
    }
    const type = pairs[i].value.toUpperCase();
    if (type === 'ENDSEC' || type === 'ENDBLK' || type === 'EOF') break;

    // Collect entity group pairs until next code 0
    let j = i + 1;
    while (j < endIdx && pairs[j].code !== 0) j++;
    const slice = pairs.slice(i + 1, j);

    const getFirst = (code: number): string | undefined => slice.find((p) => p.code === code)?.value;
    const layer = getFirst(8) || '0';
    const colorIndex = getFirst(62) ? Number.parseInt(getFirst(62)!, 10) : undefined;

    if (type === 'LINE') {
      const p1: Point2D = { x: num(getFirst(10)), y: num(getFirst(20)) };
      const p2: Point2D = { x: num(getFirst(11)), y: num(getFirst(21)) };
      entities.push({ id: nextId(), kind: 'LINE', layer, points: [p1, p2], closed: false, colorIndex });
      i = j;
      continue;
    }

    if (type === 'LWPOLYLINE') {
      const flag = Number.parseInt(getFirst(70) || '0', 10);
      const closed = (flag & 1) === 1;
      const verts: { pt: Point2D; bulge: number }[] = [];
      let curX: number | null = null;
      let curY: number | null = null;
      let curBulge = 0;

      const flush = () => {
        if (curX !== null && curY !== null) {
          verts.push({ pt: { x: curX, y: curY }, bulge: curBulge });
        }
        curX = null;
        curY = null;
        curBulge = 0;
      };

      for (const p of slice) {
        if (p.code === 10) {
          if (curX !== null) flush();
          curX = num(p.value);
        } else if (p.code === 20) {
          curY = num(p.value);
        } else if (p.code === 42) {
          curBulge = num(p.value);
        }
      }
      flush();

      if (verts.length >= 2) {
        const pts: Point2D[] = [verts[0].pt];
        for (let k = 0; k < verts.length - 1; k++) {
          pts.push(...tessellateBulge(verts[k].pt, verts[k + 1].pt, verts[k].bulge));
        }
        if (closed) {
          const last = verts[verts.length - 1];
          pts.push(...tessellateBulge(last.pt, verts[0].pt, last.bulge));
        }
        entities.push({ id: nextId(), kind: 'POLYLINE', layer, points: pts, closed, colorIndex });
      }
      i = j;
      continue;
    }

    if (type === 'POLYLINE') {
      const flag = Number.parseInt(getFirst(70) || '0', 10);
      const closed = (flag & 1) === 1;
      const verts: { pt: Point2D; bulge: number }[] = [];
      let k = j;
      while (k < endIdx) {
        if (pairs[k].code === 0) {
          const sub = pairs[k].value.toUpperCase();
          if (sub === 'SEQEND' || sub === 'ENDSEC' || sub === 'ENDBLK') {
            k++;
            while (k < endIdx && pairs[k].code !== 0) k++;
            break;
          }
          if (sub === 'VERTEX') {
            let vEnd = k + 1;
            while (vEnd < endIdx && pairs[vEnd].code !== 0) vEnd++;
            const vSlice = pairs.slice(k + 1, vEnd);
            const vx = num(vSlice.find((p) => p.code === 10)?.value);
            const vy = num(vSlice.find((p) => p.code === 20)?.value);
            const vb = num(vSlice.find((p) => p.code === 42)?.value);
            verts.push({ pt: { x: vx, y: vy }, bulge: vb });
            k = vEnd;
            continue;
          }
        }
        k++;
      }
      if (verts.length >= 2) {
        const pts: Point2D[] = [verts[0].pt];
        for (let m = 0; m < verts.length - 1; m++) {
          pts.push(...tessellateBulge(verts[m].pt, verts[m + 1].pt, verts[m].bulge));
        }
        if (closed) {
          const last = verts[verts.length - 1];
          pts.push(...tessellateBulge(last.pt, verts[0].pt, last.bulge));
        }
        entities.push({ id: nextId(), kind: 'POLYLINE', layer, points: pts, closed, colorIndex });
      }
      i = k;
      continue;
    }

    if (type === 'CIRCLE') {
      const cx = num(getFirst(10));
      const cy = num(getFirst(20));
      const r = num(getFirst(40));
      const pts = tessellateArc(cx, cy, r, 0, 360, 48);
      entities.push({ id: nextId(), kind: 'CIRCLE', layer, points: pts, closed: true, colorIndex });
      i = j;
      continue;
    }

    if (type === 'ARC') {
      const cx = num(getFirst(10));
      const cy = num(getFirst(20));
      const r = num(getFirst(40));
      const startDeg = num(getFirst(50));
      const endDeg = num(getFirst(51));
      const pts = tessellateArc(cx, cy, r, startDeg, endDeg, 48);
      entities.push({ id: nextId(), kind: 'ARC', layer, points: pts, closed: false, colorIndex });
      i = j;
      continue;
    }

    if (type === 'ELLIPSE') {
      const cx = num(getFirst(10));
      const cy = num(getFirst(20));
      const mx = num(getFirst(11), 1);
      const my = num(getFirst(21), 0);
      const ratio = num(getFirst(40), 1);
      const startParam = num(getFirst(41), 0);
      const endParam = num(getFirst(42), Math.PI * 2);
      const isClosed = Math.abs(endParam - startParam - Math.PI * 2) < 1e-3 || Math.abs(endParam - startParam) < 1e-3;
      const pts = tessellateEllipse(cx, cy, mx, my, ratio, startParam, endParam, 48);
      entities.push({ id: nextId(), kind: 'ELLIPSE', layer, points: pts, closed: isClosed, colorIndex });
      i = j;
      continue;
    }

    if (type === 'SPLINE') {
      const flag = Number.parseInt(getFirst(70) || '0', 10);
      const closed = (flag & 1) === 1;
      const fitPts: Point2D[] = [];
      const ctrlPts: Point2D[] = [];
      let fx: number | null = null;
      let cx: number | null = null;
      for (const p of slice) {
        if (p.code === 11) {
          fx = num(p.value);
        } else if (p.code === 21 && fx !== null) {
          fitPts.push({ x: fx, y: num(p.value) });
          fx = null;
        } else if (p.code === 10) {
          cx = num(p.value);
        } else if (p.code === 20 && cx !== null) {
          ctrlPts.push({ x: cx, y: num(p.value) });
          cx = null;
        }
      }
      const rawPts = fitPts.length >= 2 ? fitPts : ctrlPts;
      if (rawPts.length >= 2) {
        const pts = evaluateSplinePoints(rawPts, closed);
        entities.push({ id: nextId(), kind: 'SPLINE', layer, points: pts, closed, colorIndex });
      }
      i = j;
      continue;
    }

    if (type === 'POINT') {
      const pt: Point2D = { x: num(getFirst(10)), y: num(getFirst(20)) };
      entities.push({ id: nextId(), kind: 'POINT', layer, points: [pt], closed: false, colorIndex });
      i = j;
      continue;
    }

    if (type === 'TEXT' || type === 'MTEXT') {
      const pt: Point2D = { x: num(getFirst(10)), y: num(getFirst(20)) };
      const textParts = slice
        .filter((p) => p.code === 3 || p.code === 1)
        .map((p) => p.value)
        .join('');
      const cleaned = type === 'MTEXT' ? cleanMText(textParts) : textParts.trim();
      if (cleaned) {
        entities.push({
          id: nextId(),
          kind: 'TEXT',
          layer,
          points: [pt],
          closed: false,
          text: cleaned,
          colorIndex,
        });
      }
      i = j;
      continue;
    }

    if (type === 'INSERT' && depth < 3) {
      const blockName = getFirst(2);
      const block = blockName ? blocks.get(blockName) : undefined;
      if (block) {
        const ix = num(getFirst(10));
        const iy = num(getFirst(20));
        const sx = num(getFirst(41), 1);
        const sy = num(getFirst(42), 1);
        const rot = num(getFirst(50), 0) * DEG2RAD;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);

        for (const ent of block.entities) {
          const transformedPts = ent.points.map((pt) => {
            const lx = (pt.x - block.base.x) * sx;
            const ly = (pt.y - block.base.y) * sy;
            return {
              x: ix + lx * cosR - ly * sinR,
              y: iy + lx * sinR + ly * cosR,
            };
          });
          entities.push({
            ...ent,
            id: nextId(),
            layer: ent.layer === '0' ? layer : ent.layer,
            points: transformedPts,
          });
        }
      }
      i = j;
      continue;
    }

    i = j;
  }

  return entities;
}

function computeBounds(entities: DxfEntity[]): { bounds: DxfBounds; vertexCount: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let vertexCount = 0;

  for (const e of entities) {
    for (const p of e.points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      vertexCount++;
    }
  }

  if (!Number.isFinite(minX)) {
    return {
      bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 },
      vertexCount: 0,
    };
  }

  return {
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: Math.max(1e-6, maxX - minX),
      height: Math.max(1e-6, maxY - minY),
    },
    vertexCount,
  };
}

function detectLocalGrid(bounds: DxfBounds): boolean {
  // Coordinates near origin or small arbitrary ranges are almost certainly unreferenced local grids.
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const looksWgs84 =
    bounds.minX >= -180 &&
    bounds.maxX <= 180 &&
    bounds.minY >= -90 &&
    bounds.maxY <= 90 &&
    bounds.width < 10 &&
    bounds.height < 10 &&
    Math.hypot(cx, cy) > 1.5;

  const looksUtm =
    bounds.minX >= 100_000 &&
    bounds.maxX <= 900_000 &&
    bounds.minY >= 0 &&
    bounds.maxY <= 10_000_000;

  return !looksWgs84 && !looksUtm;
}

export function parseDxfString(raw: string, fileName = 'drawing.dxf'): ParsedDxf {
  if (raw.startsWith('AutoCAD Binary DXF')) {
    throw new Error('Binary DXF is not supported directly. Save as ASCII DXF in your CAD tool and retry.');
  }

  const pairs = parsePairs(raw);
  const warnings: string[] = [];
  let insunits = 0;

  const blocks = new Map<string, BlockDef>();
  let entitiesStart = -1;
  let entitiesEnd = -1;

  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i].code === 0 && pairs[i].value.toUpperCase() === 'SECTION') {
      const namePair = pairs[i + 1];
      if (!namePair || namePair.code !== 2) continue;
      const sectionName = namePair.value.toUpperCase();

      // Find ENDSEC
      let endIdx = i + 2;
      while (endIdx < pairs.length && !(pairs[endIdx].code === 0 && pairs[endIdx].value.toUpperCase() === 'ENDSEC')) {
        endIdx++;
      }

      if (sectionName === 'HEADER') {
        for (let h = i + 2; h < endIdx; h++) {
          if (pairs[h].code === 9 && pairs[h].value.toUpperCase() === '$INSUNITS') {
            if (h + 1 < endIdx && pairs[h + 1].code === 70) {
              insunits = Number.parseInt(pairs[h + 1].value, 10) || 0;
            }
          }
        }
      } else if (sectionName === 'BLOCKS') {
        let b = i + 2;
        while (b < endIdx) {
          if (pairs[b].code === 0 && pairs[b].value.toUpperCase() === 'BLOCK') {
            let hdrEnd = b + 1;
            while (hdrEnd < endIdx && pairs[hdrEnd].code !== 0) hdrEnd++;
            const hdr = pairs.slice(b + 1, hdrEnd);
            const bName = hdr.find((p) => p.code === 2)?.value || '';
            const bx = num(hdr.find((p) => p.code === 10)?.value);
            const by = num(hdr.find((p) => p.code === 20)?.value);

            let blkEnd = hdrEnd;
            while (blkEnd < endIdx && !(pairs[blkEnd].code === 0 && pairs[blkEnd].value.toUpperCase() === 'ENDBLK')) {
              blkEnd++;
            }
            if (bName && !bName.startsWith('*')) {
              const blkEntities = parseEntityStream(pairs, hdrEnd, blkEnd, blocks, `blk_${bName}`, 1);
              blocks.set(bName, { name: bName, base: { x: bx, y: by }, entities: blkEntities });
            }
            b = blkEnd + 1;
          } else {
            b++;
          }
        }
      } else if (sectionName === 'ENTITIES') {
        entitiesStart = i + 2;
        entitiesEnd = endIdx;
      }

      i = endIdx;
    }
  }

  let entities: DxfEntity[] = [];
  if (entitiesStart >= 0) {
    entities = parseEntityStream(pairs, entitiesStart, entitiesEnd, blocks, 'e', 0);
  } else {
    // Fallback for minimal DXF snippets without SECTION wrapper
    entities = parseEntityStream(pairs, 0, pairs.length, blocks, 'e', 0);
  }

  if (entities.length === 0) {
    throw new Error('No supported DXF geometry found (LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, POINT, TEXT).');
  }

  const layers = Array.from(new Set(entities.map((e) => e.layer))).sort((a, b) => a.localeCompare(b));
  const { bounds, vertexCount } = computeBounds(entities);
  const looksLocalGrid = detectLocalGrid(bounds);

  if (insunits === 0) {
    warnings.push('DXF header $INSUNITS is unset (0). Scale will be inferred automatically from your control points.');
  }
  if (looksLocalGrid) {
    warnings.push('Drawing uses local coordinates with no spatial CRS — place 2+ control points to anchor onto WGS84.');
  }

  return {
    fileName,
    entities,
    layers,
    bounds,
    insunits,
    insunitsLabel: INSUNITS_LABELS[insunits] || `Code ${insunits}`,
    looksLocalGrid,
    warnings,
    vertexCount,
  };
}
