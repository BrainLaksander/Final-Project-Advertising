import * as THREE from "three"

// ---------------------------------------------------------------------------
// Procedural textures (generated once, cached) – gives fabrics, leather,
// brushed metal and tortoise acetate a believable micro-surface.
// ---------------------------------------------------------------------------

const cache = new Map<string, THREE.Texture>()

function hash(x: number, y: number, seed: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453
  return s - Math.floor(s)
}

function valueNoise(x: number, y: number, seed: number, period: number) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const w = (v: number) => ((v % period) + period) % period
  const a = hash(w(xi), w(yi), seed)
  const b = hash(w(xi + 1), w(yi), seed)
  const c = hash(w(xi), w(yi + 1), seed)
  const d = hash(w(xi + 1), w(yi + 1), seed)
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function fbm(x: number, y: number, seed: number, basePeriod: number, octaves = 4) {
  let amp = 0.5
  let sum = 0
  let freq = 1
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 13, basePeriod * freq)
    amp *= 0.5
    freq *= 2
  }
  return sum
}

type HeightFn = (x: number, y: number, size: number) => number

function heightToNormalTexture(key: string, size: number, heightFn: HeightFn, strength: number) {
  const cached = cache.get(key)
  if (cached) return cached
  const h = new Float32Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = heightFn(x, y, size)
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const img = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)]
      const r = h[y * size + ((x + 1) % size)]
      const u = h[((y - 1 + size) % size) * size + x]
      const d = h[((y + 1) % size) * size + x]
      const nx = (l - r) * strength
      const ny = (u - d) * strength
      const nz = 1
      const len = Math.hypot(nx, ny, nz)
      const i = (y * size + x) * 4
      img.data[i] = ((nx / len) * 0.5 + 0.5) * 255
      img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255
      img.data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.NoColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  cache.set(key, tex)
  return tex
}

/** Cotton twill / oxford weave. */
export function fabricNormal(kind: "twill" | "oxford" | "fleece" | "felt" | "rib" | "wool" = "twill") {
  const size = 256
  return heightToNormalTexture(
    `fabric-${kind}`,
    size,
    (x, y) => {
      const n = fbm(x / 16, y / 16, 3, size / 16, 3)
      switch (kind) {
        case "oxford": {
          const warp = Math.sin((x / size) * Math.PI * 2 * 48) * 0.5 + 0.5
          const weft = Math.sin((y / size) * Math.PI * 2 * 48) * 0.5 + 0.5
          return (warp * 0.5 + weft * 0.5) * 0.7 + n * 0.3
        }
        case "fleece":
          return fbm(x / 4, y / 4, 9, size / 4, 4) * 0.8 + n * 0.2
        case "felt":
          return fbm(x / 3, y / 3, 21, size / 3, 3) * 0.6 + n * 0.4
        case "rib": {
          const rib = Math.abs(Math.sin((x / size) * Math.PI * 2 * 32))
          return rib * 0.85 + n * 0.15
        }
        case "wool": {
          const d = Math.sin(((x + y) / size) * Math.PI * 2 * 40) * 0.5 + 0.5
          const e = Math.sin(((x - y) / size) * Math.PI * 2 * 40) * 0.5 + 0.5
          return d * 0.35 + e * 0.35 + n * 0.3
        }
        default: {
          const diag = Math.sin(((x + y * 2) / size) * Math.PI * 2 * 32) * 0.5 + 0.5
          return diag * 0.65 + n * 0.35
        }
      }
    },
    kind === "rib" ? 3.2 : kind === "felt" ? 1.2 : 2.2
  )
}

/** Fine pebbled leather grain. */
export function leatherNormal() {
  const size = 256
  return heightToNormalTexture(
    "leather",
    size,
    (x, y) => {
      const cells = fbm(x / 6, y / 6, 41, size / 6, 3)
      return Math.pow(cells, 1.6)
    },
    4
  )
}

/** Brushed metal (horizontal micro-scratches). */
export function brushedNormal() {
  const size = 256
  return heightToNormalTexture(
    "brushed",
    size,
    (x, y) => {
      const line = hash(0, y, 5) * 0.7 + hash(Math.floor(x / 64), y, 8) * 0.3
      return line
    },
    1.1
  )
}

/** Silicone sport band – very fine matte texture. */
export function siliconeNormal() {
  const size = 128
  return heightToNormalTexture("silicone", size, (x, y) => fbm(x / 2, y / 2, 61, size / 2, 2), 0.6)
}

/** Tortoise-shell / havana acetate colour map. */
export function tortoiseTexture(base: string, light: string) {
  const key = `tortoise-${base}-${light}`
  const cached = cache.get(key)
  if (cached) return cached
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const img = ctx.createImageData(size, size)
  const cBase = new THREE.Color(base)
  const cLight = new THREE.Color(light)
  const cDark = cBase.clone().multiplyScalar(0.35)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x / 22, y / 30, 77, size / 22, 4)
      const spots = fbm(x / 9 + 40, y / 12, 33, size / 9, 3)
      let c = cBase.clone().lerp(cLight, Math.max(0, (n - 0.45) * 2.4))
      if (spots < 0.36) c = c.lerp(cDark, Math.min(1, (0.36 - spots) * 6))
      const i = (y * size + x) * 4
      img.data[i] = Math.round(Math.min(1, c.r) * 255)
      img.data[i + 1] = Math.round(Math.min(1, c.g) * 255)
      img.data[i + 2] = Math.round(Math.min(1, c.b) * 255)
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  cache.set(key, tex)
  return tex
}

