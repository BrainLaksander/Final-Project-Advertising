import * as THREE from "three"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { Model3DType } from "../data/products"
import {
  bendWrap,
  circleProfile,
  ellipseProfile,
  lerp,
  offsetPolygon,
  roundedRectProfile,
  smoothstep,
  spline,
  spow,
  surface,
  sweep,
} from "./geometry"
import {
  brushedNormal,
  drawChronoDial,
  drawSmartFace,
  fabricNormal,
  leatherNormal,
  makeDialCanvas,
  siliconeNormal,
  tortoiseTexture,
} from "./textures"

// ===========================================================================
// PHOTOREALISTIC PROCEDURAL PRODUCT MODELS
// ---------------------------------------------------------------------------
// Every model is authored in real-world CENTIMETRES.
//  • Eyewear & headwear live in MediaPipe's canonical face space
//    (origin ≈ head centre, +x = camera right, +y up, +z towards camera).
//  • Apparel lives in torso space (origin = midpoint between shoulder joints).
//  • Watches live in wrist space (origin = wrist centre, +y towards the hand,
//    +z = back of the wrist where the dial sits).
// ===========================================================================

export type ModelKind = "eyewear" | "headwear" | "apparel" | "watch"

export interface ModelColors {
  primary: string
  secondary: string
  detail: string
  variantName: string
}

export interface SleeveRig {
  upper: THREE.Group
  lower?: THREE.Group
  side: 1 | -1
  upperLength: number
}

export interface BuiltModel {
  root: THREE.Group
  kind: ModelKind
  sleeves?: SleeveRig[]
  /** Called every frame (animated dials etc.) */
  update?: (timeMs: number) => void
  dispose: () => void
}

export function kindOfModel(type: Model3DType): ModelKind {
  if (type === "wayfarer" || type === "aviator" || type === "round") return "eyewear"
  if (type === "cap" || type === "bucket" || type === "fedora") return "headwear"
  if (type === "shirt" || type === "hoodie" || type === "blazer") return "apparel"
  return "watch"
}

/**
 * Converts a catalogue size factor into a physically-correct dimension ratio.
 * (e.g. eyewear S/M/L = 132/140/148 mm  → 0.943 / 1 / 1.057)
 */
export function realSizeRatio(kind: ModelKind, scaleFactor: number) {
  const k = kind === "eyewear" ? 0.7 : kind === "headwear" ? 0.5 : kind === "apparel" ? 0.75 : 1.0
  return 1 + (scaleFactor - 1) * k
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
function col(c: string) {
  return new THREE.Color(c)
}

function lighten(c: string, amt: number) {
  const out = col(c)
  out.offsetHSL(0, 0, amt)
  return out
}

function acetateMat(color: string, variantName: string) {
  const isTortoise = /tortoise|havana/i.test(variantName)
  return new THREE.MeshPhysicalMaterial({
    color: isTortoise ? 0xffffff : col(color),
    map: isTortoise ? tortoiseTexture(color, "#d9a35b") : null,
    roughness: 0.22,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.1,
  })
}

function metalMat(color: string, roughness = 0.22, brushed = false) {
  const m = new THREE.MeshPhysicalMaterial({
    color: col(color).lerp(new THREE.Color("#ffffff"), 0.12),
    metalness: 1,
    roughness,
    envMapIntensity: 1.35,
    clearcoat: 0.3,
    clearcoatRoughness: 0.1,
  })
  if (brushed) {
    m.normalMap = brushedNormal()
    m.normalScale.set(0.25, 0.25)
  }
  return m
}

function fabricMat(color: string, kind: Parameters<typeof fabricNormal>[0], repeat = 6) {
  const nm = fabricNormal(kind).clone()
  nm.needsUpdate = true
  nm.repeat.set(repeat, repeat)
  return new THREE.MeshPhysicalMaterial({
    color: col(color),
    roughness: kind === "felt" ? 0.88 : 0.93,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.65,
    sheenColor: lighten(color, 0.18),
    normalMap: nm,
    normalScale: new THREE.Vector2(0.55, 0.55),
    side: THREE.DoubleSide,
    envMapIntensity: 0.7,
  })
}

function innerFabric(color: string) {
  return new THREE.MeshStandardMaterial({
    color: col(color).multiplyScalar(0.55),
    roughness: 1,
    side: THREE.BackSide,
  })
}

function lensTintMat() {
  return new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    transparent: true,
    roughness: 0.04,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    envMapIntensity: 0.6,
  })
}

/** Additive reflection layer – gives lenses believable sky / studio AR optical coating reflections. */
function lensReflectionMat() {
  return new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    roughness: 0.025,
    metalness: 0.05,
    ior: 1.58,
    reflectivity: 1,
    specularIntensity: 1,
    specularColor: new THREE.Color("#e0f2fe"),
    clearcoat: 1,
    clearcoatRoughness: 0.015,
    envMapIntensity: 2.85,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  })
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, name = "") {
  const m = new THREE.Mesh(geo, mat)
  m.name = name
  m.castShadow = true
  m.receiveShadow = false
  return m
}

function disposeGroup(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.geometry?.dispose()
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) {
        const anyMat = mat as THREE.MeshStandardMaterial
        // cached procedural textures are shared – only dispose per-model maps
        if (anyMat.map && (anyMat.map as THREE.Texture & { userData: { own?: boolean } }).userData?.own)
          anyMat.map.dispose()
        mat.dispose()
      }
    }
  })
}

// ===========================================================================
// EYEWEAR
// ===========================================================================
type EyewearStyle = "wayfarer" | "aviator" | "round"

interface EyewearSpec {
  lensW: number
  lensH: number
  bridge: number
  metal: boolean
  wrap: number
  lensAlphaTop: number
  lensAlphaBottom: number
  lensTint: string
}

function eyewearSpec(style: EyewearStyle, colors: ModelColors): EyewearSpec {
  switch (style) {
    case "aviator":
      return {
        lensW: 5.75,
        lensH: 4.95,
        bridge: 1.5,
        metal: true,
        wrap: 0.014,
        lensAlphaTop: 0.82,
        lensAlphaBottom: 0.38,
        lensTint: col("#2b2f2a").lerp(col(colors.detail), 0.18).getStyle(),
      }
    case "round":
      return {
        lensW: 4.75,
        lensH: 4.55,
        bridge: 2.1,
        metal: false,
        wrap: 0.012,
        lensAlphaTop: 0.14,
        lensAlphaBottom: 0.1,
        lensTint: col("#d9e6f2").lerp(col(colors.detail), 0.25).getStyle(),
      }
    default:
      return {
        lensW: 5.05,
        lensH: 4.1,
        bridge: 1.9,
        metal: false,
        wrap: 0.017,
        lensAlphaTop: 0.9,
        lensAlphaBottom: 0.72,
        lensTint: col("#1f2a24").lerp(col(colors.detail), 0.1).getStyle(),
      }
  }
}

/** Lens outline, centred at origin, outer (temporal) side = +x, CCW. */
function lensOutline(style: EyewearStyle, w: number, h: number, n = 96): THREE.Vector2[] {
  const a = w / 2
  const b = h / 2
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2
    const c = Math.cos(t)
    const s = Math.sin(t)
    let x: number
    let y: number
    if (style === "wayfarer") {
      x = a * spow(c, 2 / 3.1)
      y = b * spow(s, 2 / 3.1)
      if (y < 0) x *= 1 - 0.17 * (-y / b)
      if (y > 0 && x > 0) y += 0.12 * b * (x / a) * (y / b)
      if (y < 0 && x < 0) y *= 0.9
    } else if (style === "aviator") {
      x = a * spow(c, 2 / 2.25)
      y = b * spow(s, 2 / 2.25)
      if (y > 0) y *= 0.8
      if (y < 0) {
        y *= 1.08
        if (x > 0) y -= 0.16 * b * (x / a) * (-y / b)
        if (x < 0) x *= 0.86
      }
    } else {
      x = a * c
      y = b * s
      if (y > 0) y *= 0.97
    }
    pts.push(new THREE.Vector2(x, y))
  }
  return pts
}

function mirrorOutline(pts: THREE.Vector2[]) {
  return pts.map((p) => new THREE.Vector2(-p.x, p.y)).reverse()
}

