import * as THREE from "three"

// ---------------------------------------------------------------------------
// Low-level procedural geometry helpers (all units are centimetres)
// ---------------------------------------------------------------------------

export type Profile = [number, number][]

/** Closed circle profile. */
export function circleProfile(r: number, seg = 12): Profile {
  const out: Profile = []
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2
    out.push([Math.cos(a) * r, Math.sin(a) * r])
  }
  return out
}

/** Closed ellipse profile (a along px / binormal, b along py / normal). */
export function ellipseProfile(a: number, b: number, seg = 14): Profile {
  const out: Profile = []
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * Math.PI * 2
    out.push([Math.cos(t) * a, Math.sin(t) * b])
  }
  return out
}

/** Closed rounded-rectangle profile (w along px, h along py). */
export function roundedRectProfile(w: number, h: number, r: number, cornerSeg = 4): Profile {
  const out: Profile = []
  const hw = w / 2
  const hh = h / 2
  const rr = Math.min(r, hw, hh)
  const corners: [number, number, number][] = [
    [hw - rr, hh - rr, 0],
    [-hw + rr, hh - rr, Math.PI / 2],
    [-hw + rr, -hh + rr, Math.PI],
    [hw - rr, -hh + rr, (3 * Math.PI) / 2],
  ]
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= cornerSeg; i++) {
      const a = start + (i / cornerSeg) * (Math.PI / 2)
      out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr])
    }
  }
  return out
}

export interface SweepOptions {
  /** Initial "up" reference used to build the rotation-minimising frame. */
  up?: THREE.Vector3
  /** Treat the path as a closed loop. */
  closed?: boolean
  /** Per-station profile scale. Return a number or [sx, sy]. t in [0,1]. */
  scale?: (t: number) => number | [number, number]
  /** Add flat caps at both ends (open paths only). */
  caps?: boolean
  /** UV repeat along the path (u) – defaults to path length / 4cm. */
  uRepeat?: number
}

/**
 * Sweeps a closed 2D profile along a 3D poly-line using parallel-transport
 * frames (no twisting). Produces smooth normals and UVs.
 */
