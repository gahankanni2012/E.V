import { useEffect, useRef } from 'react';
import type { EvStatus } from '../../shared/types';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface C60Geometry {
  vertices: Vec3[];
  edges: Array<[number, number]>;
  faces: Array<{ indices: number[]; isPentagon: boolean }>;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  size: number;
  alpha: number;
  phase: number;
  speed: number;
  drift: number;
  tint: 'cyan' | 'white' | 'blue';
}

function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function orderFaceVertices(center: Vec3, indices: number[], verts: Vec3[]): number[] {
  const n = norm(center);
  const up: Vec3 = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const t1 = norm(cross(up, n));
  const t2 = cross(n, t1);
  return [...indices].sort((ia, ib) => {
    const a = sub(verts[ia], center);
    const b = sub(verts[ib], center);
    return Math.atan2(dot(a, t2), dot(a, t1)) - Math.atan2(dot(b, t2), dot(b, t1));
  });
}

/**
 * Generates mathematically exact C60 Buckminsterfullerene (truncated icosahedron):
 * 60 vertices, 90 edges, 12 pentagonal faces, and 20 hexagonal faces.
 */
function buildC60(): C60Geometry {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawIco: Vec3[] = [
    { x: -1, y: phi, z: 0 }, { x: 1, y: phi, z: 0 }, { x: -1, y: -phi, z: 0 }, { x: 1, y: -phi, z: 0 },
    { x: 0, y: -1, z: phi }, { x: 0, y: 1, z: phi }, { x: 0, y: -1, z: -phi }, { x: 0, y: 1, z: -phi },
    { x: phi, y: 0, z: -1 }, { x: phi, y: 0, z: 1 }, { x: -phi, y: 0, z: -1 }, { x: -phi, y: 0, z: 1 },
  ].map(norm);

  // Find exact 30 icosahedron edges
  const icoDists: number[] = [];
  for (let i = 0; i < rawIco.length; i++) {
    for (let j = i + 1; j < rawIco.length; j++) {
      icoDists.push(Math.hypot(rawIco[i].x - rawIco[j].x, rawIco[i].y - rawIco[j].y, rawIco[i].z - rawIco[j].z));
    }
  }
  const icoMin = Math.min(...icoDists);
  const icoAdj: number[][] = Array.from({ length: 12 }, () => []);
  const icoEdges: Array<[number, number]> = [];
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      const d = Math.hypot(rawIco[i].x - rawIco[j].x, rawIco[i].y - rawIco[j].y, rawIco[i].z - rawIco[j].z);
      if (Math.abs(d - icoMin) < 0.05) {
        icoEdges.push([i, j]);
        icoAdj[i].push(j);
        icoAdj[j].push(i);
      }
    }
  }

  // Truncate each edge at 1/3 and 2/3 to form 60 vertices
  const vertices: Vec3[] = [];
  const edgeMap = new Map<string, number>();
  const addTrunc = (a: number, b: number): number => {
    const key = `${a}_${b}`;
    const va = rawIco[a];
    const vb = rawIco[b];
    const p = norm({
      x: va.x + (vb.x - va.x) / 3,
      y: va.y + (vb.y - va.y) / 3,
      z: va.z + (vb.z - va.z) / 3,
    });
    const idx = vertices.length;
    vertices.push(p);
    edgeMap.set(key, idx);
    return idx;
  };

  for (const [a, b] of icoEdges) {
    addTrunc(a, b);
    addTrunc(b, a);
  }

  // Find exact 90 edges via minimum pairwise vertex distance
  let minEdge = Infinity;
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = Math.hypot(
        vertices[i].x - vertices[j].x,
        vertices[i].y - vertices[j].y,
        vertices[i].z - vertices[j].z
      );
      if (d < minEdge) minEdge = d;
    }
  }

  const edges: Array<[number, number]> = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = Math.hypot(
        vertices[i].x - vertices[j].x,
        vertices[i].y - vertices[j].y,
        vertices[i].z - vertices[j].z
      );
      if (Math.abs(d - minEdge) < 0.04) {
        edges.push([i, j]);
      }
    }
  }

  const faces: Array<{ indices: number[]; isPentagon: boolean }> = [];

  // 12 Pentagons around each original icosahedron vertex
  for (let i = 0; i < 12; i++) {
    const ring = icoAdj[i].map((nb) => edgeMap.get(`${i}_${nb}`)!);
    faces.push({
      indices: orderFaceVertices(rawIco[i], ring, vertices),
      isPentagon: true,
    });
  }

  // 20 Hexagons inside each original icosahedron triangular face
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      if (!icoAdj[i].includes(j)) continue;
      for (let k = j + 1; k < 12; k++) {
        if (icoAdj[i].includes(k) && icoAdj[j].includes(k)) {
          const hex = [
            edgeMap.get(`${i}_${j}`)!,
            edgeMap.get(`${j}_${i}`)!,
            edgeMap.get(`${j}_${k}`)!,
            edgeMap.get(`${k}_${j}`)!,
            edgeMap.get(`${k}_${i}`)!,
            edgeMap.get(`${i}_${k}`)!,
          ];
          const center = norm({
            x: (rawIco[i].x + rawIco[j].x + rawIco[k].x) / 3,
            y: (rawIco[i].y + rawIco[j].y + rawIco[k].y) / 3,
            z: (rawIco[i].z + rawIco[j].z + rawIco[k].z) / 3,
          });
          faces.push({
            indices: orderFaceVertices(center, hex, vertices),
            isPentagon: false,
          });
        }
      }
    }
  }

  return { vertices, edges, faces };
}