function buildEyewear(style: EyewearStyle, colors: ModelColors, sizeRatio: number): BuiltModel {
  const spec = eyewearSpec(style, colors)
  const root = new THREE.Group()
  root.name = "eyewear"
  const front = new THREE.Group()
  front.name = "eyewear-front"

  const lensW = spec.lensW * sizeRatio
  const lensH = spec.lensH * sizeRatio
  const bridge = spec.bridge * sizeRatio
  const cx = lensW / 2 + bridge / 2
  const depth = spec.metal ? 0.18 : 0.52

  const frameMat = spec.metal ? metalMat(colors.primary, 0.2) : acetateMat(colors.primary, colors.variantName)
  const accentMetal = metalMat(spec.metal ? colors.secondary : "#c8ccd2", 0.25)
  const tintMat = lensTintMat()
  const reflMat = lensReflectionMat()

  const baseLens = lensOutline(style, lensW, lensH)
  let outerMaxX = 0

  for (const side of [1, -1] as const) {
    const lens = side === 1 ? baseLens : mirrorOutline(baseLens)
    const lensAt = lens.map((p) => new THREE.Vector2(p.x + side * cx, p.y))

    // ---- rim ----
    if (spec.metal) {
      const path = lensAt.map((p) => new THREE.Vector3(p.x, p.y, 0))
      const rim = sweep(path, circleProfile(0.085, 10), { closed: true, up: new THREE.Vector3(0, 0, 1) })
      bendWrap(rim, spec.wrap)
      front.add(mesh(rim, frameMat, "rim"))
      for (const p of lensAt) outerMaxX = Math.max(outerMaxX, Math.abs(p.x) + 0.09)
    } else {
      const rimTop = style === "wayfarer" ? 0.8 : 0.46
      const rimSide = style === "wayfarer" ? 0.5 : 0.44
      const rimBottom = style === "wayfarer" ? 0.42 : 0.44
      const outer = offsetPolygon(lensAt, (p) => {
        const ny = (p.y + lensH / 2) / lensH
        const temporal = side * (p.x - side * cx) > lensW * 0.3 ? 0.12 : 0
        return lerp(rimBottom, rimTop, smoothstep(0.35, 1, ny)) * (ny < 0.35 ? 1 : 1) + (ny > 0.25 && ny < 0.75 ? rimSide - 0.44 : 0) + temporal
      })
      for (const p of outer) outerMaxX = Math.max(outerMaxX, Math.abs(p.x))
      const shape = new THREE.Shape(outer)
      shape.holes.push(new THREE.Path(lensAt))
      let rimGeo: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.09,
        bevelSize: 0.07,
        bevelSegments: 4,
        curveSegments: 4,
      })
      rimGeo.translate(0, 0, -depth / 2)
      bendWrap(rimGeo, spec.wrap)
      rimGeo = toCreasedNormals(rimGeo, 0.7)
      front.add(mesh(rimGeo, frameMat, "rim"))
    }

    // ---- lens (curved, gradient tinted) ----
    const lensShape = new THREE.Shape(lensAt.map((p) => p.clone()))
    const lensGeo = new THREE.ShapeGeometry(lensShape, 1)
    const pos = lensGeo.getAttribute("position") as THREE.BufferAttribute
    const colorsArr: number[] = []
    const tint = col(spec.lensTint)
    const R2 = (lensW / 2) * (lensW / 2) + (lensH / 2) * (lensH / 2)
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i) - side * cx
      const ly = pos.getY(i)
      pos.setZ(i, 0.028 * (R2 - (lx * lx + ly * ly)) * 0.5 + (spec.metal ? 0 : 0.02))
      const ty = (ly + lensH / 2) / lensH
      const alpha = lerp(spec.lensAlphaBottom, spec.lensAlphaTop, ty)
      colorsArr.push(tint.r, tint.g, tint.b, alpha)
    }
    lensGeo.setAttribute("color", new THREE.Float32BufferAttribute(colorsArr, 4))
    bendWrap(lensGeo, spec.wrap)
    const lensMesh = mesh(lensGeo, tintMat, "lens")
    lensMesh.castShadow = false
    lensMesh.renderOrder = 2
    front.add(lensMesh)
    const refl = mesh(lensGeo.clone(), reflMat, "lens-reflection")
    refl.castShadow = false
    refl.position.z = 0.01
    refl.renderOrder = 3
    front.add(refl)
  }

  // ---- bridge ----
  if (spec.metal) {
    const top = spline(
      [
        new THREE.Vector3(-cx + lensW * 0.18, lensH * 0.38, 0),
        new THREE.Vector3(0, lensH * 0.4, 0.02),
        new THREE.Vector3(cx - lensW * 0.18, lensH * 0.38, 0),
      ],
      24
    )
    const topGeo = sweep(top, circleProfile(0.075, 10), { up: new THREE.Vector3(0, 0, 1) })
    bendWrap(topGeo, spec.wrap)
    front.add(mesh(topGeo, frameMat, "bridge-top"))
    const low = spline(
      [
        new THREE.Vector3(-bridge / 2 - 0.25, lensH * 0.12, 0),
        new THREE.Vector3(0, lensH * 0.22, 0.05),
        new THREE.Vector3(bridge / 2 + 0.25, lensH * 0.12, 0),
      ],
      24
    )
    const lowGeo = sweep(low, circleProfile(0.08, 10), { up: new THREE.Vector3(0, 0, 1) })
    bendWrap(lowGeo, spec.wrap)
    front.add(mesh(lowGeo, frameMat, "bridge-low"))

    // nose pads + pad arms
    const padMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      roughness: 0.15,
      transmission: 0,
      transparent: true,
      opacity: 0.55,
      clearcoat: 1,
    })
    for (const side of [1, -1] as const) {
      const pad = mesh(new THREE.SphereGeometry(1, 20, 14), padMat, "nose-pad")
      pad.scale.set(0.32, 0.62, 0.14)
      pad.position.set(side * (bridge / 2 + 0.05), -lensH * 0.08, -0.85)
      pad.rotation.set(0.15, side * 0.55, 0)
      front.add(pad)
      const armPath = spline(
        [
          new THREE.Vector3(side * (bridge / 2 + 0.4), lensH * 0.12, 0),
          new THREE.Vector3(side * (bridge / 2 + 0.25), 0.02, -0.4),
          new THREE.Vector3(side * (bridge / 2 + 0.1), -lensH * 0.06, -0.78),
        ],
        12
      )
      front.add(mesh(sweep(armPath, circleProfile(0.035, 6)), accentMetal, "pad-arm"))
    }
  } else {
    const hw = bridge / 2 + 0.55
    const top = style === "wayfarer" ? lensH * 0.5 + 0.55 : lensH * 0.32 + 0.45
    const bottom = style === "wayfarer" ? lensH * 0.12 : lensH * 0.05
    const shape = new THREE.Shape()
    shape.moveTo(-hw, top)
    shape.lineTo(hw, top)
    shape.lineTo(hw, bottom)
    shape.quadraticCurveTo(0, bottom + (style === "round" ? 0.75 : 0.45), -hw, bottom)
    shape.closePath()
    let bridgeGeo: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 4,
      curveSegments: 16,
    })
    bridgeGeo.translate(0, 0, -depth / 2)
    bendWrap(bridgeGeo, spec.wrap)
    bridgeGeo = toCreasedNormals(bridgeGeo, 0.7)
    front.add(mesh(bridgeGeo, frameMat, "bridge"))

    // sculpted acetate nose pads (moulded)
    for (const side of [1, -1] as const) {
      const pad = mesh(new THREE.SphereGeometry(1, 18, 12), frameMat, "nose-pad")
      pad.scale.set(0.22, 0.75, 0.32)
      pad.position.set(side * (bridge / 2 + 0.08), -lensH * 0.05, -depth / 2 - 0.12)
      pad.rotation.set(0.1, side * 0.4, 0)
      front.add(pad)
    }

    // signature rivets
    if (style === "wayfarer") {
      for (const side of [1, -1] as const) {
        for (const dx of [0, -0.42]) {
          const rivet = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 16), accentMetal, "rivet")
          const x = side * (cx + lensW * 0.42 + dx * side * 1)
          const y = lensH * 0.5 + 0.28
          rivet.rotation.x = Math.PI / 2
          rivet.position.set(x, y, depth / 2 + 0.095 - spec.wrap * x * x)
          front.add(rivet)
        }
      }
    }
  }

  // ---- endpieces & hinges ----
  const hingeLocalX = outerMaxX + (spec.metal ? 0.18 : 0.05)
  const hingeLocalY = spec.metal ? lensH * 0.3 : lensH * 0.36
  for (const side of [1, -1] as const) {
    const ep = new THREE.BoxGeometry(spec.metal ? 0.55 : 0.45, spec.metal ? 0.28 : 0.62, spec.metal ? 0.3 : 0.75)
    const epMesh = mesh(ep, frameMat, "endpiece")
    const x = side * (hingeLocalX - 0.12)
    epMesh.position.set(x, hingeLocalY, -0.22 - spec.wrap * x * x)
    epMesh.rotation.y = side * 0.35
    front.add(epMesh)
    const hingeBarrel = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.42, 12), accentMetal, "hinge")
    hingeBarrel.position.set(side * hingeLocalX, hingeLocalY, -0.6 - spec.wrap * hingeLocalX * hingeLocalX)
    front.add(hingeBarrel)
  }

  // Front placement on the canonical face (lens centre slightly below pupil, bridge on sellion)
  const frontZ = spec.metal ? 6.0 : 5.95
  const frontY = style === "aviator" ? 2.25 : 2.38
  front.position.set(0, frontY, frontZ)
  front.rotation.x = 0.13 // pantoscopic tilt
  front.updateMatrix()
  root.add(front)

  // ---- temples ----
  const templeMat = spec.metal ? metalMat(colors.primary, 0.22) : frameMat
  const tipMat = spec.metal ? acetateMat(colors.secondary, "solid") : frameMat
  for (const side of [1, -1] as const) {
    const hingeLocal = new THREE.Vector3(
      side * hingeLocalX,
      hingeLocalY,
      -0.6 - spec.wrap * hingeLocalX * hingeLocalX
    ).applyMatrix4(front.matrix)
    const earX = Math.max(7.9, Math.abs(hingeLocal.x) + 0.45)
    const H = hingeLocal
    const ctrl = [
      H.clone(),
      new THREE.Vector3(side * (Math.abs(H.x) + 0.2), H.y - 0.02, H.z - 0.8),
      new THREE.Vector3(side * (earX - 0.25), H.y - 0.12, 1.2),
      new THREE.Vector3(side * earX, 2.85, -1.4),
      new THREE.Vector3(side * earX, 2.7, -2.7),
      new THREE.Vector3(side * (earX - 0.1), 2.3, -3.65),
      new THREE.Vector3(side * (earX - 0.45), 1.5, -4.45),
      new THREE.Vector3(side * (earX - 0.85), 0.85, -4.8),
    ]
    const path = spline(ctrl, 64)
    if (spec.metal) {
      const wire = sweep(path.slice(0, 44), circleProfile(0.07, 8), { caps: true })
      root.add(mesh(wire, templeMat, "temple"))
      const tip = sweep(path.slice(40), circleProfile(0.15, 10), {
        caps: true,
        scale: (t) => lerp(0.85, 1, Math.sin(t * Math.PI)),
      })
      root.add(mesh(tip, tipMat, "temple-tip"))
    } else {
      const prof = roundedRectProfile(0.34, 0.66, 0.12, 3)
      const geo = sweep(path, prof, {
        caps: true,
        scale: (t) => [lerp(1, 0.82, t), lerp(1, 0.58, smoothstep(0, 0.7, t))],
      })
      root.add(mesh(geo, templeMat, "temple"))
      // metal core wire visible inside acetate shine
      if (style === "wayfarer") {
        const rivet = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 14), accentMetal, "temple-rivet")
        const p = path[6]
        rivet.position.set(p.x + side * 0.18, p.y, p.z)
        rivet.rotation.z = Math.PI / 2
        root.add(rivet)
      }
    }
  }

  return {
    root,
    kind: "eyewear",
    dispose: () => disposeGroup(root),
  }
}