/** Draws a chronograph dial into a canvas texture (refreshable). */
export function makeDialCanvas(size = 512) {
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return { canvas, tex }
}

export function drawChronoDial(canvas: HTMLCanvasElement, dial: string, accent: string, metal: string) {
  const ctx = canvas.getContext("2d")!
  const s = canvas.width
  const c = s / 2
  ctx.clearRect(0, 0, s, s)
  // sunburst dial
  const grad = ctx.createRadialGradient(c * 0.85, c * 0.75, s * 0.02, c, c, s * 0.5)
  const d = new THREE.Color(dial)
  grad.addColorStop(0, `#${d.clone().offsetHSL(0, 0, 0.12).getHexString()}`)
  grad.addColorStop(1, `#${d.getHexString()}`)
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(c, c, c, 0, Math.PI * 2)
  ctx.fill()
  // sunburst rays
  ctx.save()
  ctx.globalAlpha = 0.06
  for (let i = 0; i < 180; i++) {
    ctx.strokeStyle = i % 2 ? "#ffffff" : "#000000"
    ctx.beginPath()
    ctx.moveTo(c, c)
    const a = (i / 180) * Math.PI * 2
    ctx.lineTo(c + Math.cos(a) * c, c + Math.sin(a) * c)
    ctx.stroke()
  }
  ctx.restore()
  // minute track
  ctx.strokeStyle = "rgba(255,255,255,0.75)"
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2
    const r0 = c * (i % 5 === 0 ? 0.8 : 0.88)
    ctx.lineWidth = i % 5 === 0 ? s * 0.004 : s * 0.0025
    ctx.beginPath()
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0)
    ctx.lineTo(c + Math.cos(a) * c * 0.93, c + Math.sin(a) * c * 0.93)
    ctx.stroke()
  }
  // applied hour indices (metal)
  for (let i = 0; i < 12; i++) {
    if (i === 3 || i === 6 || i === 9) continue
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2
    ctx.save()
    ctx.translate(c + Math.cos(a) * c * 0.7, c + Math.sin(a) * c * 0.7)
    ctx.rotate(a + Math.PI / 2)
    const g = ctx.createLinearGradient(-s * 0.012, 0, s * 0.012, 0)
    g.addColorStop(0, metal)
    g.addColorStop(0.5, "#ffffff")
    g.addColorStop(1, metal)
    ctx.fillStyle = g
    ctx.fillRect(-s * 0.012, -s * 0.05, s * 0.024, s * 0.1)
    ctx.restore()
  }
  // sub-dials
  for (const [ox, oy] of [
    [0.38, 0],
    [-0.38, 0],
    [0, 0.38],
  ]) {
    const x = c + ox * c
    const y = c + oy * c
    const r = c * 0.2
    const sg = ctx.createRadialGradient(x, y, 0, x, y, r)
    sg.addColorStop(0, `#${d.clone().offsetHSL(0, 0, -0.05).getHexString()}`)
    sg.addColorStop(1, `#${d.clone().offsetHSL(0, 0, -0.1).getHexString()}`)
    ctx.fillStyle = sg
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = "rgba(255,255,255,0.55)"
    ctx.lineWidth = s * 0.003
    ctx.stroke()
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(x + Math.cos(a) * r * 0.75, y + Math.sin(a) * r * 0.75)
      ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92)
      ctx.stroke()
    }
  }
  // brand
  ctx.fillStyle = "rgba(255,255,255,0.9)"
  ctx.font = `600 ${s * 0.045}px 'Manrope', sans-serif`
  ctx.textAlign = "center"
  ctx.fillText("VISIONFIT", c, c - c * 0.36)
  ctx.fillStyle = accent
  ctx.font = `500 ${s * 0.028}px 'Manrope', sans-serif`
  ctx.fillText("CHRONOGRAPH", c, c - c * 0.27)
}

export function drawSmartFace(canvas: HTMLCanvasElement, accent: string) {
  const ctx = canvas.getContext("2d")!
  const w = canvas.width
  const h = canvas.height
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, w, h)
  const now = new Date()
  const cx = w / 2
  // activity rings
  const rings = [
    { r: 0.36, c: "#fa114f", p: 0.72 },
    { r: 0.29, c: "#a6ff00", p: 0.55 },
    { r: 0.22, c: "#00e0ff", p: 0.83 },
  ]
  const cy = h * 0.62
  for (const ring of rings) {
    ctx.lineCap = "round"
    ctx.lineWidth = w * 0.055
    ctx.strokeStyle = ring.c + "33"
    ctx.beginPath()
    ctx.arc(cx, cy, w * ring.r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = ring.c
    ctx.beginPath()
    ctx.arc(cx, cy, w * ring.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ring.p)
    ctx.stroke()
  }
  ctx.fillStyle = "#ffffff"
  ctx.textAlign = "center"
  ctx.font = `700 ${w * 0.2}px 'Manrope', sans-serif`
  const hh = String(now.getHours()).padStart(2, "0")
  const mm = String(now.getMinutes()).padStart(2, "0")
  ctx.fillText(`${hh}:${mm}`, cx, h * 0.25)
  ctx.fillStyle = accent
  ctx.font = `600 ${w * 0.065}px 'Manrope', sans-serif`
  ctx.fillText(
    now.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" }).toUpperCase(),
    cx,
    h * 0.33
  )
}