function buildParticles(count = 210): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i++) {
    // Mix of inside cage (0.22..0.95) and surrounding halo (1.02..1.62)
    const isInner = i < 110;
    const r = isInner ? 0.22 + Math.random() * 0.72 : 1.0 + Math.random() * 0.62;
    const theta = Math.random() * Math.PI * 2;
    const cosPhi = 2 * Math.random() - 1;
    const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
    list.push({
      x: r * sinPhi * Math.cos(theta),
      y: r * cosPhi,
      z: r * sinPhi * Math.sin(theta),
      size: isInner ? 0.8 + Math.random() * 1.4 : 0.7 + Math.random() * 1.35,
      alpha: isInner ? 0.28 + Math.random() * 0.55 : 0.16 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
      speed: 0.15 + Math.random() * 0.55,
      drift: (Math.random() - 0.5) * 0.12,
      tint: i % 5 === 0 ? 'white' : i % 3 === 0 ? 'cyan' : 'blue',
    });
  }
  return list;
}

function rotatePoint(p: Vec3, rx: number, ry: number, rz: number): Vec3 {
  // Y
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  // X
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y2 = p.y * cx - z1 * sx;
  const z2 = p.y * sx + z1 * cx;
  // Z
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return {
    x: x1 * cz - y2 * sz,
    y: x1 * sz + y2 * cz,
    z: z2,
  };
}

interface EvOrbCanvasProps {
  statusRef: React.MutableRefObject<EvStatus>;
  amplitudeRef: React.MutableRefObject<number>;
  motionRef: React.MutableRefObject<number>;
  uiEnergyRef: React.MutableRefObject<number>;
  corePulseRef: React.MutableRefObject<number>;
}