// ===========================================================================
// HEADWEAR
// ===========================================================================
type HatStyle = "cap" | "bucket" | "fedora"

function buildHeadwear(style: HatStyle, colors: ModelColors, sizeRatio: number): BuiltModel {
  const root = new THREE.Group()
  root.name = "headwear"
  const hat = new THREE.Group()
  root.add(hat)

  // Band ellipse sits on hair (≈ +0.6 cm over scalp) — circumference ≈ 57 cm for M
  const a = 8.3 * sizeRatio
  const b = 9.9 * sizeRatio
  const cz = -3.75
  const fabricKind = style === "fedora" ? "felt" : style === "bucket" ? "twill" : "twill"
  const mainMat = fabricMat(colors.primary, fabricKind, style === "fedora" ? 4 : 7)
  const underMat = fabricMat(colors.secondary, "twill", 7)
  const stitchMat = new THREE.MeshStandardMaterial({ color: col(colors.detail), roughness: 0.8 })
  const crownInner = innerFabric(colors.secondary)

  const H = style === "fedora" ? 11.8 : style === "bucket" ? 8.6 : 10.2
  const p = style === "bucket" ? 4.2 : style === "fedora" ? 3.0 : 2.5

  const crownPoint = (theta: number, v: number, out: THREE.Vector3, inflate = 0) => {
    const phi = v * (Math.PI / 2)
    let r = Math.pow(Math.max(0, Math.cos(phi)), 2 / p)
    let y = H * Math.pow(Math.sin(phi), 2 / p)
    const front = Math.max(0, Math.cos(theta))
    if (style === "bucket") r *= 1 - 0.1 * Math.sin(phi)
    if (style === "cap") {
      // structured front panels a touch taller, slight forward apex
      y *= 1 + 0.05 * front
    }
    if (style === "fedora") {
      // teardrop pinch at the front + centre dent
      r *= 1 - 0.16 * smoothstep(0.35, 1, v) * front * front
      const dent = 2.1 * Math.exp(-(r * r) / 0.18) * smoothstep(0.6, 1, v)
      y -= dent
      r *= 1 - 0.05 * smoothstep(0.5, 1, v)
    }
    const ax = (a + inflate) * r
    const bz = (b + inflate) * r
    out.set(ax * Math.sin(theta), y, cz + (style === "cap" ? 0.6 * Math.sin(phi) : 0) + bz * Math.cos(theta))
  }

  const crownGeo = surface(
    96,
    40,
    (u, v, t) => crownPoint(u * Math.PI * 2 - Math.PI, v, t),
    { closedU: true, uvScale: [6, 3] }
  )
  hat.add(mesh(crownGeo, mainMat, "crown"))
  const innerGeo = crownGeo.clone()
  hat.add(new THREE.Mesh(innerGeo, crownInner))

  // band edge (rolled seam)
  const bandPath = Array.from({ length: 96 }, (_, i) => {
    const th = (i / 96) * Math.PI * 2 - Math.PI
    return new THREE.Vector3(a * Math.sin(th), 0.05, cz + b * Math.cos(th))
  })
  hat.add(mesh(sweep(bandPath, circleProfile(0.16, 8), { closed: true }), underMat, "band"))

  if (style === "cap") {
    // panel seams (6-panel)
    for (let k = 0; k < 6; k++) {
      const th = (k / 6) * Math.PI * 2 - Math.PI
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 30; i++) {
        const v = (i / 30) * 0.985
        const pt = new THREE.Vector3()
        crownPoint(th, v, pt, 0.06)
        pts.push(pt)
      }
      hat.add(mesh(sweep(pts, circleProfile(0.07, 6)), underMat, "seam"))
    }
    // top button
    const apex = new THREE.Vector3()
    crownPoint(0, 1, apex)
    const btn = mesh(new THREE.SphereGeometry(0.72, 20, 12), mainMat, "button")
    btn.scale.set(1, 0.45, 1)
    btn.position.copy(apex).add(new THREE.Vector3(0, 0.15, 0))
    hat.add(btn)
    // eyelets
    for (let k = 0; k < 6; k++) {
      const th = (k / 6) * Math.PI * 2 - Math.PI + Math.PI / 6
      const pt = new THREE.Vector3()
      crownPoint(th, 0.72, pt, 0.04)
      const ring = mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 18), stitchMat, "eyelet")
      ring.position.copy(pt)
      ring.lookAt(pt.clone().add(new THREE.Vector3(pt.x, pt.y - 4, pt.z - cz)))
      hat.add(ring)
    }
    // embroidered front emblem (raised)
    const emblem = new THREE.Shape()
    emblem.moveTo(-1.6, 1.2)
    emblem.lineTo(-0.95, 1.2)
    emblem.lineTo(0, -0.7)
    emblem.lineTo(0.95, 1.2)
    emblem.lineTo(1.6, 1.2)
    emblem.lineTo(0.35, -1.25)
    emblem.lineTo(-0.35, -1.25)
    emblem.closePath()
    const emGeo = new THREE.ExtrudeGeometry(emblem, {
      depth: 0.12,
      bevelEnabled: true,
      bevelSize: 0.05,
      bevelThickness: 0.04,
      bevelSegments: 2,
    })
    const emMesh = mesh(emGeo, new THREE.MeshPhysicalMaterial({ color: col(colors.detail), roughness: 0.55, sheen: 1 }), "emblem")
    const fp = new THREE.Vector3()
    crownPoint(0, 0.36, fp, 0.02)
    emMesh.position.copy(fp)
    emMesh.rotation.x = -0.32
    hat.add(emMesh)

    // curved visor
    const visorFn = (u: number, v: number, out: THREE.Vector3, yOff: number) => {
      const th = lerp(-1.08, 1.08, u)
      const p0 = new THREE.Vector3(a * Math.sin(th), 0, cz + b * Math.cos(th))
      const radial = new THREE.Vector3(Math.sin(th) / a, 0, Math.cos(th) / b).normalize()
      const dir = radial.lerp(new THREE.Vector3(0, 0, 1), 0.55).normalize()
      const L = 7.3 * sizeRatio * Math.pow(Math.max(0, Math.cos(th * 1.42)), 0.55)
      out.copy(p0).addScaledVector(dir, L * v)
      out.y += -0.85 * v - 0.55 * v * v - 0.06 * out.x * out.x * v + yOff
    }
    const top = surface(64, 16, (u, v, t) => visorFn(u, v, t, 0.02), { uvScale: [6, 2] })
    hat.add(mesh(top, mainMat, "visor-top"))
    const under = surface(64, 16, (u, v, t) => visorFn(u, v, t, -0.3), { uvScale: [6, 2] })
    hat.add(mesh(under, underMat, "visor-under"))
    const edge: THREE.Vector3[] = []
    for (let i = 0; i <= 64; i++) {
      const pt = new THREE.Vector3()
      visorFn(i / 64, 1, pt, -0.14)
      edge.push(pt)
    }
    hat.add(mesh(sweep(edge, circleProfile(0.17, 8), { caps: true }), mainMat, "visor-edge"))
    for (const vv of [0.78, 0.62, 0.46]) {
      const s: THREE.Vector3[] = []
      for (let i = 2; i <= 62; i++) {
        const pt = new THREE.Vector3()
        visorFn(i / 64, vv, pt, 0.05)
        s.push(pt)
      }
      hat.add(mesh(sweep(s, circleProfile(0.035, 5)), stitchMat, "visor-stitch"))
    }
    hat.rotation.x = -0.16
    hat.position.set(0, 5.55, 0)
  } else {
    // full brim (bucket / fedora)
    const brimW = style === "fedora" ? 6.2 : 5.4
    const brimFn = (u: number, v: number, out: THREE.Vector3, yOff: number) => {
      const th = u * Math.PI * 2 - Math.PI
      const p0 = new THREE.Vector3(a * Math.sin(th), 0, cz + b * Math.cos(th))
      const radial = new THREE.Vector3(Math.sin(th) / a, 0, Math.cos(th) / b).normalize()
      out.copy(p0).addScaledVector(radial, brimW * sizeRatio * v)
      if (style === "bucket") {
        out.y += -2.3 * Math.pow(v, 1.25) + yOff
      } else {
        const front = Math.max(0, Math.cos(th))
        const back = Math.max(0, -Math.cos(th))
        const sideUp = Math.abs(Math.sin(th))
        out.y += v * v * (0.9 * sideUp + 0.7 * back) - 1.15 * v * v * front + yOff
      }
    }
    const top = surface(128, 14, (u, v, t) => brimFn(u, v, t, 0.03), { closedU: true, uvScale: [10, 2] })
    hat.add(mesh(top, mainMat, "brim-top"))
    const under = surface(128, 14, (u, v, t) => brimFn(u, v, t, -0.22), { closedU: true, uvScale: [10, 2] })
    hat.add(mesh(under, style === "bucket" ? underMat : mainMat, "brim-under"))
    const edge: THREE.Vector3[] = []
    for (let i = 0; i < 128; i++) {
      const pt = new THREE.Vector3()
      brimFn(i / 128, 1, pt, -0.1)
      edge.push(pt)
    }
    hat.add(
      mesh(
        sweep(edge, circleProfile(style === "fedora" ? 0.14 : 0.16, 8), { closed: true }),
        style === "fedora" ? fabricMat(colors.secondary, "felt", 4) : mainMat,
        "brim-edge"
      )
    )
    if (style === "bucket") {
      for (const vv of [0.22, 0.42, 0.62, 0.82]) {
        const s: THREE.Vector3[] = []
        for (let i = 0; i < 128; i++) {
          const pt = new THREE.Vector3()
          brimFn(i / 128, vv, pt, 0.06)
          s.push(pt)
        }
        hat.add(mesh(sweep(s, circleProfile(0.035, 5), { closed: true }), stitchMat, "brim-stitch"))
      }
      // crown stitch rings
      for (const vv of [0.12, 0.26]) {
        const s: THREE.Vector3[] = []
        for (let i = 0; i < 96; i++) {
          const pt = new THREE.Vector3()
          crownPoint((i / 96) * Math.PI * 2 - Math.PI, vv, pt, 0.05)
          s.push(pt)
        }
        hat.add(mesh(sweep(s, circleProfile(0.035, 5), { closed: true }), stitchMat, "crown-stitch"))
      }
      hat.rotation.x = -0.1
      hat.position.set(0, 5.6, 0)
    } else {
      // satin ribbon + bow
      const ribbonMat = new THREE.MeshPhysicalMaterial({
        color: col(colors.detail),
        roughness: 0.35,
        sheen: 1,
        sheenRoughness: 0.3,
        sheenColor: lighten(colors.detail, 0.2),
        side: THREE.DoubleSide,
      })
      const ribbon = surface(
        96,
        4,
        (u, v, t) => crownPoint(u * Math.PI * 2 - Math.PI, lerp(0.02, 0.22, v), t, 0.09),
        { closedU: true }
      )
      hat.add(mesh(ribbon, ribbonMat, "ribbon"))
      const bowPos = new THREE.Vector3()
      crownPoint(-Math.PI / 2, 0.12, bowPos, 0.2)
      for (const dy of [0.35, -0.35]) {
        const bow = mesh(new THREE.BoxGeometry(0.18, 1.1, 2.2), ribbonMat, "bow")
        bow.position.copy(bowPos).add(new THREE.Vector3(-0.1, dy, -1.2))
        bow.rotation.x = dy > 0 ? 0.25 : -0.25
        hat.add(bow)
      }
      hat.rotation.x = -0.12
      hat.position.set(0, 5.75, 0)
    }
  }

  return { root, kind: "headwear", dispose: () => disposeGroup(root) }
}