export function sweep(path: THREE.Vector3[], profile: Profile, opts: SweepOptions = {}): THREE.BufferGeometry {
  const closed = !!opts.closed
  const n = path.length
  const m = profile.length
  const tangents: THREE.Vector3[] = []
  for (let i = 0; i < n; i++) {
    let prev = path[i - 1]
    let next = path[i + 1]
    if (closed) {
      prev = path[(i - 1 + n) % n]
      next = path[(i + 1) % n]
    }
    const t = new THREE.Vector3()
    if (prev && next) t.subVectors(next, prev)
    else if (next) t.subVectors(next, path[i])
    else t.subVectors(path[i], prev!)
    tangents.push(t.normalize())
  }
  const up = (opts.up || new THREE.Vector3(0, 1, 0)).clone()
  const normals: THREE.Vector3[] = []
  const binormals: THREE.Vector3[] = []
  let nrm = up.clone().sub(tangents[0].clone().multiplyScalar(up.dot(tangents[0])))
  if (nrm.lengthSq() < 1e-6) nrm = new THREE.Vector3(1, 0, 0)
  nrm.normalize()
  for (let i = 0; i < n; i++) {
    const t = tangents[i]
    nrm = nrm.clone().sub(t.clone().multiplyScalar(nrm.dot(t))).normalize()
    normals.push(nrm.clone())
    binormals.push(new THREE.Vector3().crossVectors(t, nrm).normalize())
  }

  // cumulative path length for UVs
  const lengths = [0]
  for (let i = 1; i < n; i++) lengths.push(lengths[i - 1] + path[i].distanceTo(path[i - 1]))
  const total = lengths[n - 1] || 1
  const uRepeat = opts.uRepeat ?? Math.max(1, total / 4)

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const cols = m + 1
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? lengths[i] / total : 0
    const s = opts.scale ? opts.scale(t) : 1
    const sx = Array.isArray(s) ? s[0] : s
    const sy = Array.isArray(s) ? s[1] : s
    for (let j = 0; j <= m; j++) {
      const [px, py] = profile[j % m]
      const p = path[i].clone()
        .addScaledVector(binormals[i], px * sx)
        .addScaledVector(normals[i], py * sy)
      positions.push(p.x, p.y, p.z)
      uvs.push(t * uRepeat, j / m)
    }
  }
  const rows = closed ? n : n - 1
  for (let i = 0; i < rows; i++) {
    const i2 = (i + 1) % n
    for (let j = 0; j < m; j++) {
      const a = i * cols + j
      const b = i2 * cols + j
      const c = i2 * cols + j + 1
      const d = i * cols + j + 1
      indices.push(a, b, d, b, c, d)
    }
  }
  if (opts.caps && !closed) {
    for (const [stationIdx, flip] of [
      [0, true],
      [n - 1, false],
    ] as const) {
      const centerIdx = positions.length / 3
      const c = path[stationIdx]
      positions.push(c.x, c.y, c.z)
      uvs.push(0.5, 0.5)
      for (let j = 0; j < m; j++) {
        const a = stationIdx * cols + j
        const b = stationIdx * cols + j + 1
        if (flip) indices.push(centerIdx, b, a)
        else indices.push(centerIdx, a, b)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/** Parametric grid surface (u around, v along). */
export function surface(
  uSeg: number,
  vSeg: number,
  fn: (u: number, v: number, target: THREE.Vector3) => void,
  opts: { closedU?: boolean; uvScale?: [number, number] } = {}
): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const tmp = new THREE.Vector3()
  const [us, vs] = opts.uvScale || [1, 1]
  for (let j = 0; j <= vSeg; j++) {
    const v = j / vSeg
    for (let i = 0; i <= uSeg; i++) {
      const u = i / uSeg
      fn(opts.closedU && i === uSeg ? 0 : u, v, tmp)
      positions.push(tmp.x, tmp.y, tmp.z)
      uvs.push(u * us, v * vs)
    }
  }
  const cols = uSeg + 1
  for (let j = 0; j < vSeg; j++) {
    for (let i = 0; i < uSeg; i++) {
      const a = j * cols + i
      const b = (j + 1) * cols + i
      const c = (j + 1) * cols + i + 1
      const d = j * cols + i + 1
      indices.push(a, b, d, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  if (opts.closedU) fixSeamNormals(geo, uSeg, vSeg)
  return geo
}

/** Average normals across the u-seam of a closed grid so no hard line appears. */
function fixSeamNormals(geo: THREE.BufferGeometry, uSeg: number, vSeg: number) {
  const nrm = geo.getAttribute("normal") as THREE.BufferAttribute
  const cols = uSeg + 1
  for (let j = 0; j <= vSeg; j++) {
    const a = j * cols
    const b = j * cols + uSeg
    const x = nrm.getX(a) + nrm.getX(b)
    const y = nrm.getY(a) + nrm.getY(b)
    const z = nrm.getZ(a) + nrm.getZ(b)
    const l = Math.hypot(x, y, z) || 1
    nrm.setXYZ(a, x / l, y / l, z / l)
    nrm.setXYZ(b, x / l, y / l, z / l)
  }
  nrm.needsUpdate = true
}

/** Signed power helper for super-ellipses. */
export function spow(v: number, p: number) {
  return Math.sign(v) * Math.pow(Math.abs(v), p)
}

export function smoothstep(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

/** Offsets a closed 2D polygon outward along vertex normals by a per-vertex distance. */
export function offsetPolygon(pts: THREE.Vector2[], dist: (p: THREE.Vector2, i: number) => number): THREE.Vector2[] {
  const n = pts.length
  // orientation: positive area = CCW
  let area = 0
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    area += a.x * b.y - b.x * a.y
  }
  const sign = area > 0 ? 1 : -1
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + n) % n]
    const next = pts[(i + 1) % n]
    const t = new THREE.Vector2().subVectors(next, prev).normalize()
    // outward normal for CCW polygon is (t.y, -t.x)
    const nrm = new THREE.Vector2(t.y, -t.x).multiplyScalar(sign)
    return p.clone().addScaledVector(nrm, dist(p, i))
  })
}

/** Bends geometry backwards (face-wrap) : z -= k * x^2 (applied in place). */
export function bendWrap(geo: THREE.BufferGeometry, k: number, centerX = 0) {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - centerX
    pos.setZ(i, pos.getZ(i) - k * x * x)
  }
  pos.needsUpdate = true
  geo.computeVertexNormals()
}

/** Makes a closed path from sampling a function. */
export function samplePath(n: number, fn: (t: number) => THREE.Vector3, closed = false): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  const count = closed ? n : n + 1
  for (let i = 0; i < count; i++) out.push(fn(i / n))
  return out
}

/** Smooth a coarse control polyline with a Catmull-Rom spline. */
export function spline(points: THREE.Vector3[], samples = 40, closed = false): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(points, closed, "centripetal")
  return curve.getPoints(samples)
}