export function EvOrbCanvas({
  statusRef,
  amplitudeRef,
  motionRef,
  uiEnergyRef,
  corePulseRef,
}: EvOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const c60 = buildC60();
    const particles = buildParticles(215);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let rotY = 0.35;
    let rotX = 0.18;
    let rotZ = 0;
    let smoothAmp = 0;
    let smoothUiEnergy = 0;
    let smoothCoreBoost = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const drawTiltedArc = (
      cx: number,
      cy: number,
      radius: number,
      tiltX: number,
      tiltY: number,
      tiltZ: number,
      startAngle: number,
      endAngle: number,
      strokeColor: string,
      lineWidth: number,
      glowColor?: string,
      withTicks = false,
      tickCount = 0
    ) => {
      const steps = 64;
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= steps; i++) {
        const t = startAngle + ((endAngle - startAngle) * i) / steps;
        const p = rotatePoint(
          { x: Math.cos(t) * radius, y: Math.sin(t) * radius, z: 0 },
          tiltX,
          tiltY,
          tiltZ
        );
        const perspective = 640 / (640 - p.z);
        const px = cx + p.x * perspective;
        const py = cy + p.y * perspective;
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      if (glowColor) {
        ctx.shadowBlur = 10;
        ctx.shadowColor = glowColor;
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();

      if (withTicks && tickCount > 0) {
        ctx.shadowBlur = 0;
        ctx.beginPath();
        for (let i = 0; i <= tickCount; i++) {
          const t = startAngle + ((endAngle - startAngle) * i) / tickCount;
          const tickLen = i % 5 === 0 ? 5.5 : 2.8;
          const p0 = rotatePoint({ x: Math.cos(t) * radius, y: Math.sin(t) * radius, z: 0 }, tiltX, tiltY, tiltZ);
          const p1 = rotatePoint(
            { x: Math.cos(t) * (radius + tickLen), y: Math.sin(t) * (radius + tickLen), z: 0 },
            tiltX,
            tiltY,
            tiltZ
          );
          const pr0 = 640 / (640 - p0.z);
          const pr1 = 640 / (640 - p1.z);
          ctx.moveTo(cx + p0.x * pr0, cy + p0.y * pr0);
          ctx.lineTo(cx + p1.x * pr1, cy + p1.y * pr1);
        }
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawFreeString = (
      cx: number,
      cy: number,
      radius: number,
      time: number,
      amp: number,
      alpha: number,
      lineWidth: number,
      camDist: number
    ) => {
      const segments = 160;
      const rx = time * 0.43 + Math.sin(time * 0.27) * 0.85;
      const ry = time * 0.61 + Math.cos(time * 0.31) * 0.72;
      const rz = time * 0.34 + Math.sin(time * 0.19) * 0.65;
      const wobble = 1 + amp * 0.38;

      const pts: Array<{ x: number; y: number; z: number; alpha: number }> = [];
      const arcSpan = Math.PI * 2;
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        const theta = u * arcSpan;
        // Organic free-flowing closed 3D electric-blue plasma string
        const waveA = Math.sin(theta * 2 + time * 1.45) * 0.24 * wobble;
        const waveB = Math.cos(theta * 3 - time * 1.15) * 0.16 * wobble;
        const r = radius * (0.68 + 0.24 * Math.sin(theta + time * 0.9) + waveA);
        const lx = r * Math.cos(theta) + radius * waveB * Math.cos(theta * 2);
        const ly = r * Math.sin(theta) * (0.86 + 0.16 * Math.cos(time * 0.7));
        const lz = radius * (0.46 * Math.sin(theta + 1.1 + time * 0.8) + 0.26 * Math.cos(theta * 2 - time * 1.25));

        const p = rotatePoint({ x: lx, y: ly, z: lz }, rx, ry, rz);
        const persp = camDist / (camDist - p.z);
        const depthFade = 0.45 + 0.55 * Math.max(0, Math.min(1, (p.z / Math.max(1, radius) + 1) * 0.5));
        pts.push({
          x: cx + p.x * persp,
          y: cy + p.y * persp,
          z: p.z,
          alpha: alpha * depthFade,
        });
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Soft outer electric-blue glow pass
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segAlpha = (a.alpha + b.alpha) * 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = `rgba(37, 132, 255, ${segAlpha * 0.42})`;
        ctx.lineWidth = lineWidth * 3.8;
        ctx.stroke();
      }

      // Depth-shaded crisp cyan-white filament core pass
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segAlpha = (a.alpha + b.alpha) * 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = `rgba(186, 230, 253, ${segAlpha})`;
        ctx.lineWidth = lineWidth * (0.7 + (segAlpha / Math.max(0.01, alpha)) * 0.65);
        ctx.stroke();
      }

      ctx.restore();
    };

    const render = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      const status = statusRef.current;
      const targetAmp = Math.max(0, Math.min(1, amplitudeRef.current));
      const targetMotion = Math.max(0, Math.min(1, motionRef.current));
      const targetUiEnergy = Math.max(0, Math.min(1, uiEnergyRef.current));
      const targetCoreBoost = Math.max(0, Math.min(1, corePulseRef.current));

      smoothAmp += (targetAmp - smoothAmp) * Math.min(1, dt * 14);
      smoothUiEnergy += (targetUiEnergy - smoothUiEnergy) * Math.min(1, dt * 6);
      smoothCoreBoost += (targetCoreBoost - smoothCoreBoost) * Math.min(1, dt * 7);

      const isStandby = status === 'STANDBY';
      const isMuted = status === 'MUTED';
      const isSpeaking = status === 'SPEAKING';
      const isScreen = status === 'SCREEN SEEING';
      const isError = status === 'ERROR';

      const spinMult = isStandby
        ? 0.25
        : isSpeaking
          ? 1.55 + smoothAmp * 1.1
          : isScreen
            ? 1.35 + targetMotion * 0.8 + smoothUiEnergy * 0.5
            : status === 'INITIALIZING'
              ? 1.4
              : 0.78;

      rotY += dt * 0.24 * spinMult;
      rotX = 0.16 + Math.sin(elapsed * 0.35) * 0.09;
      rotZ = Math.sin(elapsed * 0.19) * 0.045;

      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2 - 4;
      const baseR = Math.max(96, Math.min(w, h) * 0.205);
      const breath = Math.sin(elapsed * (isSpeaking ? 4.8 : 1.7)) * (isSpeaking ? 0.025 : 0.01);
      const R = baseR * (1 + breath + smoothAmp * 0.08 + smoothUiEnergy * 0.025);
      const camDist = R * 4.4;
      const dimFactor = isStandby ? 0.52 : isMuted ? 0.78 : 1.0;

      // 1. Faint outer ambient radial midnight-blue bloom inside sphere
      const aura = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.92);
      aura.addColorStop(0, `rgba(14, 95, 195, ${0.22 * dimFactor})`);
      aura.addColorStop(0.45, `rgba(12, 62, 138, ${0.13 * dimFactor})`);
      aura.addColorStop(0.76, `rgba(8, 30, 72, ${0.05 * dimFactor})`);
      aura.addColorStop(1, 'rgba(1, 3, 8, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.92, 0, Math.PI * 2);
      ctx.fill();

      // 2. Very faint outer dotted circular horizon ring + radial tick ring
      const outerRingR = R * 1.54;
      ctx.save();
      ctx.setLineDash([1.6, 5.2]);
      ctx.beginPath();
      ctx.arc(cx, cy, outerRingR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(125, 211, 252, ${0.22 * dimFactor})`;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();

      // Delicate radial ticks around outer horizon
      ctx.save();
      ctx.beginPath();
      const tickTotal = 140;
      for (let i = 0; i < tickTotal; i++) {
        const a = (i / tickTotal) * Math.PI * 2 + elapsed * 0.03 * spinMult;
        // Cluster ticks in subtle arc segments just like the reference image
        const band = Math.sin(a * 3 + 0.8);
        if (band < 0.05) continue;
        const inner = outerRingR - 3;
        const len = i % 7 === 0 ? 9 : i % 2 === 0 ? 4.5 : 2.5;
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * (inner - len), cy + Math.sin(a) * (inner - len));
      }
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.28 * dimFactor})`;
      ctx.lineWidth = 0.75;
      ctx.stroke();
      ctx.restore();

      // 3. Project C60 vertices
      const proj = c60.vertices.map((v) => {
        const r = rotatePoint({ x: v.x * R, y: v.y * R, z: v.z * R }, rotX, rotY, rotZ);
        const p = camDist / (camDist - r.z);
        return {
          x: cx + r.x * p,
          y: cy + r.y * p,
          z: r.z,
          zn: r.z / R, // -1 back .. +1 front
        };
      });

      // Helper for depth-sorted faces
      const faceDrawList = c60.faces.map((f) => {
        const avgZ = f.indices.reduce((sum, idx) => sum + proj[idx].z, 0) / f.indices.length;
        return { ...f, avgZ };
      });
      faceDrawList.sort((a, b) => a.avgZ - b.avgZ);

      const drawFaces = (frontPass: boolean) => {
        for (const f of faceDrawList) {
          const isFront = f.avgZ >= 0;
          if (isFront !== frontPass) continue;
          const depth = (f.avgZ / R + 1) * 0.5;
          ctx.beginPath();
          f.indices.forEach((vi, idx) => {
            const pt = proj[vi];
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.closePath();
          const baseAlpha = f.isPentagon ? (isFront ? 0.095 : 0.045) : isFront ? 0.055 : 0.025;
          const a = baseAlpha * (0.65 + depth * 0.65) * dimFactor * (isScreen ? 1.18 : 1);
          ctx.fillStyle = f.isPentagon
            ? `rgba(29, 108, 224, ${a})`
            : `rgba(14, 140, 233, ${a})`;
          ctx.fill();
        }
      };

      // Back faces
      drawFaces(false);

      // Back dust particles
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const p of particles) {
        const pr = rotatePoint(
          {
            x: p.x * R,
            y: (p.y + Math.sin(elapsed * p.speed + p.phase) * 0.025) * R,
            z: p.z * R,
          },
          rotX * 0.6,
          rotY * (0.42 + p.drift),
          rotZ
        );
        if (pr.z >= 0) continue;
        const persp = camDist / (camDist - pr.z);
        const twinkle = 0.65 + 0.35 * Math.sin(elapsed * 2.1 + p.phase);
        const alpha = p.alpha * twinkle * 0.45 * dimFactor;
        ctx.fillStyle =
          p.tint === 'white'
            ? `rgba(224, 242, 254, ${alpha})`
            : p.tint === 'cyan'
              ? `rgba(125, 211, 252, ${alpha})`
              : `rgba(56, 189, 248, ${alpha})`;
        ctx.beginPath();
        ctx.arc(cx + pr.x * persp, cy + pr.y * persp, p.size * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Back edges (subtle cool blue wireframe)
      ctx.save();
      ctx.lineCap = 'round';
      for (const [ia, ib] of c60.edges) {
        const a = proj[ia];
        const b = proj[ib];
        const avg = (a.zn + b.zn) * 0.5;
        if (avg >= 0.02) continue;
        const t = Math.max(0, Math.min(1, (avg + 1) * 0.72));
        ctx.strokeStyle = `rgba(37, 99, 235, ${(0.18 + t * 0.34) * dimFactor})`;
        ctx.lineWidth = 0.75 + t * 0.65;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      // Back nodes
      ctx.save();
      for (const pt of proj) {
        if (pt.zn >= 0.02) continue;
        const t = Math.max(0, Math.min(1, (pt.zn + 1) * 0.65));
        ctx.fillStyle = `rgba(96, 165, 250, ${(0.25 + t * 0.38) * dimFactor})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.3 + t * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 4. Incandescent Crimson-Red Plasma Core (Exact Reference Match)
      const corePulse =
        1 +
        Math.sin(elapsed * (isSpeaking ? 7.5 : 2.6)) * (isSpeaking ? 0.14 : 0.06) +
        smoothAmp * 0.42 +
        smoothCoreBoost * 0.28 +
        (isError ? 0.18 : 0);

      const coreAlpha = (isStandby ? 0.48 : isMuted ? 0.68 : 1) * Math.min(1.2, 0.92 + smoothAmp * 0.35);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Soft crimson haze fading into blue interior
      const redHaze = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.74 * corePulse);
      redHaze.addColorStop(0, `rgba(255, 255, 255, ${0.95 * coreAlpha})`);
      redHaze.addColorStop(0.08, `rgba(255, 118, 128, ${0.92 * coreAlpha})`);
      redHaze.addColorStop(0.2, `rgba(239, 68, 68, ${0.72 * coreAlpha})`);
      redHaze.addColorStop(0.42, `rgba(220, 38, 38, ${0.32 * coreAlpha})`);
      redHaze.addColorStop(0.7, `rgba(185, 28, 28, ${0.1 * coreAlpha})`);
      redHaze.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = redHaze;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.74 * corePulse, 0, Math.PI * 2);
      ctx.fill();

      // Tight white-hot star pinpoint
      const hotCore = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.16 * corePulse);
      hotCore.addColorStop(0, `rgba(255, 255, 255, ${coreAlpha})`);
      hotCore.addColorStop(0.45, `rgba(255, 210, 215, ${0.92 * coreAlpha})`);
      hotCore.addColorStop(1, 'rgba(255, 77, 90, 0)');
      ctx.fillStyle = hotCore;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.16 * corePulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Single shorter blue plasma string rotating freely around the core
      const stringR = R * (0.35 + smoothAmp * 0.075 + smoothCoreBoost * 0.04);
      const stringSpeed = isStandby ? 0.35 : isSpeaking ? 1.55 : isScreen ? 1.25 : 0.95;
      drawFreeString(cx, cy, stringR, elapsed * stringSpeed, smoothAmp + smoothCoreBoost * 0.5, 0.95 * coreAlpha, 1.35, camDist);

      // 5. Front translucent pentagon/hexagon faces
      drawFaces(true);

      // 6. Front C60 Dual-Pass Additive Glowing Edges
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const [ia, ib] of c60.edges) {
        const a = proj[ia];
        const b = proj[ib];
        const avg = (a.zn + b.zn) * 0.5;
        if (avg < 0.02) continue;
        const depth = Math.max(0, Math.min(1, avg));

        // Wide outer electric-blue bloom pass
        ctx.strokeStyle = isScreen
          ? `rgba(56, 189, 248, ${(0.3 + depth * 0.34) * dimFactor})`
          : `rgba(29, 118, 255, ${(0.28 + depth * 0.32) * dimFactor})`;
        ctx.lineWidth = (3.8 + depth * 3.0) * (1 + smoothAmp * 0.25);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // Crisp electric cyan core pass
        ctx.strokeStyle = `rgba(125, 211, 252, ${(0.58 + depth * 0.4) * dimFactor})`;
        ctx.lineWidth = 1.15 + depth * 1.1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      // 7. Bright white-cyan hot vertex nodes
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const pt of proj) {
        if (pt.zn < 0.02) continue;
        const depth = Math.max(0, Math.min(1, pt.zn));
        const nodeR = (4.2 + depth * 4.4) * (1 + smoothAmp * 0.28 + smoothUiEnergy * 0.14);
        const ng = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, nodeR);
        ng.addColorStop(0, `rgba(255, 255, 255, ${(0.95) * dimFactor})`);
        ng.addColorStop(0.28, `rgba(186, 230, 253, ${(0.82) * dimFactor})`);
        ng.addColorStop(0.58, `rgba(56, 189, 248, ${(0.36) * dimFactor})`);
        ng.addColorStop(1, 'rgba(29, 78, 216, 0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, nodeR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 8. Front drifting dust / star particles
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const p of particles) {
        const pr = rotatePoint(
          {
            x: p.x * R,
            y: (p.y + Math.sin(elapsed * p.speed + p.phase) * 0.025) * R,
            z: p.z * R,
          },
          rotX * 0.6,
          rotY * (0.42 + p.drift),
          rotZ
        );
        if (pr.z < 0) continue;
        const persp = camDist / (camDist - pr.z);
        const twinkle = 0.65 + 0.35 * Math.sin(elapsed * 2.4 + p.phase);
        const alpha = p.alpha * twinkle * dimFactor;
        ctx.fillStyle =
          p.tint === 'white'
            ? `rgba(240, 249, 255, ${alpha})`
            : p.tint === 'cyan'
              ? `rgba(125, 211, 252, ${alpha})`
              : `rgba(56, 189, 248, ${alpha})`;
        ctx.beginPath();
        ctx.arc(cx + pr.x * persp, cy + pr.y * persp, p.size * (0.9 + (pr.z / (R * 1.6)) * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 9. Fine asymmetric outer orbital arcs & tick arc segments matching the reference
      const arcSpeed = elapsed * (isScreen ? 0.36 : 0.16) * (isStandby ? 0.35 : 1);
      drawTiltedArc(
        cx,
        cy,
        R * 1.38,
        0.58,
        -0.42,
        arcSpeed,
        -2.3,
        0.65,
        `rgba(125, 211, 252, ${0.72 * dimFactor})`,
        1.2,
        'rgba(56, 189, 248, 0.75)'
      );
      drawTiltedArc(
        cx,
        cy,
        R * 1.24,
        -0.88,
        0.55,
        -arcSpeed * 1.15,
        -0.9,
        1.55,
        `rgba(56, 189, 248, ${0.65 * dimFactor})`,
        1.05,
        'rgba(56, 189, 248, 0.65)'
      );
      drawTiltedArc(
        cx,
        cy,
        R * 1.44,
        0.18,
        0.22,
        arcSpeed * 0.65,
        1.75,
        3.55,
        `rgba(125, 211, 252, ${0.58 * dimFactor})`,
        1.0,
        'rgba(56, 189, 248, 0.55)',
        true,
        24
      );
      drawTiltedArc(
        cx,
        cy,
        R * 1.17,
        1.12,
        -0.25,
        -arcSpeed * 0.85,
        0.25,
        2.05,
        `rgba(56, 189, 248, ${0.42 * dimFactor})`,
        0.9,
        undefined,
        true,
        16
      );

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [statusRef, amplitudeRef, motionRef, uiEnergyRef, corePulseRef]);

  return <canvas ref={canvasRef} className="block w-full h-full pointer-events-none" />;
}