// ===========================================================================
// APPAREL (torso space – origin between shoulder joints)
// ===========================================================================
type ApparelStyle = "shirt" | "hoodie" | "blazer"

interface TorsoProfile {
  length: number
  neckA: number
  neckB: number
  vNeck: boolean
}

function buildApparel(style: ApparelStyle, colors: ModelColors, sizeRatio = 1): BuiltModel {
  const root = new THREE.Group()
  root.name = "apparel"
  const prof: TorsoProfile = {
    length: (style === "blazer" ? 74 : style === "hoodie" ? 69 : 71) * sizeRatio,
    neckA: (style === "hoodie" ? 8.2 : 7.4) * sizeRatio,
    neckB: (style === "hoodie" ? 7.2 : 6.6) * sizeRatio,
    vNeck: style === "blazer",
  }
  const topNeckRef = 5.2 * sizeRatio
  const hemY = -(prof.length - 6 * sizeRatio)
  const fabricKind = style === "hoodie" ? "fleece" : style === "blazer" ? "wool" : "oxford"
  const mainMat = fabricMat(colors.primary, fabricKind, style === "blazer" ? 10 : 8)
  const secondaryFabricMat = fabricMat(colors.secondary, fabricKind, 8)
  const insideMat = innerFabric(colors.primary)
  const thetaV = 0.62

  const neckY = (theta: number) => {
    const c = Math.cos(theta)
    let y = topNeckRef + 0.6 * sizeRatio * Math.max(0, -c)
    if (style === "shirt") y -= 2.6 * sizeRatio * Math.max(0, c) ** 2
    if (style === "hoodie") y -= 3.2 * sizeRatio * Math.max(0, c) ** 2
    if (prof.vNeck && Math.abs(theta) < thetaV) {
      const edgeY = topNeckRef - 2.6 * sizeRatio * Math.cos(thetaV) ** 2
      y = lerp(-26 * sizeRatio, edgeY, Math.abs(theta) / thetaV)
    }
    return y
  }

  // width / depth keyframes over height (y) in centimetres scaled by real sizeRatio
  const keyA: [number, number][] = [
    [6 * sizeRatio, prof.neckA],
    [-2 * sizeRatio, 20.2 * sizeRatio],
    [-10 * sizeRatio, 19.3 * sizeRatio],
    [-20 * sizeRatio, 18.8 * sizeRatio],
    [-42 * sizeRatio, 17.7 * sizeRatio],
    [hemY, (style === "blazer" ? 18.7 : 18.2) * sizeRatio],
  ]
  const keyB: [number, number][] = [
    [6 * sizeRatio, prof.neckB],
    [-2 * sizeRatio, 10.6 * sizeRatio],
    [-18 * sizeRatio, 12.4 * sizeRatio],
    [-42 * sizeRatio, 11.5 * sizeRatio],
    [hemY, 11.8 * sizeRatio],
  ]
  const interp = (keys: [number, number][], y: number) => {
    if (y >= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) {
      if (y >= keys[i][0]) {
        const [y0, v0] = keys[i - 1]
        const [y1, v1] = keys[i]
        const t = (y - y0) / (y1 - y0)
        return lerp(v0, v1, t * t * (3 - 2 * t))
      }
    }
    return keys[keys.length - 1][1]
  }

  const torsoPoint = (theta: number, y: number, out: THREE.Vector3, inflate = 0) => {
    const q = smoothstep(-2 * sizeRatio, 6 * sizeRatio, y)
    const A = interp(keyA, y) + inflate
    const B = interp(keyB, y) + inflate
    const czv = lerp(0.4 * sizeRatio, -1.3 * sizeRatio, q)
    const pE = lerp(2.25, 2.0, q)
    let x = A * spow(Math.sin(theta), 2 / pE)
    let z = czv + B * spow(Math.cos(theta), 2 / pE)
    // Natural anatomical chest & waist drape folds
    const fold =
      (0.18 * Math.sin(theta * 7 + (y / sizeRatio) * 0.31) * (1 - q) +
        0.34 * Math.sin(theta * 11 + 1.3) * smoothstep(-36 * sizeRatio, hemY, y) +
        0.14 * Math.sin((y / sizeRatio) * 0.9 + theta * 3)) *
      sizeRatio
    const r = Math.hypot(x, z - czv) || 1
    x += (x / r) * fold
    z += ((z - czv) / r) * fold
    out.set(x, y, z)
  }

  const torsoGeo = surface(
    120,
    60,
    (u, v, t) => {
      const theta = u * Math.PI * 2 - Math.PI
      const top = neckY(theta)
      torsoPoint(theta, lerp(top, hemY, v), t)
    },
    { closedU: true, uvScale: [8, 6] }
  )
  root.add(mesh(torsoGeo, mainMat, "torso"))
  root.add(new THREE.Mesh(torsoGeo, insideMat))

  // Seamless shoulder-socket gussets fused into the torso so sleeves stay 100% connected
  for (const side of [1, -1] as const) {
    const gusset = mesh(
      new THREE.SphereGeometry(7.6 * sizeRatio, 28, 20),
      mainMat,
      "shoulder-gusset"
    )
    gusset.scale.set(1.08, 0.72, 0.92)
    gusset.position.set(side * 15.6 * sizeRatio, -2.4 * sizeRatio, -0.15 * sizeRatio)
    root.add(gusset)

    // Tailored armscye seam welt around the shoulder socket
    const scyeRing = Array.from({ length: 36 }, (_, i) => {
      const a = (i / 36) * Math.PI * 2
      return new THREE.Vector3(
        side * (16.1 + Math.sin(a) * 1.1) * sizeRatio,
        (-2.5 + Math.cos(a) * 5.8) * sizeRatio,
        (-0.15 + Math.sin(a) * 5.2) * sizeRatio
      )
    })
    root.add(
      mesh(
        sweep(scyeRing, circleProfile(0.18 * sizeRatio, 6), { closed: true }),
        mainMat,
        "armscye-seam"
      )
    )
  }

  // hem & neckline finishing
  const ringAt = (yFn: (th: number) => number, inflate: number, n = 120) =>
    Array.from({ length: n }, (_, i) => {
      const th = (i / n) * Math.PI * 2 - Math.PI
      const pt = new THREE.Vector3()
      torsoPoint(th, yFn(th), pt, inflate)
      return pt
    })

  if (style === "hoodie") {
    const ribMat = fabricMat(colors.secondary, "rib", 10)
    const rib = surface(
      120,
      8,
      (u, v, t) => {
        const th = u * Math.PI * 2 - Math.PI
        torsoPoint(
          th,
          lerp(hemY + 6.2 * sizeRatio, hemY - 0.2 * sizeRatio, v),
          t,
          (-0.28 * v + 0.06) * sizeRatio
        )
      },
      { closedU: true, uvScale: [14, 1] }
    )
    root.add(mesh(rib, ribMat, "hem-rib"))
  } else {
    root.add(
      mesh(
        sweep(ringAt(() => hemY, 0.02 * sizeRatio), circleProfile(0.22 * sizeRatio, 6), { closed: true }),
        mainMat,
        "hem"
      )
    )
  }
  root.add(
    mesh(
      sweep(ringAt((th) => neckY(th), 0.05 * sizeRatio), circleProfile(0.32 * sizeRatio, 8), {
        closed: true,
      }),
      mainMat,
      "neckline"
    )
  )

  // --- style specific details ---
  const detailMat = new THREE.MeshPhysicalMaterial({
    color: col(colors.detail),
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  })
  const frontZAt = (x: number, y: number, inflate = 0) => {
    const A = interp(keyA, y) + inflate
    const s = Math.max(-1, Math.min(1, x / A))
    const theta = Math.asin(Math.sign(s) * Math.pow(Math.abs(s), 2.25 / 2))
    const pt = new THREE.Vector3()
    torsoPoint(theta, y, pt, inflate)
    return pt
  }

  if (style === "shirt") {
    // Structured Oxford collar (stand + fall)
    const collarMat = fabricMat(colors.primary, "oxford", 6)
    const collar = surface(
      90,
      14,
      (u, v, out) => {
        const th = lerp(0.28, Math.PI * 2 - 0.28, u)
        const theta = th > Math.PI ? th - Math.PI * 2 : th
        const base = new THREE.Vector3()
        const ny = neckY(theta)
        torsoPoint(theta, ny, base, 0.1 * sizeRatio)
        const frontness = Math.max(0, Math.cos(theta))
        const standH = lerp(3.2, 2.3, frontness) * sizeRatio
        if (v < 0.42) {
          const t = v / 0.42
          out.set(
            base.x * (1 - 0.06 * t),
            ny + standH * t,
            (base.z + 1.3 * sizeRatio) * (1 - 0.06 * t) - 1.3 * sizeRatio
          )
        } else {
          const t = (v - 0.42) / 0.58
          const topY = ny + standH
          const outS = 1 + 0.42 * t
          out.set(
            base.x * (0.94 + 0.38 * t),
            topY -
              (standH + (1.6 + 2.6 * frontness) * sizeRatio) * Math.sin(t * Math.PI * 0.5) +
              0.25 * sizeRatio * Math.sin(t * Math.PI),
            (base.z + 1.3 * sizeRatio) * 0.94 * outS - 1.3 * sizeRatio + 0.6 * sizeRatio * t
          )
        }
      },
      { uvScale: [6, 2] }
    )
    root.add(mesh(collar, collarMat, "collar"))
    // Contrast inner collar band
    const innerBand = surface(
      64,
      6,
      (u, v, out) => {
        const th = lerp(0.32, Math.PI * 2 - 0.32, u)
        const theta = th > Math.PI ? th - Math.PI * 2 : th
        const base = new THREE.Vector3()
        const ny = neckY(theta)
        torsoPoint(theta, ny, base, -0.05 * sizeRatio)
        out.set(base.x * 0.96, ny + v * 2.1 * sizeRatio, base.z * 0.96)
      },
      { uvScale: [6, 1] }
    )
    root.add(mesh(innerBand, secondaryFabricMat, "collar-inner"))

    // Placket + mother-of-pearl buttons
    const placketPath: THREE.Vector3[] = []
    for (let y = neckY(0) - 0.2 * sizeRatio; y >= hemY + 0.5 * sizeRatio; y -= 2 * sizeRatio) {
      const pt = frontZAt(0, y, 0.1 * sizeRatio)
      placketPath.push(new THREE.Vector3(0, y, pt.z))
    }
    root.add(
      mesh(
        sweep(
          placketPath,
          roundedRectProfile(3.2 * sizeRatio, 0.22 * sizeRatio, 0.08 * sizeRatio, 2),
          { up: new THREE.Vector3(0, 0, 1), caps: true }
        ),
        mainMat,
        "placket"
      )
    )
    for (let i = 0; i < 6; i++) {
      const y = neckY(0) - (2.5 + i * 10.2) * sizeRatio
      if (y < hemY + 3 * sizeRatio) break
      const pt = frontZAt(0, y, 0.38 * sizeRatio)
      const btn = mesh(
        new THREE.CylinderGeometry(0.56 * sizeRatio, 0.56 * sizeRatio, 0.22 * sizeRatio, 20),
        detailMat,
        "button"
      )
      btn.rotation.x = Math.PI / 2
      btn.position.set(0, y, pt.z)
      root.add(btn)
    }
    // Sculpted chest pocket on wearer's left (camera +x)
    const px = 9.4 * sizeRatio
    const py = -15.2 * sizeRatio
    const pc = frontZAt(px, py, 0.15 * sizeRatio)
    const pocket = mesh(
      new THREE.BoxGeometry(9.8 * sizeRatio, 11.2 * sizeRatio, 0.22 * sizeRatio),
      mainMat,
      "pocket"
    )
    pocket.position.set(px, py, pc.z)
    pocket.rotation.y = Math.atan2(pc.x, 30 * sizeRatio) * 0.6
    root.add(pocket)
  }

  if (style === "hoodie") {
    // Hood resting naturally around and behind the neck
    const hoodMat = fabricMat(colors.primary, "fleece", 6)
    const hood = surface(
      52,
      24,
      (u, v, out) => {
        const th = lerp(-Math.PI * 0.64, Math.PI * 0.64, u)
        const r = lerp(1, 0.26, Math.pow(v, 1.4))
        out.set(
          Math.sin(th) * 10.6 * sizeRatio * r,
          (5.5 + Math.cos(th) * 2.5 * (1 - v) - v * 4) * sizeRatio,
          (-5.5 - Math.cos(th) * 6.8 * r - v * 4.5) * sizeRatio
        )
      },
      { uvScale: [4, 2] }
    )
    root.add(mesh(hood, hoodMat, "hood"))
    root.add(new THREE.Mesh(hood, innerFabric(colors.secondary)))

    // Drawstrings with metal aglets
    const cordMat = new THREE.MeshPhysicalMaterial({
      color: col(colors.detail),
      roughness: 0.65,
      sheen: 1,
    })
    const tipMat = metalMat("#d1d5db", 0.2)
    for (const side of [1, -1] as const) {
      const sx = side * 3.6 * sizeRatio
      const start = frontZAt(sx, neckY(0) + 0.5 * sizeRatio, 0.5 * sizeRatio)
      const pts = spline(
        [
          new THREE.Vector3(sx, neckY(0) + 0.6 * sizeRatio, start.z),
          new THREE.Vector3(
            side * 3.9 * sizeRatio,
            neckY(0) - 6 * sizeRatio,
            start.z + 0.9 * sizeRatio
          ),
          new THREE.Vector3(
            side * 4.3 * sizeRatio,
            neckY(0) - 15 * sizeRatio,
            frontZAt(side * 4.3 * sizeRatio, neckY(0) - 15 * sizeRatio, 0.6 * sizeRatio).z +
              0.2 * sizeRatio
          ),
          new THREE.Vector3(
            side * 4.5 * sizeRatio,
            neckY(0) - 22 * sizeRatio,
            frontZAt(side * 4.5 * sizeRatio, neckY(0) - 22 * sizeRatio, 0.6 * sizeRatio).z
          ),
        ],
        30
      )
      root.add(mesh(sweep(pts, circleProfile(0.28 * sizeRatio, 8), { caps: true }), cordMat, "drawstring"))
      const aglet = mesh(
        new THREE.CylinderGeometry(0.32 * sizeRatio, 0.29 * sizeRatio, 2.1 * sizeRatio, 14),
        tipMat,
        "aglet"
      )
      const end = pts[pts.length - 1]
      aglet.position.set(end.x, end.y - 1 * sizeRatio, end.z)
      root.add(aglet)
      const eyelet = mesh(
        new THREE.TorusGeometry(0.44 * sizeRatio, 0.12 * sizeRatio, 8, 16),
        tipMat,
        "eyelet"
      )
      eyelet.position.set(sx, neckY(0) + 0.4 * sizeRatio, start.z + 0.05 * sizeRatio)
      root.add(eyelet)
    }
    // Kangaroo pocket
    const pocketMat = fabricMat(colors.primary, "fleece", 6)
    const pocket = surface(
      40,
      10,
      (u, v, out) => {
        const y = lerp(-37 * sizeRatio, -55 * sizeRatio, v)
        const half = lerp(10.5 * sizeRatio, 14 * sizeRatio, v)
        const x = lerp(-half, half, u)
        const pt = frontZAt(x, y, 0.45 * sizeRatio)
        out.set(x, y, pt.z)
      },
      { uvScale: [3, 2] }
    )
    root.add(mesh(pocket, pocketMat, "pocket"))
    const seam: THREE.Vector3[] = []
    for (let i = 0; i <= 30; i++) {
      const x = lerp(-10.5 * sizeRatio, 10.5 * sizeRatio, i / 30)
      seam.push(new THREE.Vector3(x, -37 * sizeRatio, frontZAt(x, -37 * sizeRatio, 0.55 * sizeRatio).z))
    }
    root.add(mesh(sweep(seam, circleProfile(0.18 * sizeRatio, 6), { caps: true }), pocketMat, "pocket-edge"))
  }

  if (style === "blazer") {
    // Inner dress shirt visible through the V-zone
    const shirtMat = fabricMat(colors.detail, "oxford", 8)
    const inner = surface(
      40,
      24,
      (u, v, out) => {
        const theta = lerp(-0.75, 0.75, u)
        torsoPoint(theta, lerp(4.4 * sizeRatio, -30 * sizeRatio, v), out, -0.5 * sizeRatio)
      },
      { uvScale: [3, 3] }
    )
    root.add(mesh(inner, shirtMat, "inner-shirt"))
    // Shirt collar points
    for (const side of [1, -1] as const) {
      const shape = new THREE.Shape()
      shape.moveTo(0, 0)
      shape.lineTo(side * 3.2 * sizeRatio, -0.6 * sizeRatio)
      shape.lineTo(side * 1.2 * sizeRatio, -4.6 * sizeRatio)
      shape.closePath()
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.14 * sizeRatio, bevelEnabled: false })
      const m = mesh(g, shirtMat, "shirt-collar")
      const pt = frontZAt(side * 1.5 * sizeRatio, 3.2 * sizeRatio, 0.2 * sizeRatio)
      m.position.set(side * 0.6 * sizeRatio, 4.4 * sizeRatio, pt.z - 0.4 * sizeRatio)
      m.rotation.x = -0.35
      root.add(m)
    }
    // Notched lapels
    const lapelMat = fabricMat(colors.primary, "wool", 8)
    for (const side of [1, -1] as const) {
      const lapel = surface(
        30,
        8,
        (u, v, out) => {
          const y = lerp(4.5 * sizeRatio, -26 * sizeRatio, u)
          const edgeTheta =
            (thetaV * Math.max(0, y + 26 * sizeRatio)) /
            (topNeckRef - 2.6 * sizeRatio * Math.cos(thetaV) ** 2 + 26 * sizeRatio)
          const w =
            7.4 *
            smoothstep(-26 * sizeRatio, -6 * sizeRatio, y) *
            (y > -1 * sizeRatio ? lerp(1, 0.55, smoothstep(-1 * sizeRatio, 4.5 * sizeRatio, y)) : 1)
          const notch = y > -4 * sizeRatio && y < -1.5 * sizeRatio ? 0.55 : 1
          const theta = side * (edgeTheta + (w * notch * v) / 17)
          torsoPoint(theta, y + v * 0.4 * sizeRatio, out, (0.42 + 0.3 * (1 - v)) * sizeRatio)
        },
        { uvScale: [3, 1] }
      )
      root.add(mesh(lapel, lapelMat, "lapel"))
      const edge: THREE.Vector3[] = []
      for (let i = 0; i <= 30; i++) {
        const y = lerp(4.5 * sizeRatio, -26 * sizeRatio, i / 30)
        const edgeTheta =
          (thetaV * Math.max(0, y + 26 * sizeRatio)) /
          (topNeckRef - 2.6 * sizeRatio * Math.cos(thetaV) ** 2 + 26 * sizeRatio)
        const pt = new THREE.Vector3()
        torsoPoint(side * edgeTheta, y, pt, 0.62 * sizeRatio)
        edge.push(pt)
      }
      root.add(mesh(sweep(edge, circleProfile(0.25 * sizeRatio, 8), { caps: true }), lapelMat, "lapel-roll"))
      // Pocket flaps
      const fp = frontZAt(side * 11 * sizeRatio, -50 * sizeRatio, 0.25 * sizeRatio)
      const flap = mesh(
        new THREE.BoxGeometry(13.5 * sizeRatio, 4.6 * sizeRatio, 0.35 * sizeRatio),
        lapelMat,
        "pocket-flap"
      )
      flap.position.set(side * 11 * sizeRatio, -50 * sizeRatio, fp.z)
      flap.rotation.y = side * 0.32
      root.add(flap)
    }
    // Breast welt pocket + pocket square + horn buttons
    const wp = frontZAt(10 * sizeRatio, -17 * sizeRatio, 0.22 * sizeRatio)
    const welt = mesh(
      new THREE.BoxGeometry(10 * sizeRatio, 2.1 * sizeRatio, 0.32 * sizeRatio),
      lapelMat,
      "welt"
    )
    welt.position.set(10 * sizeRatio, -17 * sizeRatio, wp.z)
    welt.rotation.set(0, 0.3, 0.06)
    root.add(welt)
    const hornMat = new THREE.MeshPhysicalMaterial({
      color: col(colors.secondary).multiplyScalar(0.6),
      roughness: 0.25,
      clearcoat: 1,
    })
    for (const yBase of [-31, -42]) {
      const y = yBase * sizeRatio
      const pt = frontZAt(0, y, 0.55 * sizeRatio)
      const btn = mesh(
        new THREE.CylinderGeometry(0.95 * sizeRatio, 0.95 * sizeRatio, 0.35 * sizeRatio, 24),
        hornMat,
        "button"
      )
      btn.rotation.x = Math.PI / 2
      btn.position.set(0, y, pt.z)
      root.add(btn)
    }
  }

  // --- FULL 2-BONE ARTICULATED SLEEVES (UPPER ARM + FOREARM/CUFF) ---
  // Every apparel style (shirt, hoodie, blazer) features an upper-arm group
  // anchored inside the deltoid shoulder socket and an articulated lower-arm
  // group at the elbow so moving hands/arms in AR bends and moves the sleeves
  // while remaining 100% seamlessly joined to the torso.
  const sleeves: SleeveRig[] = []
  const upperLen = 27.5 * sizeRatio
  const lowerLen = (style === "shirt" ? 24.5 : 26.0) * sizeRatio
  const rTop = (style === "blazer" ? 7.8 : style === "hoodie" ? 7.7 : 7.4) * sizeRatio
  const rElbow = (style === "hoodie" ? 6.4 : 6.0) * sizeRatio
  const rWrist = (style === "hoodie" ? 4.8 : style === "blazer" ? 4.6 : 4.5) * sizeRatio

  for (const side of [1, -1] as const) {
    const upper = new THREE.Group()
    // Pivot sits inside the lateral shoulder gusset so rotating to any angle never detaches
    upper.position.set(side * 16.4 * sizeRatio, -2.5 * sizeRatio, -0.15 * sizeRatio)
    upper.rotation.z = side * 0.16

    // Full spherical deltoid ball centered at the exact pivot (0, 0, 0)
    const deltoidSphere = mesh(
      new THREE.SphereGeometry(rTop * 1.03, 32, 24),
      mainMat,
      "sleeve-deltoid-ball"
    )
    deltoidSphere.scale.set(1.02, 0.95, 0.98)
    upper.add(deltoidSphere)

    // Upper sleeve surface with natural cloth folds
    const upperGeo = surface(
      36,
      20,
      (u, v, out) => {
        const th = u * Math.PI * 2
        const y = lerp(0.8 * sizeRatio, -upperLen, v)
        const rad = lerp(rTop, rElbow, smoothstep(0, 1, v))
        const crease =
          0.16 *
          sizeRatio *
          Math.sin(th * 5 + v * 4.2) *
          Math.sin(v * Math.PI)
        const rx = (rad + crease) * Math.cos(th)
        const rz = (rad * 1.04 + crease) * Math.sin(th)
        out.set(rx, y, rz)
      },
      { closedU: true, uvScale: [4, 3] }
    )
    upper.add(mesh(upperGeo, mainMat, "sleeve-upper"))
    upper.add(new THREE.Mesh(upperGeo, insideMat))

    // Lower sleeve (forearm + cuff) pivoted at the elbow (0, -upperLen, 0)
    const lower = new THREE.Group()
    lower.position.set(0, -upperLen, 0)

    // Full spherical elbow joint centered at (0, 0, 0) of lower group
    const elbowSphere = mesh(
      new THREE.SphereGeometry(rElbow * 1.01, 28, 20),
      mainMat,
      "sleeve-elbow-ball"
    )
    lower.add(elbowSphere)

    const lowerGeo = surface(
      32,
      18,
      (u, v, out) => {
        const th = u * Math.PI * 2
        const y = lerp(0.6 * sizeRatio, -lowerLen, v)
        const rad = lerp(rElbow, rWrist, smoothstep(0, 1, v))
        const crease =
          0.14 *
          sizeRatio *
          Math.sin(th * 6 + v * 5.0) *
          Math.sin(v * Math.PI)
        out.set((rad + crease) * Math.cos(th), y, (rad * 1.04 + crease) * Math.sin(th))
      },
      { closedU: true, uvScale: [4, 3] }
    )
    lower.add(mesh(lowerGeo, mainMat, "sleeve-lower"))
    lower.add(new THREE.Mesh(lowerGeo, insideMat))

    if (style === "hoodie") {
      const cuffPath = Array.from(
        { length: 7 },
        (_, i) => new THREE.Vector3(0, -lowerLen - (i / 6) * 5.5 * sizeRatio, 0)
      )
      const cuff = sweep(cuffPath, ellipseProfile(1, 1.04, 28), {
        up: new THREE.Vector3(0, 0, 1),
        scale: (t) => lerp(rWrist, rWrist * 0.86, t),
        caps: false,
      })
      lower.add(mesh(cuff, fabricMat(colors.secondary, "rib", 6), "cuff"))
    } else if (style === "shirt") {
      // Tailored Oxford barrel cuff + cuff button
      const cuffLen = 4.6 * sizeRatio
      const cuffPath = Array.from(
        { length: 6 },
        (_, i) => new THREE.Vector3(0, -lowerLen - (i / 5) * cuffLen, 0)
      )
      const cuffGeo = sweep(cuffPath, ellipseProfile(1, 1.04, 28), {
        up: new THREE.Vector3(0, 0, 1),
        scale: () => rWrist * 1.02,
        caps: false,
      })
      lower.add(mesh(cuffGeo, mainMat, "shirt-cuff"))
      const cuffEdgeRing = Array.from({ length: 28 }, (_, i) => {
        const a2 = (i / 28) * Math.PI * 2
        return new THREE.Vector3(
          Math.cos(a2) * rWrist * 1.02,
          -lowerLen - cuffLen,
          Math.sin(a2) * rWrist * 1.06
        )
      })
      lower.add(
        mesh(
          sweep(cuffEdgeRing, circleProfile(0.18 * sizeRatio, 6), { closed: true }),
          mainMat,
          "shirt-cuff-edge"
        )
      )
      const cuffBtn = mesh(
        new THREE.CylinderGeometry(0.45 * sizeRatio, 0.45 * sizeRatio, 0.18 * sizeRatio, 16),
        detailMat,
        "cuff-button"
      )
      cuffBtn.rotation.z = Math.PI / 2
      cuffBtn.position.set(side * (rWrist * 1.05), -lowerLen - cuffLen * 0.5, 0)
      lower.add(cuffBtn)
    } else {
      // Blazer surgeon's cuff + 3 kissing horn buttons
      const cuffRing = Array.from({ length: 28 }, (_, i) => {
        const a2 = (i / 28) * Math.PI * 2
        return new THREE.Vector3(Math.cos(a2) * rWrist, -lowerLen, Math.sin(a2) * rWrist * 1.04)
      })
      lower.add(
        mesh(
          sweep(cuffRing, circleProfile(0.2 * sizeRatio, 6), { closed: true }),
          mainMat,
          "blazer-cuff"
        )
      )
      for (let bIdx = 0; bIdx < 3; bIdx++) {
        const cBtn = mesh(
          new THREE.CylinderGeometry(0.42 * sizeRatio, 0.42 * sizeRatio, 0.2 * sizeRatio, 16),
          detailMat,
          "surgeon-button"
        )
        cBtn.rotation.z = Math.PI / 2
        cBtn.position.set(
          side * (rWrist * 1.02),
          -lowerLen + (1.4 + bIdx * 1.15) * sizeRatio,
          0.4 * sizeRatio
        )
        lower.add(cBtn)
      }
    }

    upper.add(lower)
    root.add(upper)
    sleeves.push({ upper, lower, side, upperLength: upperLen })
  }

  return { root, kind: "apparel", sleeves, dispose: () => disposeGroup(root) }
}

// ===========================================================================
// WATCHES (wrist space)
// ===========================================================================
export const WRIST_A = 2.75 // half-width of an average wrist (cm)
export const WRIST_B = 1.95 // half-thickness

function strapLoop(a: number, b: number, gapHalfAngle: number, n = 80) {
  const pts: THREE.Vector3[] = []
  const start = Math.PI / 2 + gapHalfAngle
  const end = Math.PI / 2 + Math.PI * 2 - gapHalfAngle
  for (let i = 0; i <= n; i++) {
    const t = lerp(start, end, i / n)
    pts.push(new THREE.Vector3(Math.cos(t) * a, 0, Math.sin(t) * b))
  }
  return pts
}

function buildWatch(style: "smartwatch" | "chronograph", colors: ModelColors, sizeRatio: number): BuiltModel {
  const root = new THREE.Group()
  root.name = "watch"
  const watch = new THREE.Group()
  root.add(watch)
  let update: ((t: number) => void) | undefined

  if (style === "smartwatch") {
    const w = 3.9 * sizeRatio
    const h = 4.6 * sizeRatio
    const caseColor = col(colors.secondary).lerp(col("#c3c7cc"), 0.45).getStyle()
    const caseMat = metalMat(caseColor, 0.28, true)
    const shape = new THREE.Shape()
    const r = 1.05 * sizeRatio
    shape.moveTo(-w / 2 + r, -h / 2)
    shape.lineTo(w / 2 - r, -h / 2)
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r)
    shape.lineTo(w / 2, h / 2 - r)
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
    shape.lineTo(-w / 2 + r, h / 2)
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r)
    shape.lineTo(-w / 2, -h / 2 + r)
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2)
    let caseGeo: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.55,
      bevelEnabled: true,
      bevelThickness: 0.3,
      bevelSize: 0.28,
      bevelSegments: 8,
      curveSegments: 24,
    })
    caseGeo = toCreasedNormals(caseGeo, 0.9)
    const caseMesh = mesh(caseGeo, caseMat, "case")
    const baseZ = WRIST_B + 0.25
    caseMesh.position.z = baseZ
    watch.add(caseMesh)
    // screen
    const faceCanvas = document.createElement("canvas")
    faceCanvas.width = 256
    faceCanvas.height = 300
    drawSmartFace(faceCanvas, colors.detail)
    const faceTex = new THREE.CanvasTexture(faceCanvas)
    faceTex.colorSpace = THREE.SRGBColorSpace
    ;(faceTex as THREE.Texture & { userData: { own?: boolean } }).userData = { own: true }
    const screenShape = new THREE.Shape()
    const sw = w - 0.2
    const sh = h - 0.2
    const sr = r * 0.85
    screenShape.moveTo(-sw / 2 + sr, -sh / 2)
    screenShape.lineTo(sw / 2 - sr, -sh / 2)
    screenShape.quadraticCurveTo(sw / 2, -sh / 2, sw / 2, -sh / 2 + sr)
    screenShape.lineTo(sw / 2, sh / 2 - sr)
    screenShape.quadraticCurveTo(sw / 2, sh / 2, sw / 2 - sr, sh / 2)
    screenShape.lineTo(-sw / 2 + sr, sh / 2)
    screenShape.quadraticCurveTo(-sw / 2, sh / 2, -sw / 2, sh / 2 - sr)
    screenShape.lineTo(-sw / 2, -sh / 2 + sr)
    screenShape.quadraticCurveTo(-sw / 2, -sh / 2, -sw / 2 + sr, -sh / 2)
    const screenGeo = new THREE.ShapeGeometry(screenShape, 16)
    const uv = screenGeo.getAttribute("uv") as THREE.BufferAttribute
    const sp = screenGeo.getAttribute("position") as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (sp.getX(i) + sw / 2) / sw, (sp.getY(i) + sh / 2) / sh)
      const rr = (sp.getX(i) / sw) ** 2 + (sp.getY(i) / sh) ** 2
      sp.setZ(i, 0.12 * (0.5 - rr))
    }
    screenGeo.computeVertexNormals()
    const screenMat = new THREE.MeshPhysicalMaterial({
      map: faceTex,
      emissiveMap: faceTex,
      emissive: new THREE.Color("#ffffff"),
      emissiveIntensity: 0.85,
      roughness: 0.05,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0,
    })
    const screen = mesh(screenGeo, screenMat, "screen")
    screen.position.z = baseZ + 0.55 + 0.3 + 0.01
    watch.add(screen)
    // digital crown + side button
    const crown = mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.42, 32), metalMat(caseColor, 0.3, true), "crown")
    crown.rotation.z = Math.PI / 2
    crown.position.set(w / 2 + 0.42, h * 0.16, baseZ + 0.4)
    watch.add(crown)
    const accent = mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 24), new THREE.MeshStandardMaterial({ color: col(colors.detail), roughness: 0.4 }), "crown-accent")
    accent.rotation.y = Math.PI / 2
    accent.position.set(w / 2 + 0.64, h * 0.16, baseZ + 0.4)
    watch.add(accent)
    const btn = mesh(new THREE.BoxGeometry(0.2, 1.1, 0.34), caseMat, "side-button")
    btn.position.set(w / 2 + 0.3, -h * 0.18, baseZ + 0.4)
    watch.add(btn)
    // silicone sport band
    const bandMat = new THREE.MeshPhysicalMaterial({
      color: col(colors.primary),
      roughness: 0.62,
      metalness: 0,
      sheen: 0.5,
      sheenRoughness: 0.5,
      normalMap: siliconeNormal(),
      normalScale: new THREE.Vector2(0.3, 0.3),
    })
    const loop = strapLoop(WRIST_A + 0.17, WRIST_B + 0.17, 0.32)
    const band = sweep(loop, roundedRectProfile(0.34, 2.35 * sizeRatio, 0.14, 3), {
      up: new THREE.Vector3(0, 1, 0),
      caps: true,
    })
    watch.add(mesh(band, bandMat, "band"))
    // connect band to case (lugs)
    for (const sgn of [1, -1]) {
      const lug = mesh(new THREE.BoxGeometry(2.35 * sizeRatio, 0.8, 0.34), bandMat, "band-connector")
      lug.rotation.x = Math.PI / 2
      lug.position.set(0, sgn * (h / 2 + 0.25), baseZ + 0.15)
      lug.rotation.set(0, 0, 0)
      lug.scale.set(1, 1, 1)
      watch.add(lug)
    }
    let lastMinute = -1
    update = () => {
      const m = new Date().getMinutes()
      if (m !== lastMinute) {
        lastMinute = m
        drawSmartFace(faceCanvas, colors.detail)
        faceTex.needsUpdate = true
      }
    }
    // band runs along x around the wrist → rotate so straps go around forearm axis (y)
    // our loop lies in the XZ plane (around Y axis) – correct orientation already.
  } else {
    const R = 2.1 * sizeRatio
    const metalColor = colors.primary
    const caseMat = metalMat(metalColor, 0.18)
    const baseZ = WRIST_B + 0.25
    // case body (lathe profile)
    const profile = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(R * 0.92, 0),
      new THREE.Vector2(R, 0.15),
      new THREE.Vector2(R * 1.02, 0.55),
      new THREE.Vector2(R * 0.98, 0.95),
      new THREE.Vector2(R * 0.93, 1.05),
    ]
    const caseGeo = new THREE.LatheGeometry(profile, 64)
    const caseMesh = mesh(caseGeo, caseMat, "case")
    caseMesh.rotation.x = Math.PI / 2
    caseMesh.position.z = baseZ
    watch.add(caseMesh)
    // bezel
    const bezel = mesh(new THREE.TorusGeometry(R * 0.9, 0.16, 16, 96), metalMat(metalColor, 0.12), "bezel")
    bezel.position.z = baseZ + 1.08
    watch.add(bezel)
    // dial
    const { canvas, tex } = makeDialCanvas(512)
    ;(tex as THREE.Texture & { userData: { own?: boolean } }).userData = { own: true }
    drawChronoDial(canvas, colors.secondary, colors.detail, metalColor)
    tex.needsUpdate = true
    const dial = mesh(
      new THREE.CircleGeometry(R * 0.86, 64),
      new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.35, metalness: 0.2, clearcoat: 0.6 }),
      "dial"
    )
    dial.position.z = baseZ + 0.98
    watch.add(dial)
    // hands
    const handMat = metalMat(metalColor, 0.15)
    const secMat = new THREE.MeshStandardMaterial({ color: col(colors.detail), roughness: 0.4, metalness: 0.3 })
    const makeHand = (len: number, width: number, mat: THREE.Material, z: number) => {
      const g = new THREE.Group()
      const bar = mesh(new THREE.BoxGeometry(width, len, 0.04), mat, "hand")
      bar.position.y = len / 2 - len * 0.12
      g.add(bar)
      g.position.z = baseZ + z
      watch.add(g)
      return g
    }
    const hourH = makeHand(R * 0.5, 0.16, handMat, 1.02)
    const minH = makeHand(R * 0.75, 0.12, handMat, 1.05)
    const secH = makeHand(R * 0.82, 0.035, secMat, 1.08)
    const hub = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 16), handMat, "hub")
    hub.rotation.x = Math.PI / 2
    hub.position.z = baseZ + 1.1
    watch.add(hub)
    // sapphire crystal (domed)
    const crystal = mesh(
      new THREE.SphereGeometry(R * 2.4, 48, 12, 0, Math.PI * 2, 0, Math.asin((R * 0.88) / (R * 2.4))),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.12,
        roughness: 0,
        metalness: 0,
        clearcoat: 1,
        envMapIntensity: 2.2,
        depthWrite: false,
      }),
      "crystal"
    )
    crystal.castShadow = false
    crystal.rotation.x = Math.PI / 2
    crystal.position.z = baseZ + 1.12 - R * 2.4 * Math.cos(Math.asin((R * 0.88) / (R * 2.4)))
    crystal.renderOrder = 3
    watch.add(crystal)
    // crown + pushers
    const crown = mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.5, 24), caseMat, "crown")
    crown.rotation.z = Math.PI / 2
    crown.position.set(R + 0.3, 0, baseZ + 0.55)
    watch.add(crown)
    for (const ang of [0.6, -0.6]) {
      const pusher = mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.55, 16), caseMat, "pusher")
      pusher.rotation.z = Math.PI / 2 - ang
      pusher.position.set(Math.cos(ang) * (R + 0.25), Math.sin(ang) * (R + 0.25), baseZ + 0.55)
      watch.add(pusher)
    }
    // lugs
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        const lug = mesh(new THREE.BoxGeometry(0.42, 1.1, 0.5), caseMat, "lug")
        lug.position.set(sx * 1.05 * sizeRatio, sy * (R + 0.35), baseZ + 0.35)
        lug.rotation.x = -sy * 0.35
        watch.add(lug)
      }
    }
    // strap: steel bracelet for silver, leather for gold / rose
    const isSteel = /silver|stainless/i.test(colors.variantName)
    const loop = strapLoop(WRIST_A + 0.2, WRIST_B + 0.2, 0.42, 72)
    if (isSteel) {
      const linkMat = metalMat(metalColor, 0.22, true)
      for (let i = 0; i < loop.length - 1; i++) {
        const p0 = loop[i]
        const p1 = loop[i + 1]
        const mid = p0.clone().add(p1).multiplyScalar(0.5)
        const len = p0.distanceTo(p1)
        for (const [dy, wdt] of [
          [0, 0.8],
          [0.82, 0.62],
          [-0.82, 0.62],
        ] as const) {
          const link = mesh(new THREE.BoxGeometry(len * 0.94, wdt, 0.32), linkMat, "link")
          link.position.set(mid.x, dy * sizeRatio, mid.z)
          link.rotation.y = -Math.atan2(p1.z - p0.z, p1.x - p0.x)
          watch.add(link)
        }
      }
    } else {
      const leather = new THREE.MeshPhysicalMaterial({
        color: col(colors.secondary).lerp(col("#5a3825"), 0.6),
        roughness: 0.58,
        sheen: 0.4,
        normalMap: leatherNormal(),
        normalScale: new THREE.Vector2(0.6, 0.6),
        clearcoat: 0.25,
        clearcoatRoughness: 0.5,
      })
      const strap = sweep(loop, roundedRectProfile(0.4, 2.0 * sizeRatio, 0.15, 3), {
        up: new THREE.Vector3(0, 1, 0),
        caps: true,
      })
      watch.add(mesh(strap, leather, "strap"))
      // stitching
      const stitchMat = new THREE.MeshStandardMaterial({ color: col("#f1e5d1"), roughness: 0.8 })
      for (const dy of [0.82, -0.82]) {
        const sl = strapLoop(WRIST_A + 0.42, WRIST_B + 0.42, 0.5, 72).map((p) => p.clone().setY(dy * sizeRatio))
        watch.add(mesh(sweep(sl, circleProfile(0.03, 4)), stitchMat, "stitch"))
      }
      // buckle on the underside
      const buckle = mesh(new THREE.TorusGeometry(1.1, 0.09, 8, 4, Math.PI * 2), metalMat(metalColor, 0.2), "buckle")
      buckle.rotation.set(Math.PI / 2, Math.PI / 4, 0)
      buckle.scale.set(1, 1, 1)
      buckle.position.set(0, 0, -(WRIST_B + 0.5))
      watch.add(buckle)
    }
    update = () => {
      const now = new Date()
      const ms = now.getMilliseconds()
      const s = now.getSeconds() + ms / 1000
      const m = now.getMinutes() + s / 60
      const h = (now.getHours() % 12) + m / 60
      secH.rotation.z = -(s / 60) * Math.PI * 2
      minH.rotation.z = -(m / 60) * Math.PI * 2
      hourH.rotation.z = -(h / 12) * Math.PI * 2
    }
    update(0)
  }

  return { root, kind: "watch", update, dispose: () => disposeGroup(root) }
}

// ===========================================================================
// Public factory
// ===========================================================================
export function buildProductModel(type: Model3DType, colors: ModelColors, sizeRatio = 1): BuiltModel {
  switch (type) {
    case "wayfarer":
    case "aviator":
    case "round":
      return buildEyewear(type, colors, sizeRatio)
    case "cap":
    case "bucket":
    case "fedora":
      return buildHeadwear(type, colors, sizeRatio)
    case "shirt":
    case "hoodie":
    case "blazer":
      return buildApparel(type, colors, sizeRatio)
    case "smartwatch":
    case "chronograph":
    default:
      return buildWatch(type === "chronograph" ? "chronograph" : "smartwatch", colors, sizeRatio)
  }
}

