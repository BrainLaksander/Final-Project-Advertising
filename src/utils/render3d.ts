import React, { useEffect, useRef, useState } from "react"
import type { Model3DType, ARAnchorType } from "../data/products"
import { CANONICAL_FACE_POSITIONS } from "../ar/canonicalFace"
import { handArmTracker, type BodyArmTrackingResult } from "../ar/handArmTracker"
import { realSizeRatio, kindOfModel } from "../ar/models"
import { renderWebGLModelToCanvas } from "../ar/webglRenderer"

// ============================================================================
// 3D VECTOR, MATRIX & PHOTOREALISTIC PBR SHADING ENGINE
// ============================================================================

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Point2D {
  x: number
  y: number
}

export interface AnatomicalAnchors {
  leftEye: Point2D
  rightEye: Point2D
  sellion: Point2D
  noseTip: Point2D
  forehead: Point2D
  chin: Point2D
  leftTemple: Point2D
  rightTemple: Point2D
  leftJaw: Point2D
  rightJaw: Point2D
  faceWidthPx: number
  faceHeightPx: number
  interPupilPx: number
  faceShape: "Oval" | "Persegi" | "Bulat" | "Hati"
  recommendedSize: "S" | "M" | "L" | "XL"
}

export interface Pose3D {
  cx: number
  cy: number
  scale: number
  yaw: number   // +yaw = looking toward right of canvas (+X)
  pitch: number // +pitch = looking down (+Y)
  roll: number  // +roll = clockwise tilt in canvas plane
  depthZ: number
  pxPerCmX?: number
  pxPerCmY?: number
  pxPerCm?: number
  sizeScale?: number
  userScale?: number
  anchors?: AnatomicalAnchors
  armTracking?: BodyArmTrackingResult
  torsoDetected?: boolean
}

export interface Face3D {
  verts: Vec3[]
  color: string
  secondaryGradientColor?: string
  opacity?: number
  metallic?: number      // 0..1
  roughness?: number     // 0..1
  shininess?: number     // specular exponent
  twoSided?: boolean
  strokeColor?: string
  strokeWidth?: number
  cullBehindEllipsoid?: { rx: number; ry: number; rz: number; ox?: number; oy?: number; oz?: number }
  zBias?: number
  isGlare?: boolean
  isShadow?: boolean
  smoothSeam?: boolean
}

export interface Mesh3DOptions {
  primaryColor: string
  secondaryColor: string
  detailColor: string
  variantName?: string
  timeMs?: number
  wireframe?: boolean
}

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z }
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  }
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

export function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1
  return { x: v.x / len, y: v.y / len, z: v.z / len }
}

/**
 * Rotate a 3D point in model space where:
 * +X is right on screen, +Y is down on screen, +Z is forward toward the viewer.
 * - yaw > 0 rotates the front (+Z) toward the right of the screen (+X).
 * - pitch > 0 rotates the front (+Z) downward (+Y) when nodding down.
 * - roll > 0 tilts clockwise in the XY screen plane.
 */
export function rotateVec3(p: Vec3, pitch: number, yaw: number, roll: number): Vec3 {
  // 1. Pitch around X-axis (+pitch moves +Z toward +Y)
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  const x1 = p.x
  const y1 = p.y * cp + p.z * sp
  const z1 = -p.y * sp + p.z * cp

  // 2. Yaw around Y-axis (+yaw moves +Z toward +X)
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const x2 = x1 * cy + z1 * sy
  const y2 = y1
  const z2 = -x1 * sy + z1 * cy

  // 3. Roll around Z-axis
  const cr = Math.cos(roll)
  const sr = Math.sin(roll)
  const x3 = x2 * cr - y2 * sr
  const y3 = x2 * sr + y2 * cr
  const z3 = z2

  return { x: x3, y: y3, z: z3 }
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim()
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ]
  }
  const num = parseInt(clean.slice(0, 6), 16)
  if (Number.isNaN(num)) return [30, 41, 59]
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

function shadeColorPBR(
  hex: string,
  normal: Vec3,
  metallic = 0.35,
  shininess = 36,
  opacity = 1
): string {
  const [r0, g0, b0] = parseHexColor(hex)

  // Three-point studio lighting: Key light (top-left-front), Rim light (top-right), Warm bounce (bottom)
  const keyDir = norm3({ x: -0.34, y: -0.58, z: 0.74 })
  const fillDir = norm3({ x: 0.58, y: -0.22, z: 0.65 })
  const bounceDir = norm3({ x: 0.0, y: 0.85, z: 0.45 })
  const viewDir = { x: 0, y: 0, z: 1 }

  // Half-Lambert wrap diffuse for realistic soft studio falloff (prevents harsh cartoon banding)
  const rawKey = dot3(normal, keyDir)
  const wrapKey = Math.pow(rawKey * 0.5 + 0.5, 1.35)
  const fill = Math.max(0, dot3(normal, fillDir))
  const bounce = Math.max(0, dot3(normal, bounceDir))

  // Blinn-Phong Halfway vector H = normalize(L + V)
  const hx = keyDir.x + viewDir.x
  const hy = keyDir.y + viewDir.y
  const hz = keyDir.z + viewDir.z
  const hNorm = norm3({ x: hx, y: hy, z: hz })
  const ndoth = Math.max(0, dot3(normal, hNorm))
  const spec = Math.pow(ndoth, shininess) * (0.28 + metallic * 0.82)

  // Fresnel rim sheen at grazing angles
  const ndotv = Math.max(0, normal.z)
  const fresnel = Math.pow(1 - ndotv, 3.2) * (0.14 + metallic * 0.25)

  // Metallic materials tint their base diffuse darker and boost specular reflection
  const diffuseWeight = 1 - metallic * 0.28
  const lit = (0.34 + wrapKey * 0.56 + fill * 0.18 + bounce * 0.08) * diffuseWeight

  // Mix specular between white and metallic tint
  const specR = 255 * (1 - metallic * 0.3) + r0 * (metallic * 0.3)
  const specG = 255 * (1 - metallic * 0.3) + g0 * (metallic * 0.3)
  const specB = 255 * (1 - metallic * 0.3) + b0 * (metallic * 0.3)

  const r = Math.min(255, Math.max(0, Math.round(r0 * lit + specR * spec + 220 * fresnel)))
  const g = Math.min(255, Math.max(0, Math.round(g0 * lit + specG * spec + 230 * fresnel)))
  const b = Math.min(255, Math.max(0, Math.round(b0 * lit + specB * spec + 250 * fresnel)))

  if (opacity < 0.999) {
    return `rgba(${r},${g},${b},${opacity.toFixed(3)})`
  }
  return `rgb(${r},${g},${b})`
}

// Helper: Extrude a 2D polygon in Z with optional curved Z profile
function extrudePolygon3D(
  pts2d: { x: number; y: number }[],
  zFront: number,
  zBack: number,
  frontColor: string,
  sideColor: string,
  opts?: {
    metallic?: number
    shininess?: number
    opacity?: number
    cullBehindEllipsoid?: Face3D["cullBehindEllipsoid"]
    zBias?: number
    curvatureX?: number
  }
): Face3D[] {
  const faces: Face3D[] = []
  const n = pts2d.length
  if (n < 3) return faces
  const curve = opts?.curvatureX ?? 0

  const zAt = (x: number, baseZ: number) => baseZ - x * x * curve

  // Front face
  faces.push({
    verts: pts2d.map((p) => v3(p.x, p.y, zAt(p.x, zFront))),
    color: frontColor,
    metallic: opts?.metallic ?? 0.4,
    shininess: opts?.shininess ?? 36,
    opacity: opts?.opacity ?? 1,
    cullBehindEllipsoid: opts?.cullBehindEllipsoid,
    zBias: opts?.zBias,
    smoothSeam: true,
  })

  // Back face
  faces.push({
    verts: [...pts2d].reverse().map((p) => v3(p.x, p.y, zAt(p.x, zBack))),
    color: sideColor,
    metallic: opts?.metallic ?? 0.25,
    shininess: opts?.shininess ?? 20,
    opacity: opts?.opacity ?? 1,
    cullBehindEllipsoid: opts?.cullBehindEllipsoid,
    zBias: opts?.zBias,
    smoothSeam: true,
  })

  // Side walls
  for (let i = 0; i < n; i++) {
    const a = pts2d[i]
    const b = pts2d[(i + 1) % n]
    faces.push({
      verts: [
        v3(a.x, a.y, zAt(a.x, zFront)),
        v3(b.x, b.y, zAt(b.x, zFront)),
        v3(b.x, b.y, zAt(b.x, zBack)),
        v3(a.x, a.y, zAt(a.x, zBack)),
      ],
      color: sideColor,
      metallic: opts?.metallic ?? 0.35,
      shininess: opts?.shininess ?? 28,
      opacity: opts?.opacity ?? 1,
      cullBehindEllipsoid: opts?.cullBehindEllipsoid,
      zBias: opts?.zBias,
      smoothSeam: true,
    })
  }
  return faces
}

// Helper: Extrude a hollow 3D ring with anatomical face-wrap curvature (`curvatureX`)
function extrudeCurvedRing3D(
  outerPts: { x: number; y: number }[],
  innerPts: { x: number; y: number }[],
  zFront: number,
  zBack: number,
  frontColor: string,
  sideColor: string,
  metallic = 0.45,
  shininess = 42,
  curvatureX = 0.14
): Face3D[] {
  const faces: Face3D[] = []
  const n = Math.min(outerPts.length, innerPts.length)
  const zWrap = (x: number, zBase: number) => zBase - x * x * curvatureX

  for (let i = 0; i < n; i++) {
    const ni = (i + 1) % n
    const o1 = outerPts[i]
    const o2 = outerPts[ni]
    const i1 = innerPts[i]
    const i2 = innerPts[ni]

    // Front bevel quad
    faces.push({
      verts: [
        v3(o1.x, o1.y, zWrap(o1.x, zFront)),
        v3(o2.x, o2.y, zWrap(o2.x, zFront)),
        v3(i2.x, i2.y, zWrap(i2.x, zFront)),
        v3(i1.x, i1.y, zWrap(i1.x, zFront)),
      ],
      color: frontColor,
      metallic,
      shininess,
      smoothSeam: true,
    })
    // Back quad
    faces.push({
      verts: [
        v3(i1.x, i1.y, zWrap(i1.x, zBack)),
        v3(i2.x, i2.y, zWrap(i2.x, zBack)),
        v3(o2.x, o2.y, zWrap(o2.x, zBack)),
        v3(o1.x, o1.y, zWrap(o1.x, zBack)),
      ],
      color: sideColor,
      metallic: metallic * 0.75,
      shininess: 22,
      smoothSeam: true,
    })
    // Outer wall
    faces.push({
      verts: [
        v3(o1.x, o1.y, zWrap(o1.x, zFront)),
        v3(o2.x, o2.y, zWrap(o2.x, zFront)),
        v3(o2.x, o2.y, zWrap(o2.x, zBack)),
        v3(o1.x, o1.y, zWrap(o1.x, zBack)),
      ],
      color: sideColor,
      metallic,
      shininess,
      smoothSeam: true,
    })
    // Inner rim depth wall
    faces.push({
      verts: [
        v3(i2.x, i2.y, zWrap(i2.x, zFront)),
        v3(i1.x, i1.y, zWrap(i1.x, zFront)),
        v3(i1.x, i1.y, zWrap(i1.x, zBack)),
        v3(i2.x, i2.y, zWrap(i2.x, zBack)),
      ],
      color: sideColor,
      metallic,
      shininess,
      smoothSeam: true,
    })
  }
  return faces
}

// ============================================================================
// HIGH-RESOLUTION REALISTIC 3D MESH GENERATORS
// ============================================================================

function buildEyewear3DMesh(type: "wayfarer" | "aviator" | "round", opts: Mesh3DOptions): Face3D[] {
  const faces: Face3D[] = []
  const { primaryColor, secondaryColor, detailColor } = opts
  const steps = 28 // High-resolution smooth curves (not blocky!)
  const zFront = 0.24
  const zBack = 0.11
  const isMetal = type === "aviator"
  const metallic = isMetal ? 0.92 : 0.55
  const shininess = isMetal ? 72 : 48
  const wrapCurve = 0.16 // Base wrap curvature around the face!

  for (const side of [-1, 1]) {
    const cx = side * 0.53
    const cy = 0.04
    const outerPts: { x: number; y: number }[] = []
    const innerPts: { x: number; y: number }[] = []

    const rxOuter = type === "round" ? 0.35 : type === "aviator" ? 0.40 : 0.39
    const ryOuter = type === "round" ? 0.33 : type === "aviator" ? 0.34 : 0.28
    const rimThick = type === "aviator" ? 0.028 : type === "round" ? 0.046 : 0.058

    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const cos = Math.cos(a)
      const sin = Math.sin(a)

      let shapeX = cos
      let shapeY = sin
      if (type === "wayfarer") {
        // Authentic Wayfarer pantoscopic contour: wider top browline, tapered lower cheek rim
        shapeX = Math.sign(cos) * Math.pow(Math.abs(cos), 0.68)
        shapeY = Math.sign(sin) * Math.pow(Math.abs(sin), 0.76)
        if (sin > 0) {
          shapeX *= 0.89 - 0.05 * (side * cos < 0 ? 1 : 0)
        } else {
          shapeY *= 0.92
        }
      } else if (type === "aviator") {
        // Authentic Pilot teardrop contour
        if (sin > 0) {
          const outerDroop = side * cos > 0 ? 1.16 : 0.96
          shapeY *= outerDroop
          shapeX *= 0.95
        } else {
          shapeY *= 0.84
        }
      }

      outerPts.push({
        x: cx + shapeX * rxOuter,
        y: cy + shapeY * ryOuter,
      })
      innerPts.push({
        x: cx + shapeX * (rxOuter - rimThick),
        y: cy + shapeY * (ryOuter - rimThick),
      })
    }

    // Soft cast shadow behind each lens rim onto the user's face skin
    faces.push({
      verts: outerPts.map((p) => v3(p.x * 0.98, p.y + 0.045, 0.02 - p.x * p.x * wrapCurve)),
      color: "#090d16",
      opacity: 0.22,
      isShadow: true,
      zBias: -0.15,
      smoothSeam: true,
    })

    // 3D Curved Frame Rim
    faces.push(
      ...extrudeCurvedRing3D(
        outerPts,
        innerPts,
        zFront,
        zBack,
        primaryColor,
        secondaryColor,
        metallic,
        shininess,
        wrapCurve
      )
    )

    // Multi-layered Optical Glass Lens (Darker UV tint + subtle anti-reflective sheen)
    const zLens = (zFront + zBack) * 0.52
    faces.push({
      verts: innerPts.map((p) => v3(p.x, p.y, zLens - p.x * p.x * wrapCurve)),
      color: "#0f172a",
      opacity: type === "aviator" ? 0.52 : 0.42,
      metallic: 0.95,
      shininess: 90,
      twoSided: true,
      zBias: 0.01,
      smoothSeam: true,
    })

    // Optical coating tint layer
    faces.push({
      verts: innerPts.map((p) => v3(p.x, p.y, zLens + 0.005 - p.x * p.x * wrapCurve)),
      color: detailColor || "#38bdf8",
      opacity: 0.18,
      metallic: 0.95,
      shininess: 96,
      twoSided: true,
      zBias: 0.015,
      smoothSeam: true,
    })

    // Realistic Curved Fresnel Specular Highlight across top-left of lens
    faces.push({
      verts: [
        v3(cx - rxOuter * 0.52, cy - ryOuter * 0.52, zFront + 0.008 - cx * cx * wrapCurve),
        v3(cx + rxOuter * 0.18, cy - ryOuter * 0.56, zFront + 0.008 - cx * cx * wrapCurve),
        v3(cx - rxOuter * 0.05, cy + ryOuter * 0.28, zFront + 0.008 - cx * cx * wrapCurve),
        v3(cx - rxOuter * 0.58, cy + ryOuter * 0.12, zFront + 0.008 - cx * cx * wrapCurve),
      ],
      color: "#ffffff",
      opacity: 0.26,
      isGlare: true,
      zBias: 0.04,
      smoothSeam: true,
    })

    // Secondary thin reflection line
    faces.push({
      verts: [
        v3(cx + rxOuter * 0.24, cy - ryOuter * 0.48, zFront + 0.009 - cx * cx * wrapCurve),
        v3(cx + rxOuter * 0.34, cy - ryOuter * 0.44, zFront + 0.009 - cx * cx * wrapCurve),
        v3(cx + rxOuter * 0.10, cy + ryOuter * 0.34, zFront + 0.009 - cx * cx * wrapCurve),
        v3(cx + rxOuter * 0.01, cy + ryOuter * 0.32, zFront + 0.009 - cx * cx * wrapCurve),
      ],
      color: "#ffffff",
      opacity: 0.16,
      isGlare: true,
      zBias: 0.042,
      smoothSeam: true,
    })

    // Translucent Silicone Nose Pads (inner nose bridge contact)
    const padX = side * 0.15
    const padY = cy + 0.02
    faces.push(
      ...extrudePolygon3D(
        [
          { x: padX - 0.022, y: padY - 0.05 },
          { x: padX + 0.022, y: padY - 0.05 },
          { x: padX + 0.026, y: padY + 0.05 },
          { x: padX - 0.026, y: padY + 0.05 },
        ],
        zBack,
        zBack - 0.06,
        "#e2e8f0",
        "#94a3b8",
        { metallic: 0.6, opacity: 0.75 }
      )
    )

    // Outer Endpiece & Metallic Pin Rivets (Classic Wayfarer/Round detail)
    const endX1 = side * (0.53 + rxOuter - 0.02)
    const endX2 = side * (0.53 + rxOuter + 0.075)
    faces.push(
      ...extrudePolygon3D(
        [
          { x: Math.min(endX1, endX2), y: cy - ryOuter * 0.68 },
          { x: Math.max(endX1, endX2), y: cy - ryOuter * 0.68 },
          { x: Math.max(endX1, endX2), y: cy - ryOuter * 0.26 },
          { x: Math.min(endX1, endX2), y: cy - ryOuter * 0.26 },
        ],
        zFront - 0.01,
        zBack - 0.02,
        primaryColor,
        secondaryColor,
        { metallic, shininess, curvatureX: wrapCurve }
      )
    )

    // Silver/Gold Diamond Rivet Pin on front endpiece
    const rivetCx = side * (0.53 + rxOuter + 0.015)
    const rivetCy = cy - ryOuter * 0.47
    faces.push({
      verts: [
        v3(rivetCx - 0.028, rivetCy, zFront + 0.012 - rivetCx * rivetCx * wrapCurve),
        v3(rivetCx, rivetCy - 0.014, zFront + 0.012 - rivetCx * rivetCx * wrapCurve),
        v3(rivetCx + 0.028, rivetCy, zFront + 0.012 - rivetCx * rivetCx * wrapCurve),
        v3(rivetCx, rivetCy + 0.014, zFront + 0.012 - rivetCx * rivetCx * wrapCurve),
      ],
      color: "#e2e8f0",
      metallic: 0.95,
      shininess: 80,
      zBias: 0.05,
      smoothSeam: true,
    })

    // 3D Sculpted Temple Arms (Gagang Kacamata) extending from hinge (-Z) to ear
    const armStartX = side * (0.53 + rxOuter + 0.045)
    const armEndX = side * 0.98
    const zSegments = 6
    const zStart = zBack - armStartX * armStartX * wrapCurve
    const zEnd = -0.98
    for (let s = 0; s < zSegments; s++) {
      const t0 = s / zSegments
      const t1 = (s + 1) / zSegments
      const zs0 = zStart + (zEnd - zStart) * t0
      const zs1 = zStart + (zEnd - zStart) * t1
      const xs0 = armStartX + (armEndX - armStartX) * Math.pow(t0, 0.85)
      const xs1 = armStartX + (armEndX - armStartX) * Math.pow(t1, 0.85)

      // Realistic ear drop curve at rear 30% of temple arm
      const drop0 = t0 > 0.65 ? Math.pow((t0 - 0.65) / 0.35, 1.6) * 0.22 : 0
      const drop1 = t1 > 0.65 ? Math.pow((t1 - 0.65) / 0.35, 1.6) * 0.22 : 0
      const ys0 = cy - ryOuter * 0.46 + drop0
      const ys1 = cy - ryOuter * 0.46 + drop1

      // Taper thickness along temple
      const thick0 = (isMetal ? 0.022 : 0.044) * (1 - t0 * 0.25)
      const thick1 = (isMetal ? 0.022 : 0.044) * (1 - t1 * 0.25)

      faces.push({
        verts: [
          v3(xs0, ys0 - thick0, zs0),
          v3(xs1, ys1 - thick1, zs1),
          v3(xs1, ys1 + thick1, zs1),
          v3(xs0, ys0 + thick0, zs0),
        ],
        color: s === 0 ? primaryColor : secondaryColor,
        metallic,
        shininess,
        twoSided: true,
        cullBehindEllipsoid: { rx: 0.86, ry: 1.08, rz: 0.82, oz: -0.36 },
        smoothSeam: true,
      })
    }
  }

  // Sculpted 3D Nose Bridge Arch curving forward in +Z
  const bridgeSegs = 8
  const bridgeY = type === "aviator" ? -0.10 : -0.06
  const bridgeThick = isMetal ? 0.024 : 0.044
  for (let i = 0; i < bridgeSegs; i++) {
    const u0 = -0.17 + (i / bridgeSegs) * 0.34
    const u1 = -0.17 + ((i + 1) / bridgeSegs) * 0.34
    const archY0 = bridgeY - Math.cos((u0 / 0.17) * (Math.PI * 0.5)) * 0.045
    const archY1 = bridgeY - Math.cos((u1 / 0.17) * (Math.PI * 0.5)) * 0.045
    const archZ0 = zFront + Math.cos((u0 / 0.17) * (Math.PI * 0.5)) * 0.04
    const archZ1 = zFront + Math.cos((u1 / 0.17) * (Math.PI * 0.5)) * 0.04

    faces.push(
      ...extrudePolygon3D(
        [
          { x: u0, y: archY0 - bridgeThick },
          { x: u1, y: archY1 - bridgeThick },
          { x: u1, y: archY1 + bridgeThick },
          { x: u0, y: archY0 + bridgeThick },
        ],
        (archZ0 + archZ1) * 0.5,
        zBack + 0.02,
        primaryColor,
        secondaryColor,
        { metallic, shininess }
      )
    )
  }

  // Aviator Top Sweatbar (Double Bridge)
  if (type === "aviator") {
    faces.push(
      ...extrudePolygon3D(
        [
          { x: -0.28, y: -0.22 },
          { x: 0.28, y: -0.22 },
          { x: 0.27, y: -0.19 },
          { x: -0.27, y: -0.19 },
        ],
        zFront + 0.02,
        zBack + 0.04,
        primaryColor,
        secondaryColor,
        { metallic: 0.94, shininess: 76 }
      )
    )
  }

  return faces
}

function buildHeadwear3DMesh(type: "cap" | "bucket" | "fedora", opts: Mesh3DOptions): Face3D[] {
  const faces: Face3D[] = []
  const { primaryColor, secondaryColor, detailColor } = opts
  const lonSteps = 28 // Smooth high-res dome
  const latSteps = 10

  // Forehead contact ambient occlusion shadow band
  for (let j = 0; j < lonSteps; j++) {
    const p0 = -Math.PI * 0.45 + (j / lonSteps) * (Math.PI * 0.9)
    const p1 = -Math.PI * 0.45 + ((j + 1) / lonSteps) * (Math.PI * 0.9)
    faces.push({
      verts: [
        v3(Math.sin(p0) * 0.91, 0.02, Math.cos(p0) * 0.91),
        v3(Math.sin(p1) * 0.91, 0.02, Math.cos(p1) * 0.91),
        v3(Math.sin(p1) * 0.89, 0.11, Math.cos(p1) * 0.88),
        v3(Math.sin(p0) * 0.89, 0.11, Math.cos(p0) * 0.88),
      ],
      color: "#090d16",
      opacity: 0.28,
      isShadow: true,
      zBias: -0.1,
      smoothSeam: true,
    })
  }

  if (type === "cap") {
    // 1. Realistic 6-Panel Baseball Crown with structured front buckram profile
    const rx = 0.93
    const ry = 0.72
    const rz = 0.98
    for (let i = 0; i < latSteps; i++) {
      const t0 = (i / latSteps) * (Math.PI * 0.5)
      const t1 = ((i + 1) / latSteps) * (Math.PI * 0.5)
      for (let j = 0; j < lonSteps; j++) {
        const p0 = (j / lonSteps) * Math.PI * 2
        const p1 = ((j + 1) / lonSteps) * Math.PI * 2

        const pt = (lat: number, lon: number): Vec3 => {
          // Slightly steeper structured athletic front crown
          const frontBoost = Math.max(0, Math.cos(lon)) * Math.sin(lat * 2) * 0.06
          return v3(
            Math.cos(lat) * Math.sin(lon) * rx,
            -Math.sin(lat) * ry - frontBoost * 0.4,
            Math.cos(lat) * Math.cos(lon) * (rz + frontBoost)
          )
        }

        faces.push({
          verts: [pt(t0, p0), pt(t0, p1), pt(t1, p1), pt(t1, p0)],
          color: primaryColor,
          metallic: 0.14,
          shininess: 18,
          twoSided: true,
          smoothSeam: true,
          cullBehindEllipsoid: { rx: 0.84, ry: 0.9, rz: 0.78, oy: 0.25, oz: -0.25 },
        })
      }
    }

    // Top Squatchee Button
    const btnSteps = 10
    const btnPts = Array.from({ length: btnSteps }, (_, k) => {
      const a = (k / btnSteps) * Math.PI * 2
      return v3(Math.cos(a) * 0.065, -ry - 0.015, Math.sin(a) * 0.065)
    })
    faces.push({
      verts: btnPts,
      color: secondaryColor,
      metallic: 0.3,
      shininess: 24,
      twoSided: true,
      smoothSeam: true,
    })

    // 3D Raised Embroidered/Metallic Front Crest Emblem
    faces.push(
      ...extrudePolygon3D(
        [
          { x: -0.18, y: -0.38 },
          { x: 0.0, y: -0.44 },
          { x: 0.18, y: -0.38 },
          { x: 0.14, y: -0.16 },
          { x: 0.0, y: -0.11 },
          { x: -0.14, y: -0.16 },
        ],
        rz * 0.97,
        rz * 0.91,
        detailColor || "#f8fafc",
        secondaryColor,
        { metallic: 0.65, shininess: 50, zBias: 0.05, curvatureX: 0.2 }
      )
    )

    // 2. Curved 3D Athletic Visor / Bill with realistic thickness & under-visor contrast
    const visorSteps = 18
    const visorDepthSteps = 5
    for (let d = 0; d < visorDepthSteps; d++) {
      const r0 = d / visorDepthSteps
      const r1 = (d + 1) / visorDepthSteps
      const zLen0 = 0.01 + r0 * 0.74
      const zLen1 = 0.01 + r1 * 0.74

      for (let s = 0; s < visorSteps; s++) {
        const u0 = -0.82 + (s / visorSteps) * 1.64
        const u1 = -0.82 + ((s + 1) / visorSteps) * 1.64

        const visorPt = (u: number, zExt: number, yOff: number): Vec3 => {
          // Smooth parabolic curve at front tip of bill
          const tipRound = Math.cos(u * 1.08)
          const actualZ = zExt * (0.65 + 0.35 * tipRound)
          const widthTaper = 1 - actualZ * 0.18
          const x = Math.sin(u) * rx * widthTaper
          const archY = (1 - Math.cos(u * 1.22)) * 0.24 - 0.06 + actualZ * 0.18 + yOff
          const z = Math.cos(u) * rz * 0.93 + actualZ
          return v3(x, archY, z)
        }

        // Upper visor surface
        faces.push({
          verts: [
            visorPt(u0, zLen0, -0.018),
            visorPt(u1, zLen0, -0.018),
            visorPt(u1, zLen1, -0.018),
            visorPt(u0, zLen1, -0.018),
          ],
          color: primaryColor,
          metallic: 0.22,
          shininess: 26,
          twoSided: true,
          zBias: 0.03,
          smoothSeam: true,
        })
        // Under-visor dark anti-glare surface
        faces.push({
          verts: [
            visorPt(u0, zLen1, 0.012),
            visorPt(u1, zLen1, 0.012),
            visorPt(u1, zLen0, 0.012),
            visorPt(u0, zLen0, 0.012),
          ],
          color: secondaryColor,
          metallic: 0.1,
          shininess: 12,
          twoSided: true,
          smoothSeam: true,
        })
      }
    }
  } else if (type === "bucket") {
    const topR = 0.76
    const botR = 0.93
    const topY = -0.60
    const botY = -0.02
    const crownRows = 4
    for (let r = 0; r < crownRows; r++) {
      const v0 = r / crownRows
      const v1 = (r + 1) / crownRows
      const rad0 = topR + (botR - topR) * Math.pow(v0, 0.9)
      const rad1 = topR + (botR - topR) * Math.pow(v1, 0.9)
      const y0 = topY + (botY - topY) * v0
      const y1 = topY + (botY - topY) * v1

      for (let j = 0; j < lonSteps; j++) {
        const p0 = (j / lonSteps) * Math.PI * 2
        const p1 = ((j + 1) / lonSteps) * Math.PI * 2

        faces.push({
          verts: [
            v3(Math.sin(p0) * rad0, y0, Math.cos(p0) * rad0),
            v3(Math.sin(p1) * rad0, y0, Math.cos(p1) * rad0),
            v3(Math.sin(p1) * rad1, y1, Math.cos(p1) * rad1),
            v3(Math.sin(p0) * rad1, y1, Math.cos(p0) * rad1),
          ],
          color: r === crownRows - 1 ? secondaryColor : primaryColor,
          metallic: 0.12,
          shininess: 14,
          twoSided: true,
          smoothSeam: true,
          cullBehindEllipsoid: { rx: 0.84, ry: 0.9, rz: 0.78, oy: 0.25, oz: -0.25 },
        })
      }
    }

    // Smoothly domed flat crown top
    for (let j = 0; j < lonSteps; j++) {
      const p0 = (j / lonSteps) * Math.PI * 2
      const p1 = ((j + 1) / lonSteps) * Math.PI * 2
      faces.push({
        verts: [
          v3(0, topY - 0.05, 0),
          v3(Math.sin(p1) * topR, topY, Math.cos(p1) * topR),
          v3(Math.sin(p0) * topR, topY, Math.cos(p0) * topR),
        ],
        color: primaryColor,
        metallic: 0.14,
        shininess: 16,
        twoSided: true,
        smoothSeam: true,
      })

      // Multi-ring draped 360° Bucket Brim
      const brimMidR = 1.13
      const brimOutR = 1.32
      const wave0 = Math.sin(p0 * 5) * 0.022
      const wave1 = Math.sin(p1 * 5) * 0.022
      faces.push({
        verts: [
          v3(Math.sin(p0) * botR, botY, Math.cos(p0) * botR),
          v3(Math.sin(p1) * botR, botY, Math.cos(p1) * botR),
          v3(Math.sin(p1) * brimMidR, 0.10 + wave1 * 0.5, Math.cos(p1) * brimMidR),
          v3(Math.sin(p0) * brimMidR, 0.10 + wave0 * 0.5, Math.cos(p0) * brimMidR),
        ],
        color: primaryColor,
        metallic: 0.16,
        shininess: 18,
        twoSided: true,
        smoothSeam: true,
        cullBehindEllipsoid: { rx: 0.84, ry: 0.95, rz: 0.78, oy: 0.3, oz: -0.3 },
      })
      faces.push({
        verts: [
          v3(Math.sin(p0) * brimMidR, 0.10 + wave0 * 0.5, Math.cos(p0) * brimMidR),
          v3(Math.sin(p1) * brimMidR, 0.10 + wave1 * 0.5, Math.cos(p1) * brimMidR),
          v3(Math.sin(p1) * brimOutR, 0.23 + wave1, Math.cos(p1) * brimOutR),
          v3(Math.sin(p0) * brimOutR, 0.23 + wave0, Math.cos(p0) * brimOutR),
        ],
        color: primaryColor,
        metallic: 0.16,
        shininess: 18,
        twoSided: true,
        smoothSeam: true,
        cullBehindEllipsoid: { rx: 0.84, ry: 0.95, rz: 0.78, oy: 0.3, oz: -0.3 },
      })
    }
  } else {
    // FEDORA 3D: Smooth Felt Teardrop Crown + Grosgrain Satin Band + Curved Snap Brim
    const topR = 0.70
    const botR = 0.92
    const topY = -0.64
    const botY = -0.03
    const crownRows = 5
    for (let r = 0; r < crownRows; r++) {
      const v0 = r / crownRows
      const v1 = (r + 1) / crownRows

      for (let j = 0; j < lonSteps; j++) {
        const p0 = (j / lonSteps) * Math.PI * 2
        const p1 = ((j + 1) / lonSteps) * Math.PI * 2

        const fedoraCrownPt = (v: number, p: number): Vec3 => {
          const pinch = 1 - (1 - v) * 0.16 * Math.max(0, Math.cos(p)) * Math.abs(Math.sin(p * 2))
          const rad = (topR + (botR - topR) * v) * pinch
          const dip = -(1 - v) * 0.055 * Math.cos(p * 2)
          const y = topY + (botY - topY) * v + dip
          return v3(Math.sin(p) * rad, y, Math.cos(p) * rad * 1.07)
        }

        const isBand = r === crownRows - 1
        faces.push({
          verts: [
            fedoraCrownPt(v0, p0),
            fedoraCrownPt(v0, p1),
            fedoraCrownPt(v1, p1),
            fedoraCrownPt(v1, p0),
          ],
          color: isBand ? detailColor || "#d97706" : primaryColor,
          metallic: isBand ? 0.68 : 0.2,
          shininess: isBand ? 54 : 22,
          twoSided: true,
          smoothSeam: true,
          zBias: isBand ? 0.02 : 0,
          cullBehindEllipsoid: { rx: 0.84, ry: 0.92, rz: 0.78, oy: 0.25, oz: -0.25 },
        })
      }
    }

    // Crown top & Wide Snap Brim
    for (let j = 0; j < lonSteps; j++) {
      const p0 = (j / lonSteps) * Math.PI * 2
      const p1 = ((j + 1) / lonSteps) * Math.PI * 2
      const pinch0 = 1 - 0.16 * Math.max(0, Math.cos(p0)) * Math.abs(Math.sin(p0 * 2))
      const pinch1 = 1 - 0.16 * Math.max(0, Math.cos(p1)) * Math.abs(Math.sin(p1 * 2))
      const dip0 = -0.055 * Math.cos(p0 * 2)
      const dip1 = -0.055 * Math.cos(p1 * 2)

      faces.push({
        verts: [
          v3(0, topY + 0.06, 0),
          v3(Math.sin(p1) * topR * pinch1, topY + dip1, Math.cos(p1) * topR * 1.07),
          v3(Math.sin(p0) * topR * pinch0, topY + dip0, Math.cos(p0) * topR * 1.07),
        ],
        color: secondaryColor,
        metallic: 0.2,
        shininess: 20,
        twoSided: true,
        smoothSeam: true,
      })

      const brimMidR = 1.20
      const brimOutR = 1.48
      const swoop0 = -Math.sin(p0) * Math.sin(p0) * 0.15 + Math.cos(p0) * 0.09
      const swoop1 = -Math.sin(p1) * Math.sin(p1) * 0.15 + Math.cos(p1) * 0.09

      faces.push({
        verts: [
          v3(Math.sin(p0) * botR, botY, Math.cos(p0) * botR * 1.07),
          v3(Math.sin(p1) * botR, botY, Math.cos(p1) * botR * 1.07),
          v3(Math.sin(p1) * brimMidR, botY + 0.03 + swoop1 * 0.45, Math.cos(p1) * brimMidR * 1.07),
          v3(Math.sin(p0) * brimMidR, botY + 0.03 + swoop0 * 0.45, Math.cos(p0) * brimMidR * 1.07),
        ],
        color: primaryColor,
        metallic: 0.22,
        shininess: 24,
        twoSided: true,
        smoothSeam: true,
        cullBehindEllipsoid: { rx: 0.84, ry: 0.95, rz: 0.78, oy: 0.3, oz: -0.3 },
      })
      faces.push({
        verts: [
          v3(Math.sin(p0) * brimMidR, botY + 0.03 + swoop0 * 0.45, Math.cos(p0) * brimMidR * 1.07),
          v3(Math.sin(p1) * brimMidR, botY + 0.03 + swoop1 * 0.45, Math.cos(p1) * brimMidR * 1.07),
          v3(Math.sin(p1) * brimOutR, botY + 0.05 + swoop1, Math.cos(p1) * brimOutR * 1.08),
          v3(Math.sin(p0) * brimOutR, botY + 0.05 + swoop0, Math.cos(p0) * brimOutR * 1.08),
        ],
        color: primaryColor,
        metallic: 0.22,
        shininess: 24,
        twoSided: true,
        smoothSeam: true,
        cullBehindEllipsoid: { rx: 0.84, ry: 0.95, rz: 0.78, oy: 0.3, oz: -0.3 },
      })
    }
  }

  return faces
}

function buildApparel3DMesh(type: "shirt" | "hoodie" | "blazer", opts: Mesh3DOptions): Face3D[] {
  const faces: Face3D[] = []
  const { primaryColor, secondaryColor, detailColor } = opts

  // High-resolution Anatomically Draped 3D Torso Mesh
  const cols = 14
  const rows = 8
  const topY = -0.64
  const botY = 0.90
  const shoulderW = 0.96
  const chestW = 0.86
  const waistW = 0.80

  const torsoPt = (r: number, c: number, zSide: 1 | -1): Vec3 => {
    const v = r / rows
    const u = (c / cols) * 2 - 1 // -1..1
    const absU = Math.abs(u)

    // Smooth anatomical width taper from shoulder -> chest -> waist
    const w =
      v < 0.3
        ? shoulderW * (1 - v * 0.2) + chestW * (v * 0.2)
        : chestW * (1 - (v - 0.3) * 0.4) + waistW * ((v - 0.3) * 0.4)

    // Anatomical neck opening dip at center top
    const neckDip =
      r <= 1 && absU < 0.42
        ? Math.cos((absU / 0.42) * (Math.PI * 0.5)) * 0.28 * (1 - v * 0.6)
        : 0

    // Natural trapezius/shoulder slope
    const shoulderDrop =
      absU > 0.38 ? Math.pow((absU - 0.38) / 0.62, 1.35) * 0.24 * (1 - v * 0.45) : 0

    const x = u * w
    const y = topY + v * (botY - topY) + neckDip + shoulderDrop

    // Realistic 3D chest volume + subtle vertical fabric drape waves
    const baseChestZ = Math.cos(u * Math.PI * 0.46) * (0.31 + Math.sin(v * Math.PI) * 0.11)
    const drapeWave = zSide === 1 ? Math.cos(u * Math.PI * 3) * 0.012 * v : 0
    const z = zSide * (baseChestZ + drapeWave)
    return v3(x, y, z)
  }

  // Dark inner neck cavity shadow so collar wraps realistically around the user's neck
  faces.push({
    verts: [
      v3(-0.32, -0.60, 0.08),
      v3(0.32, -0.60, 0.08),
      v3(0.24, -0.34, 0.18),
      v3(-0.24, -0.34, 0.18),
    ],
    color: "#090d16",
    opacity: 0.65,
    isShadow: true,
    zBias: -0.05,
    smoothSeam: true,
  })

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const f00 = torsoPt(r, c, 1)
      const f10 = torsoPt(r, c + 1, 1)
      const f11 = torsoPt(r + 1, c + 1, 1)
      const f01 = torsoPt(r + 1, c, 1)

      const uMid = ((c + 0.5) / cols) * 2 - 1
      const vMid = (r + 0.5) / rows
      const isBlazerInner = type === "blazer" && Math.abs(uMid) < 0.26 * (1 - vMid * 0.75) && r < 5

      faces.push({
        verts: [f00, f10, f11, f01],
        color: isBlazerInner ? detailColor || "#f8fafc" : primaryColor,
        metallic: type === "blazer" ? 0.26 : 0.12,
        shininess: type === "blazer" ? 24 : 14,
        twoSided: true,
        smoothSeam: true,
      })

      // Back torso surface
      const b00 = torsoPt(r, c, -1)
      const b10 = torsoPt(r, c + 1, -1)
      const b11 = torsoPt(r + 1, c + 1, -1)
      const b01 = torsoPt(r + 1, c, -1)
      faces.push({
        verts: [b01, b11, b10, b00],
        color: secondaryColor,
        metallic: 0.1,
        shininess: 10,
        twoSided: true,
        smoothSeam: true,
      })
    }
  }

  // Smooth 3D Cylindrical Tailored Sleeves (Left & Right)
  for (const side of [-1, 1]) {
    const sx0 = side * 0.88
    const sy0 = -0.44
    const sx1 = side * 1.42
    const sy1 = 0.42
    const sleeveSegs = 12
    const rTop = 0.24
    const rBot = 0.19
    for (let i = 0; i < sleeveSegs; i++) {
      const a0 = (i / sleeveSegs) * Math.PI * 2
      const a1 = ((i + 1) / sleeveSegs) * Math.PI * 2

      const pTop0 = v3(sx0 + Math.sin(a0) * 0.08, sy0 - Math.sin(a0) * rTop, Math.cos(a0) * rTop)
      const pTop1 = v3(sx0 + Math.sin(a1) * 0.08, sy0 - Math.sin(a1) * rTop, Math.cos(a1) * rTop)
      const pBot1 = v3(sx1 + Math.sin(a1) * 0.06, sy1 - Math.sin(a1) * rBot, Math.cos(a1) * rBot)
      const pBot0 = v3(sx1 + Math.sin(a0) * 0.06, sy1 - Math.sin(a0) * rBot, Math.cos(a0) * rBot)

      faces.push({
        verts: side === 1 ? [pTop0, pTop1, pBot1, pBot0] : [pTop1, pTop0, pBot0, pBot1],
        color: primaryColor,
        metallic: type === "blazer" ? 0.24 : 0.14,
        shininess: 16,
        twoSided: true,
        smoothSeam: true,
      })
    }
  }

  if (type === "shirt") {
    // 3D Back Collar Band wrapping behind neck
    const collarSegs = 10
    for (let i = 0; i < collarSegs; i++) {
      const a0 = -Math.PI * 0.75 + (i / collarSegs) * (Math.PI * 1.5)
      const a1 = -Math.PI * 0.75 + ((i + 1) / collarSegs) * (Math.PI * 1.5)
      const rCollar = 0.34
      faces.push({
        verts: [
          v3(Math.sin(a0) * rCollar, -0.66, Math.cos(a0) * 0.24),
          v3(Math.sin(a1) * rCollar, -0.66, Math.cos(a1) * 0.24),
          v3(Math.sin(a1) * (rCollar * 1.06), -0.50, Math.cos(a1) * 0.26),
          v3(Math.sin(a0) * (rCollar * 1.06), -0.50, Math.cos(a0) * 0.26),
        ],
        color: secondaryColor,
        metallic: 0.2,
        shininess: 20,
        twoSided: true,
        smoothSeam: true,
        cullBehindEllipsoid: { rx: 0.32, ry: 0.5, rz: 0.3, oy: -0.6, oz: -0.05 },
      })
    }

    // 3D Folded Point Collar Wings (Left & Right)
    for (const side of [-1, 1]) {
      faces.push(
        ...extrudePolygon3D(
          [
            { x: side * 0.03, y: -0.44 },
            { x: side * 0.34, y: -0.66 },
            { x: side * 0.42, y: -0.40 },
            { x: side * 0.22, y: -0.29 },
          ],
          0.35,
          0.27,
          primaryColor,
          secondaryColor,
          { metallic: 0.22, shininess: 24, zBias: 0.06, curvatureX: 0.15 }
        )
      )
    }

    // Center Stitched Placket & Mother-of-Pearl 3D Buttons
    faces.push(
      ...extrudePolygon3D(
        [
          { x: -0.052, y: -0.44 },
          { x: 0.052, y: -0.44 },
          { x: 0.052, y: 0.88 },
          { x: -0.052, y: 0.88 },
        ],
        0.37,
        0.33,
        secondaryColor,
        primaryColor,
        { zBias: 0.05 }
      )
    )

    for (const by of [-0.26, 0.0, 0.26, 0.52, 0.76]) {
      const btnPts = Array.from({ length: 10 }, (_, k) => {
        const a = (k / 10) * Math.PI * 2
        return { x: Math.cos(a) * 0.026, y: by + Math.sin(a) * 0.026 }
      })
      faces.push(
        ...extrudePolygon3D(btnPts, 0.40, 0.37, detailColor || "#ffffff", "#94a3b8", {
          metallic: 0.75,
          shininess: 60,
          zBias: 0.08,
        })
      )
    }

    // Left Breast Patch Pocket
    faces.push(
      ...extrudePolygon3D(
        [
          { x: 0.20, y: -0.16 },
          { x: 0.48, y: -0.16 },
          { x: 0.48, y: 0.14 },
          { x: 0.34, y: 0.19 },
          { x: 0.20, y: 0.14 },
        ],
        0.35,
        0.31,
        secondaryColor,
        primaryColor,
        { zBias: 0.04, curvatureX: 0.15 }
      )
    )
  } else if (type === "hoodie") {
    // Volumetric Double-Layered 3D Hood around neck
    const hoodSegs = 16
    for (let i = 0; i < hoodSegs; i++) {
      const a0 = -Math.PI * 0.88 + (i / hoodSegs) * (Math.PI * 1.76)
      const a1 = -Math.PI * 0.88 + ((i + 1) / hoodSegs) * (Math.PI * 1.76)
      const rIn = 0.36
      const rOut = 0.56
      const zOff0 = Math.cos(a0) * 0.28
      const zOff1 = Math.cos(a1) * 0.28
      const yLift0 = -0.56 - (1 - Math.cos(a0)) * 0.18
      const yLift1 = -0.56 - (1 - Math.cos(a1)) * 0.18

      faces.push({
        verts: [
          v3(Math.sin(a0) * rIn, yLift0 + 0.12, zOff0),
          v3(Math.sin(a1) * rIn, yLift1 + 0.12, zOff1),
          v3(Math.sin(a1) * rOut, yLift1 - 0.06, zOff1 - 0.04),
          v3(Math.sin(a0) * rOut, yLift0 - 0.06, zOff0 - 0.04),
        ],
        color: secondaryColor,
        metallic: 0.15,
        shininess: 16,
        twoSided: true,
        smoothSeam: true,
        zBias: 0.05,
      })
    }
    // Braided Drawstrings with Metallic Aglets
    for (const side of [-1, 1]) {
      faces.push(
        ...extrudePolygon3D(
          [
            { x: side * 0.13 - 0.015, y: -0.44 },
            { x: side * 0.13 + 0.015, y: -0.44 },
            { x: side * 0.14 + 0.015, y: 0.02 },
            { x: side * 0.14 - 0.015, y: 0.02 },
          ],
          0.39,
          0.36,
          detailColor || "#f8fafc",
          "#94a3b8",
          { metallic: 0.6, zBias: 0.08 }
        )
      )
    }
    // Sculpted 3D Kangaroo Pocket
    faces.push(
      ...extrudePolygon3D(
        [
          { x: -0.42, y: 0.26 },
          { x: 0.42, y: 0.26 },
          { x: 0.52, y: 0.48 },
          { x: 0.48, y: 0.74 },
          { x: -0.48, y: 0.74 },
          { x: -0.52, y: 0.48 },
        ],
        0.37,
        0.31,
        secondaryColor,
        primaryColor,
        { zBias: 0.05, curvatureX: 0.14 }
      )
    )
  } else {
    // BLAZER 3D: Tailored Notched Lapels + Inner Tie/Collar + Welt Pocket Square
    // Inner tie in V-zone
    faces.push(
      ...extrudePolygon3D(
        [
          { x: -0.045, y: -0.42 },
          { x: 0.045, y: -0.42 },
          { x: 0.065, y: 0.05 },
          { x: 0.0, y: 0.18 },
          { x: -0.065, y: 0.05 },
        ],
        0.35,
        0.32,
        primaryColor,
        secondaryColor,
        { metallic: 0.45, shininess: 38, zBias: 0.04 }
      )
    )

    for (const side of [-1, 1]) {
      faces.push(
        ...extrudePolygon3D(
          [
            { x: side * 0.32, y: -0.64 },
            { x: side * 0.48, y: -0.55 },
            { x: side * 0.36, y: -0.22 },
            { x: side * 0.43, y: -0.17 },
            { x: side * 0.03, y: 0.26 },
            { x: side * 0.01, y: 0.12 },
          ],
          0.38,
          0.32,
          secondaryColor,
          primaryColor,
          { metallic: 0.35, shininess: 32, zBias: 0.06, curvatureX: 0.14 }
        )
      )
    }

    // Silk Pocket Square
    faces.push(
      ...extrudePolygon3D(
        [
          { x: 0.24, y: -0.11 },
          { x: 0.36, y: -0.17 },
          { x: 0.48, y: -0.11 },
          { x: 0.48, y: -0.04 },
          { x: 0.24, y: -0.04 },
        ],
        0.37,
        0.33,
        detailColor || "#f8fafc",
        secondaryColor,
        { metallic: 0.5, zBias: 0.07 }
      )
    )
  }

  return faces
}

function buildWatch3DMesh(type: "smartwatch" | "chronograph", opts: Mesh3DOptions): Face3D[] {
  const faces: Face3D[] = []
  const { primaryColor, secondaryColor, detailColor } = opts
  const nowSec = (opts.timeMs ?? Date.now()) / 1000

  // 1. 3D Continuous Wrist Strap / Bracelet Links wrapping all around the wrist cylinder
  const strapSegs = 20
  const wristRadiusY = 0.86
  const wristRadiusZ = 0.70
  const strapW = type === "smartwatch" ? 0.35 : 0.31
  const spanStart = 0.38
  const spanTotal = Math.PI * 2 - spanStart * 2

  for (let i = 0; i < strapSegs; i++) {
    const a0 = spanStart + (i / strapSegs) * spanTotal
    const a1 = spanStart + ((i + 1) / strapSegs) * spanTotal

    const y0 = Math.sin(a0) * wristRadiusY
    const z0 = Math.cos(a0) * wristRadiusZ - 0.28
    const y1 = Math.sin(a1) * wristRadiusY
    const z1 = Math.cos(a1) * wristRadiusZ - 0.28

    const midA = (a0 + a1) * 0.5
    const isUnderside = Math.abs(midA - Math.PI) < 0.42

    faces.push({
      verts: [
        v3(-strapW, y0, z0),
        v3(strapW, y0, z0),
        v3(strapW, y1, z1),
        v3(-strapW, y1, z1),
      ],
      color: isUnderside && type === "chronograph" ? "#94a3b8" : (i % 2 === 0 ? primaryColor : secondaryColor),
      metallic: type === "chronograph" ? 0.88 : 0.3,
      shininess: type === "chronograph" ? 64 : 24,
      twoSided: true,
      smoothSeam: true,
      cullBehindEllipsoid: { rx: 0.52, ry: 0.68, rz: 0.52, oz: -0.28 },
    })
  }

  // Underside 3D Metallic Clasp / Deployment Buckle (visible when showing inner wrist)
  const buckleZ = -wristRadiusZ - 0.28
  const buckleW = strapW * 1.12
  faces.push(
    ...extrudePolygon3D(
      [
        { x: -buckleW, y: -0.22 },
        { x: buckleW, y: -0.22 },
        { x: buckleW, y: 0.22 },
        { x: -buckleW, y: 0.22 },
      ],
      buckleZ + 0.04,
      buckleZ - 0.06,
      type === "chronograph" ? "#cbd5e1" : secondaryColor,
      "#475569",
      { metallic: 0.92, shininess: 84 }
    )
  )

  const zCaseFront = 0.44
  const zCaseBack = 0.16

  if (type === "smartwatch") {
    const casePts: { x: number; y: number }[] = []
    const bezelPts: { x: number; y: number }[] = []
    const screenPts: { x: number; y: number }[] = []
    const steps = 28
    const rx = 0.53
    const ry = 0.63
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const cos = Math.cos(a)
      const sin = Math.sin(a)
      const sx = Math.sign(cos) * Math.pow(Math.abs(cos), 0.48)
      const sy = Math.sign(sin) * Math.pow(Math.abs(sin), 0.48)
      casePts.push({ x: sx * rx, y: sy * ry })
      bezelPts.push({ x: sx * (rx * 0.91), y: sy * (ry * 0.91) })
      screenPts.push({ x: sx * (rx * 0.84), y: sy * (ry * 0.84) })
    }

    // Outer Titanium Case Body
    faces.push(...extrudeCurvedRing3D(casePts, bezelPts, zCaseFront - 0.02, zCaseBack, secondaryColor, primaryColor, 0.88, 64, 0.05))
    // Raised Chamfered Titanium Lip
    faces.push(...extrudeCurvedRing3D(bezelPts, screenPts, zCaseFront, zCaseFront - 0.03, "#e2e8f0", secondaryColor, 0.94, 78, 0.05))
    // Solid Ceramic Back
    faces.push({
      verts: [...casePts].reverse().map((p) => v3(p.x, p.y, zCaseBack)),
      color: primaryColor,
      metallic: 0.75,
      shininess: 42,
      smoothSeam: true,
    })
    // Deep OLED Sapphire Display
    faces.push({
      verts: screenPts.map((p) => v3(p.x, p.y, zCaseFront - 0.008)),
      color: "#060911",
      metallic: 0.95,
      shininess: 88,
      zBias: 0.02,
      smoothSeam: true,
    })

    // Digital Crown + Crown Guard + Orange Action Button
    faces.push(
      ...extrudePolygon3D(
        [
          { x: rx - 0.01, y: -0.27 },
          { x: rx + 0.11, y: -0.25 },
          { x: rx + 0.11, y: -0.05 },
          { x: rx - 0.01, y: -0.03 },
        ],
        zCaseFront - 0.03,
        zCaseBack + 0.04,
        "#ea580c",
        secondaryColor,
        { metallic: 0.9, shininess: 68 }
      )
    )
  } else {
    // CHRONOGRAPH 3D: Polished Steel/Gold Case + Ceramic Tachymeter Bezel + 3 Guilloche Sub-Dials
    const casePts: { x: number; y: number }[] = []
    const dialPts: { x: number; y: number }[] = []
    const steps = 32
    const rOuter = 0.59
    const rInner = 0.47
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      casePts.push({ x: Math.cos(a) * rOuter, y: Math.sin(a) * rOuter })
      dialPts.push({ x: Math.cos(a) * rInner, y: Math.sin(a) * rInner })
    }

    // Metallic Lugs (Top & Bottom pairs)
    for (const sy of [-1, 1]) {
      for (const sx of [-1, 1]) {
        faces.push(
          ...extrudePolygon3D(
            [
              { x: sx * 0.28, y: sy * 0.48 },
              { x: sx * 0.42, y: sy * 0.48 },
              { x: sx * 0.35, y: sy * 0.72 },
              { x: sx * 0.25, y: sy * 0.72 },
            ],
            zCaseFront - 0.06,
            zCaseBack,
            primaryColor,
            secondaryColor,
            { metallic: 0.92, shininess: 72 }
          )
        )
      }
    }

    faces.push(...extrudeCurvedRing3D(casePts, dialPts, zCaseFront, zCaseBack, primaryColor, secondaryColor, 0.94, 76, 0.04))
    faces.push({
      verts: [...casePts].reverse().map((p) => v3(p.x, p.y, zCaseBack)),
      color: primaryColor,
      metallic: 0.88,
      shininess: 60,
      smoothSeam: true,
    })
    faces.push({
      verts: dialPts.map((p) => v3(p.x, p.y, zCaseFront - 0.008)),
      color: secondaryColor,
      metallic: 0.78,
      shininess: 64,
      zBias: 0.02,
      smoothSeam: true,
    })

    // 3 Chronograph Sub-Dials (Left, Right, Bottom)
    for (const [scx, scy] of [
      [-0.21, 0.0],
      [0.21, 0.0],
      [0.0, 0.21],
    ]) {
      const subPts = Array.from({ length: 14 }, (_, k) => {
        const a = (k / 14) * Math.PI * 2
        return v3(scx + Math.cos(a) * 0.11, scy + Math.sin(a) * 0.11, zCaseFront + 0.005)
      })
      faces.push({
        verts: subPts,
        color: primaryColor,
        opacity: 0.45,
        metallic: 0.85,
        shininess: 60,
        zBias: 0.035,
        smoothSeam: true,
      })
    }

    // Screw-down Crown & Pump Pushers
    for (const [py, h, w] of [
      [-0.25, 0.08, 0.11],
      [0, 0.12, 0.14],
      [0.25, 0.08, 0.11],
    ]) {
      faces.push(
        ...extrudePolygon3D(
          [
            { x: rOuter - 0.02, y: py - h * 0.5 },
            { x: rOuter + w, y: py - h * 0.5 },
            { x: rOuter + w, y: py + h * 0.5 },
            { x: rOuter - 0.02, y: py + h * 0.5 },
          ],
          zCaseFront - 0.04,
          zCaseBack + 0.04,
          detailColor || primaryColor,
          primaryColor,
          { metallic: 0.94, shininess: 76 }
        )
      )
    }
  }

  // Applied Luminous Hour Baton Markers + Live Moving Hands
  const zDial = zCaseFront + 0.014
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2
    const r1 = h % 3 === 0 ? 0.30 : 0.34
    const r2 = 0.41
    const wx = -Math.sin(a) * (h % 3 === 0 ? 0.026 : 0.018)
    const wy = Math.cos(a) * (h % 3 === 0 ? 0.026 : 0.018)
    faces.push({
      verts: [
        v3(Math.cos(a) * r1 - wx, Math.sin(a) * r1 - wy, zDial),
        v3(Math.cos(a) * r2 - wx, Math.sin(a) * r2 - wy, zDial),
        v3(Math.cos(a) * r2 + wx, Math.sin(a) * r2 + wy, zDial),
        v3(Math.cos(a) * r1 + wx, Math.sin(a) * r1 + wy, zDial),
      ],
      color: detailColor || "#f8fafc",
      metallic: 0.9,
      shininess: 72,
      zBias: 0.05,
      smoothSeam: true,
    })
  }

  const dateObj = new Date(opts.timeMs ?? Date.now())
  const secs = dateObj.getSeconds() + dateObj.getMilliseconds() / 1000
  const mins = dateObj.getMinutes() + secs / 60
  const hrs = (dateObj.getHours() % 12) + mins / 60

  const secAngle = (secs / 60) * Math.PI * 2 - Math.PI * 0.5
  const minAngle = (mins / 60) * Math.PI * 2 - Math.PI * 0.5
  const hrAngle = (hrs / 12) * Math.PI * 2 - Math.PI * 0.5

  const addHand = (angle: number, length: number, halfWidth: number, color: string, zOff: number) => {
    const nx = -Math.sin(angle) * halfWidth
    const ny = Math.cos(angle) * halfWidth
    faces.push({
      verts: [
        v3(-Math.cos(angle) * 0.06 - nx, -Math.sin(angle) * 0.06 - ny, zDial + zOff),
        v3(Math.cos(angle) * length - nx * 0.35, Math.sin(angle) * length - ny * 0.35, zDial + zOff),
        v3(Math.cos(angle) * length + nx * 0.35, Math.sin(angle) * length + ny * 0.35, zDial + zOff),
        v3(-Math.cos(angle) * 0.06 + nx, -Math.sin(angle) * 0.06 + ny, zDial + zOff),
      ],
      color,
      metallic: 0.92,
      shininess: 80,
      zBias: 0.07 + zOff,
      smoothSeam: true,
    })
  }

  addHand(hrAngle, 0.24, 0.032, "#ffffff", 0.01)
  addHand(minAngle, 0.35, 0.024, detailColor || "#38bdf8", 0.02)
  addHand(secAngle, 0.38, 0.011, "#f97316", 0.03)

  // Sapphire Crystal Anti-Reflective Glare
  faces.push({
    verts: [
      v3(-0.35, -0.39, zDial + 0.045),
      v3(-0.08, -0.39, zDial + 0.045),
      v3(0.34, 0.37, zDial + 0.045),
      v3(0.08, 0.37, zDial + 0.045),
    ],
    color: "#ffffff",
    opacity: 0.22,
    isGlare: true,
    zBias: 0.09,
    smoothSeam: true,
  })

  return faces
}

export function generateProduct3DMesh(modelType: Model3DType, opts: Mesh3DOptions): Face3D[] {
  switch (modelType) {
    case "wayfarer":
    case "aviator":
    case "round":
      return buildEyewear3DMesh(modelType, opts)
    case "cap":
    case "bucket":
    case "fedora":
      return buildHeadwear3DMesh(modelType, opts)
    case "shirt":
    case "hoodie":
    case "blazer":
      return buildApparel3DMesh(modelType, opts)
    case "smartwatch":
    case "chronograph":
      return buildWatch3DMesh(modelType, opts)
  }
}

// ============================================================================
// PHOTOREALISTIC THREE.JS WEBGL PBR RENDERER WITH SOFTWARE FALLBACK
// ============================================================================

export function render3DMeshOnCanvas(
  ctx: CanvasRenderingContext2D,
  modelType: Model3DType,
  pose: Pose3D,
  opts: Mesh3DOptions & {
    enableHeadOcclusion?: boolean
    drawGizmo?: boolean
    isStandaloneViewer?: boolean
  }
) {
  const cw = ctx.canvas.width || 960
  const ch = ctx.canvas.height || 600

  // Canonical head half-width is 7.6642 cm; derive exact pxPerCm if not explicitly passed
  const basePxPerCm = pose.pxPerCm ?? pose.scale / 7.6642
  const pxPerCmX = pose.pxPerCmX ?? basePxPerCm
  const pxPerCmY = pose.pxPerCmY ?? basePxPerCm

  try {
    renderWebGLModelToCanvas(
      ctx,
      cw,
      ch,
      modelType,
      {
        cx: pose.cx,
        cy: pose.cy,
        pxPerCmX,
        pxPerCmY,
        pxPerCm: basePxPerCm,
        yaw: pose.yaw,
        pitch: pose.pitch,
        roll: pose.roll,
        sizeScale: pose.sizeScale ?? 1.0,
        userScale: 1.0,
        enableOcclusion: opts.enableHeadOcclusion ?? true,
        isStandaloneViewer: opts.isStandaloneViewer ?? false,
        armPoses: pose.armTracking
          ? {
              rightScreenArm: pose.armTracking.rightScreenArm,
              leftScreenArm: pose.armTracking.leftScreenArm,
            }
          : undefined,
      },
      {
        primaryColor: opts.primaryColor,
        secondaryColor: opts.secondaryColor,
        detailColor: opts.detailColor,
        variantName: opts.variantName,
        wireframe: opts.wireframe,
        timeMs: opts.timeMs,
      }
    )
    if (opts.drawGizmo) {
      draw3DGizmo(ctx, pose.yaw, pose.pitch, pose.roll, cw - 54, 92, 26)
    }
    return
  } catch (err) {
    // Fallback to software PBR painter if WebGL context is unavailable
    console.warn("WebGL fallback to software PBR:", err)
  }

  const faces = generateProduct3DMesh(modelType, opts)
  const focalLength = 560

  interface ProjectedFace {
    pts2d: { x: number; y: number }[]
    fillStyle: string
    strokeStyle?: string
    strokeWidth?: number
    sortZ: number
    isShadow?: boolean
  }

  const projected: ProjectedFace[] = []

  for (const face of faces) {
    const rotated = face.verts.map((v) => rotateVec3(v, pose.pitch, pose.yaw, pose.roll))

    const n = rotated.length
    let cx = 0
    let cy = 0
    let cz = 0
    for (let i = 0; i < n; i++) {
      cx += rotated[i].x
      cy += rotated[i].y
      cz += rotated[i].z
    }
    cx /= n
    cy /= n
    cz /= n

    if (opts.enableHeadOcclusion && face.cullBehindEllipsoid) {
      const ell = face.cullBehindEllipsoid
      const ox = ell.ox ?? 0
      const oy = ell.oy ?? 0
      const oz = ell.oz ?? 0
      const dx = (cx - ox) / ell.rx
      const dy = (cy - oy) / ell.ry
      if (cz < oz && dx * dx + dy * dy < 0.94) {
        continue
      }
    }

    const e1 = sub3(rotated[1], rotated[0])
    const e2 = sub3(rotated[2], rotated[0])
    let normal = norm3(cross3(e1, e2))

    if (normal.z < 0) {
      if (face.twoSided) {
        normal = { x: -normal.x, y: -normal.y, z: -normal.z }
      } else if (normal.z < -0.18) {
        continue
      }
    }

    const pts2d = rotated.map((rv) => {
      const persp = focalLength / Math.max(140, focalLength - rv.z * pose.scale * 0.82)
      return {
        x: pose.cx + rv.x * pose.scale * persp,
        y: pose.cy + rv.y * pose.scale * persp,
      }
    })

    const fillStyle = face.isGlare
      ? `rgba(255,255,255,${(face.opacity ?? 0.25).toFixed(2)})`
      : face.isShadow
        ? `rgba(9,13,22,${(face.opacity ?? 0.25).toFixed(2)})`
        : shadeColorPBR(
            face.color,
            normal,
            face.metallic ?? 0.35,
            face.shininess ?? 32,
            face.opacity ?? 1
          )

    const strokeStyle = opts.wireframe
      ? "rgba(56, 189, 248, 0.78)"
      : face.strokeColor
        ? face.strokeColor
        : face.smoothSeam && (face.opacity ?? 1) >= 0.95
          ? fillStyle
          : undefined

    const strokeWidth = opts.wireframe ? 1.0 : face.strokeWidth ?? (strokeStyle ? 0.65 : 0)

    projected.push({
      pts2d,
      fillStyle,
      strokeStyle,
      strokeWidth,
      sortZ: cz + (face.zBias ?? 0),
      isShadow: face.isShadow,
    })
  }

  projected.sort((a, b) => a.sortZ - b.sortZ)

  ctx.save()
  ctx.shadowColor = "rgba(9, 13, 22, 0.24)"
  ctx.shadowBlur = Math.max(10, pose.scale * 0.14)
  ctx.shadowOffsetY = Math.max(4, pose.scale * 0.05)

  for (let i = 0; i < projected.length; i++) {
    const pf = projected[i]
    if (i === 4) {
      ctx.shadowColor = "transparent"
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
    }

    ctx.beginPath()
    ctx.moveTo(pf.pts2d[0].x, pf.pts2d[0].y)
    for (let k = 1; k < pf.pts2d.length; k++) {
      ctx.lineTo(pf.pts2d[k].x, pf.pts2d[k].y)
    }
    ctx.closePath()
    ctx.fillStyle = pf.fillStyle
    ctx.fill()

    if (pf.strokeStyle && pf.strokeWidth) {
      ctx.strokeStyle = pf.strokeStyle
      ctx.lineWidth = pf.strokeWidth
      ctx.lineJoin = "round"
      ctx.stroke()
    }
  }
  ctx.restore()

  if (opts.drawGizmo) {
    draw3DGizmo(ctx, pose.yaw, pose.pitch, pose.roll, ctx.canvas.width - 54, 92, 26)
  }
}

export function draw3DGizmo(
  ctx: CanvasRenderingContext2D,
  yaw: number,
  pitch: number,
  roll: number,
  gx: number,
  gy: number,
  radius: number
) {
  ctx.save()
  ctx.fillStyle = "rgba(15, 23, 42, 0.76)"
  ctx.strokeStyle = "rgba(255, 255, 255, 0.2)"
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(gx, gy, radius + 8, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()

  const axes: { v: Vec3; color: string; label: string }[] = [
    { v: v3(1, 0, 0), color: "#ef4444", label: "X" },
    { v: v3(0, -1, 0), color: "#22c55e", label: "Y" },
    { v: v3(0, 0, 1), color: "#38bdf8", label: "Z" },
  ]

  for (const ax of axes) {
    const r = rotateVec3(ax.v, pitch, yaw, roll)
    const ex = gx + r.x * radius
    const ey = gy + r.y * radius
    ctx.strokeStyle = ax.color
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(gx, gy)
    ctx.lineTo(ex, ey)
    ctx.stroke()

    ctx.fillStyle = ax.color
    ctx.font = "700 9px 'DM Sans', sans-serif"
    ctx.fillText(ax.label, ex + (r.x >= 0 ? 3 : -9), ey + (r.y >= 0 ? 8 : -3))
  }
  ctx.restore()
}

// ============================================================================
// CANONICAL 468-VERTEX SYNTHESIZER FOR 3D SIMULATION MANNEQUIN MODE
// ============================================================================

export function synthesizeCanonicalLandmarks3D(
  W: number,
  H: number,
  headCx: number,
  headCy: number,
  pxPerCm: number,
  yaw: number,
  pitch: number,
  roll: number
): { x: number; y: number; z: number }[] {
  const count = CANONICAL_FACE_POSITIONS.length / 3
  const cosY = Math.cos(yaw)
  const sinY = Math.sin(yaw)
  const cosP = Math.cos(pitch)
  const sinP = Math.sin(pitch)
  const cosR = Math.cos(roll)
  const sinR = Math.sin(roll)

  const out: { x: number; y: number; z: number }[] = new Array(Math.max(478, count))
  for (let i = 0; i < count; i++) {
    // Mirrored canonical coordinates (+X right on screen, +Y up, +Z toward camera)
    const cx = -CANONICAL_FACE_POSITIONS[i * 3]
    const cy = CANONICAL_FACE_POSITIONS[i * 3 + 1]
    const cz = CANONICAL_FACE_POSITIONS[i * 3 + 2]

    // 1. Yaw around Y
    const x1 = cx * cosY + cz * sinY
    const y1 = cy
    const z1 = -cx * sinY + cz * cosY

    // 2. Pitch around X (+pitch nods down, so +Y moves toward -Y and +Z moves toward -Y)
    const x2 = x1
    const y2 = y1 * cosP - z1 * sinP
    const z2 = y1 * sinP + z1 * cosP

    // 3. Roll in screen plane (+roll tilts clockwise on screen)
    const x3 = x2 * cosR + y2 * sinR
    const y3 = -x2 * sinR + y2 * cosR
    const z3 = z2

    const screenX = headCx + x3 * pxPerCm
    const screenY = headCy - y3 * pxPerCm
    // MediaPipe normalized coordinates (before horizontal mirroring: x = 1 - screenX / W)
    out[i] = {
      x: 1 - screenX / W,
      y: screenY / H,
      // MediaPipe z is negative toward camera, scaled roughly by W
      z: -(z3 * pxPerCm) / W,
    }
  }
  for (let i = count; i < 478; i++) {
    out[i] = out[168] || { x: 0.5, y: 0.5, z: 0 }
  }
  return out
}

// ============================================================================
// HIGH-PRECISION CANONICAL METRIC 3D POSE & SCALE SOLVER (MEDIAPIPE 478)
// ============================================================================

export function estimate3DPoseFromLandmarks(
  pts: { x: number; y: number; z: number }[],
  W: number,
  H: number,
  anchor: ARAnchorType,
  sizeScaleFactor: number = 1.0,
  userXOffset: number = 0,
  userYOffset: number = 0,
  wristTargetNormalized?: { x: number; y: number },
  trackingContext?: {
    videoElement?: HTMLVideoElement | null
    isSimulating?: boolean
    timeSec?: number
    pointerActive?: boolean
    modelType?: Model3DType
  }
): Pose3D {
  // Anatomical 3D landmarks on MediaPipe's 478-point canonical face mesh
  // Remember: On mirrored canvas (u = (1 - pt.x) * W):
  //  - #263 (outer eye), #362 (inner eye), #356 (upper temple), #454 (zygoma), #301 (brow), #389 (hairline), #397 (jaw) are on SCREEN-LEFT (-X)
  //  - #33 (outer eye), #133 (inner eye), #127 (upper temple), #234 (zygoma), #71 (brow), #162 (hairline), #172 (jaw) are on SCREEN-RIGHT (+X)
  const ptScreenLeftEyeOuter = pts[263] || pts[362]
  const ptScreenRightEyeOuter = pts[33]
  const ptScreenLeftEyeInner = pts[362] || pts[263]
  const ptScreenRightEyeInner = pts[133] || pts[33]

  const ptSellion = pts[168]               // Sellion: (0, 3.271, 5.236) cm
  const ptNasion = pts[6] || pts[168]      // Nasion / bridge center: (0, 2.473, 5.789) cm
  const ptGlabella = pts[9] || pts[168]    // Glabella / brow center: (0, 4.886, 5.385) cm
  const ptMidForehead = pts[151] || pts[10]// Mid-forehead: (0, 6.545, 5.027) cm
  const ptForehead = pts[10]               // Upper forehead: (0, 8.262, 4.482) cm
  const ptNoseTip = pts[1]                 // Nose tip: (0, -1.127, 7.476) cm
  const ptChin = pts[152]                  // Chin menton: (0, -9.403, 4.265) cm

  const ptScreenLeftTemple = pts[454]      // Zygomatic temple (-7.664, 0.673, -2.436) cm
  const ptScreenRightTemple = pts[234]     // Zygomatic temple (+7.664, 0.673, -2.436) cm
  const ptScreenLeftEarTemple = pts[356] || pts[454] // Upper ear temple (-7.743, 2.365, -2.005) cm
  const ptScreenRightEarTemple = pts[127] || pts[234]// Upper ear temple (+7.743, 2.365, -2.005) cm
  const ptScreenLeftBrowTemple = pts[301] || pts[263]// Front brow temple (-6.374, 4.786, 1.592) cm
  const ptScreenRightBrowTemple = pts[71] || pts[33] // Front brow temple (+6.374, 4.786, 1.592) cm
  const ptScreenLeftHairTemple = pts[389] || pts[356]// Upper hairline temple (-7.556, 4.107, -0.992) cm
  const ptScreenRightHairTemple = pts[162] || pts[127]
  const ptScreenLeftJaw = pts[397] || pts[454]
  const ptScreenRightJaw = pts[172] || pts[234]

  const toScreen = (p: { x: number; y: number }): Point2D => ({
    x: (1 - p.x) * W,
    y: p.y * H,
  })

  const sLeftEye = toScreen(ptScreenLeftEyeOuter)
  const sRightEye = toScreen(ptScreenRightEyeOuter)
  const sLeftEyeIn = toScreen(ptScreenLeftEyeInner)
  const sRightEyeIn = toScreen(ptScreenRightEyeInner)
  const sSellion = toScreen(ptSellion)
  const sNasion = toScreen(ptNasion)
  const sGlabella = toScreen(ptGlabella)
  const sMidForehead = toScreen(ptMidForehead)
  const sForehead = toScreen(ptForehead)
  const sNoseTip = toScreen(ptNoseTip)
  const sChin = toScreen(ptChin)
  const sLeftTemple = toScreen(ptScreenLeftTemple)
  const sRightTemple = toScreen(ptScreenRightTemple)
  const sLeftEarTemple = toScreen(ptScreenLeftEarTemple)
  const sRightEarTemple = toScreen(ptScreenRightEarTemple)
  const sLeftBrowTemple = toScreen(ptScreenLeftBrowTemple)
  const sRightBrowTemple = toScreen(ptScreenRightBrowTemple)
  const sLeftHairTemple = toScreen(ptScreenLeftHairTemple)
  const sRightHairTemple = toScreen(ptScreenRightHairTemple)
  const sLeftJaw = toScreen(ptScreenLeftJaw)
  const sRightJaw = toScreen(ptScreenRightJaw)

  // 1. Exact Roll (in-plane tilt angle in radians) fused across eyes, brow, and temples
  const eyeRoll = Math.atan2(sRightEye.y - sLeftEye.y, sRightEye.x - sLeftEye.x)
  const browRoll = Math.atan2(
    sRightBrowTemple.y - sLeftBrowTemple.y,
    sRightBrowTemple.x - sLeftBrowTemple.x
  )
  const templeRoll = Math.atan2(
    sRightEarTemple.y - sLeftEarTemple.y,
    sRightEarTemple.x - sLeftEarTemple.x
  )
  const roll = eyeRoll * 0.55 + browRoll * 0.25 + templeRoll * 0.2

  const cosR = Math.cos(-roll)
  const sinR = Math.sin(-roll)

  // 2. Exact Yaw (turning head left/right: +yaw = turning toward right of mirrored canvas)
  // Using exact canonical geometry from CANONICAL_FACE_POSITIONS:
  //  - Temple midpoint (#454 & #234) is at Z = -2.436 cm, half-width = 7.664 cm
  //  - Nasion (#6) is at Z = +5.789 cm (deltaZ = 8.225 cm in front of temple midpoint -> ratio = 8.225 / 7.664 = 1.073)
  //  - Nose tip (#1) is at Z = +7.476 cm (deltaZ = 9.912 cm in front of temple midpoint -> ratio = 9.912 / 7.664 = 1.293)
  const templeMidX = (sLeftTemple.x + sRightTemple.x) * 0.5
  const templeMidY = (sLeftTemple.y + sRightTemple.y) * 0.5
  const templeSpanPx = Math.max(
    36,
    Math.hypot(sRightTemple.x - sLeftTemple.x, sRightTemple.y - sLeftTemple.y)
  )
  const templeHalfSpanPx = templeSpanPx * 0.5

  const nasionDx = (sNasion.x - templeMidX) * cosR - (sNasion.y - templeMidY) * sinR
  const noseDx = (sNoseTip.x - templeMidX) * cosR - (sNoseTip.y - templeMidY) * sinR

  const yawFromNasion = Math.atan2(nasionDx / templeHalfSpanPx, 1.073)
  const yawFromNose = Math.atan2(noseDx / templeHalfSpanPx, 1.293)

  // 3D Z-depth difference between left and right temples & outer eyes
  const templeDepthDiff = (ptScreenRightTemple.z - ptScreenLeftTemple.z) * W
  const yawFromDepth = Math.asin(
    Math.max(-0.92, Math.min(0.92, templeDepthDiff / Math.max(36, templeSpanPx * 0.98)))
  )

  const rawYaw = Math.max(
    -0.98,
    Math.min(0.98, yawFromNasion * 0.38 + yawFromNose * 0.34 + yawFromDepth * 0.28)
  )

  // 3. Exact Pitch (nodding down/up: +pitch = nodding down, -pitch = looking up)
  // In CANONICAL_FACE_POSITIONS:
  //  - Forehead (#10) is at Y = +8.262 cm, Z = +4.482 cm
  //  - Chin (#152) is at Y = -9.403 cm, Z = +4.265 cm (total height = 17.665 cm)
  //  - Nose tip (#1) is at Y = -1.127 cm, Z = +7.476 cm (neutral fraction from forehead = 9.389 / 17.665 = 0.5315)
  const faceHeightPx = Math.max(
    40,
    Math.hypot(sChin.x - sForehead.x, sChin.y - sForehead.y)
  )
  const noseFromForeheadY =
    (sNoseTip.x - sForehead.x) * sinR + (sNoseTip.y - sForehead.y) * cosR
  const noseFrac = noseFromForeheadY / faceHeightPx
  const pitchFromNoseRatio = Math.atan2(noseFrac - 0.5315, 0.21)

  const vertDepthDiff = (ptChin.z - ptForehead.z) * W
  const pitchFromDepth = Math.asin(
    Math.max(-0.78, Math.min(0.78, vertDepthDiff / Math.max(40, faceHeightPx * 0.95)))
  )

  const rawPitch = Math.max(
    -0.78,
    Math.min(0.78, pitchFromNoseRatio * 0.58 + pitchFromDepth * 0.42)
  )

  // 4. Exact 1:1 Centimetre-to-Pixel Scale Calibration from Canonical Landmarks
  // De-foreshorten horizontal spans by cos(yaw) and vertical spans by cos(pitch)
  const cosYawEff = Math.max(0.52, Math.sqrt(Math.cos(rawYaw) ** 2 + (Math.sin(rawYaw) * 0.38) ** 2))
  const cosPitchEff = Math.max(0.62, Math.cos(rawPitch * 0.85))

  const outerEyeSpanPx = Math.hypot(sRightEye.x - sLeftEye.x, sRightEye.y - sLeftEye.y)
  const browTempleSpanPx = Math.hypot(
    sRightBrowTemple.x - sLeftBrowTemple.x,
    sRightBrowTemple.y - sLeftBrowTemple.y
  )
  const earTempleSpanPx = Math.hypot(
    sRightEarTemple.x - sLeftEarTemple.x,
    sRightEarTemple.y - sLeftEarTemple.y
  )
  const hairTempleSpanPx = Math.hypot(
    sRightHairTemple.x - sLeftHairTemple.x,
    sRightHairTemple.y - sLeftHairTemple.y
  )
  const jawWidthPx = Math.hypot(sRightJaw.x - sLeftJaw.x, sRightJaw.y - sLeftJaw.y)

  // Exact canonical spans in centimetres from CANONICAL_FACE_POSITIONS:
  //  - Outer eye corners (#263 to #33): 8.8918 cm
  //  - Front brow temples (#301 to #71): 12.7488 cm
  //  - Upper hairline temples (#389 to #162): 15.1116 cm
  //  - Upper ear temples (#356 to #127): 15.4862 cm
  //  - Zygomatic temples (#454 to #234): 15.3284 cm
  //  - Forehead (#10) to Chin (#152): 17.6652 cm
  const pxPerCmEye = outerEyeSpanPx / (8.8918 * cosYawEff)
  const pxPerCmBrow = browTempleSpanPx / (12.7488 * cosYawEff)
  const pxPerCmHair = hairTempleSpanPx / (15.1116 * cosYawEff)
  const pxPerCmEar = earTempleSpanPx / (15.4862 * cosYawEff)
  const pxPerCmZygoma = templeSpanPx / (15.3284 * cosYawEff)
  const pxPerCmVert = faceHeightPx / (17.6652 * cosPitchEff)

  // Pupil midpoint distance in pixels
  const leftPupilX = (sLeftEye.x + sLeftEyeIn.x) * 0.5
  const leftPupilY = (sLeftEye.y + sLeftEyeIn.y) * 0.5
  const rightPupilX = (sRightEye.x + sRightEyeIn.x) * 0.5
  const rightPupilY = (sRightEye.y + sRightEyeIn.y) * 0.5
  const interPupilPx = Math.hypot(rightPupilX - leftPupilX, rightPupilY - leftPupilY)

  const correctedFaceWidth = earTempleSpanPx / cosYawEff
  const aspect = (faceHeightPx / cosPitchEff) / Math.max(1, correctedFaceWidth)
  const jawRatio = (jawWidthPx / cosYawEff) / Math.max(1, correctedFaceWidth)
  const faceShape: AnatomicalAnchors["faceShape"] =
    aspect > 1.26 ? "Oval" : jawRatio > 0.85 ? "Persegi" : jawRatio < 0.73 ? "Hati" : "Bulat"

  const ratioToCanvas = correctedFaceWidth / Math.max(320, W)
  const recommendedSize: AnatomicalAnchors["recommendedSize"] =
    ratioToCanvas < 0.21 ? "S" : ratioToCanvas < 0.28 ? "M" : ratioToCanvas < 0.34 ? "L" : "XL"

  const anchors: AnatomicalAnchors = {
    leftEye: sLeftEye,
    rightEye: sRightEye,
    sellion: sSellion,
    noseTip: sNoseTip,
    forehead: sForehead,
    chin: sChin,
    leftTemple: sLeftEarTemple,
    rightTemple: sRightEarTemple,
    leftJaw: sLeftJaw,
    rightJaw: sRightJaw,
    faceWidthPx: Math.round(correctedFaceWidth),
    faceHeightPx: Math.round(faceHeightPx / cosPitchEff),
    interPupilPx: Math.round(interPupilPx),
    faceShape,
    recommendedSize,
  }

  // Up unit vector in 2D canvas space (pointing from chin toward forehead)
  const upVecX = Math.sin(roll)
  const upVecY = -Math.cos(roll)

  // Compute collar & real-time hand/arm tracking for torso and watch categories
  const torsoPxPerCmX = (pxPerCmZygoma * 0.55 + pxPerCmEar * 0.45) * 1.04
  const torsoPxPerCmY = pxPerCmVert * 0.5 + torsoPxPerCmX * 0.5
  const torsoPxPerCm = (torsoPxPerCmX + torsoPxPerCmY) * 0.5
  const neckDropPx = 3.8 * torsoPxPerCmY
  const collarBaseX = sChin.x - upVecX * neckDropPx + userXOffset
  const collarBaseY = sChin.y - upVecY * neckDropPx + userYOffset

  const mKind = trackingContext?.modelType ? kindOfModel(trackingContext.modelType) : "apparel"
  const realRatio = realSizeRatio(mKind, sizeScaleFactor)

  const armTracking =
    anchor === "body-torso" || anchor === "wrist-hand"
      ? handArmTracker.update(
          trackingContext?.videoElement ?? null,
          W,
          H,
          {
            collarX: collarBaseX,
            collarY: collarBaseY,
            faceCenterX: (sForehead.x + sChin.x) * 0.5,
            faceCenterY: (sForehead.y + sChin.y) * 0.5,
            faceRadiusX: Math.max(36, earTempleSpanPx * 0.62),
            faceRadiusY: Math.max(44, faceHeightPx * 0.62),
            pxPerCmX: torsoPxPerCmX,
            pxPerCmY: torsoPxPerCmY,
            pxPerCm: torsoPxPerCm,
            yaw: rawYaw * 0.55,
            pitch: rawPitch * 0.35,
            roll: roll * 0.45,
            sizeRatio: realRatio,
            rawLandmarks: pts,
          },
          {
            isSimulating: !!trackingContext?.isSimulating,
            timeSec: trackingContext?.timeSec ?? Date.now() * 0.001,
            pointerNormX: wristTargetNormalized?.x,
            pointerNormY: wristTargetNormalized?.y,
            pointerActive: !!trackingContext?.pointerActive,
            category: anchor === "wrist-hand" ? "jam" : "baju",
          }
        )
      : undefined

  if (anchor === "face-eyes") {
    // Fuse front-orbital scale (eyes + brow ridge) with temple width so the glasses
    // frame spans the exact eye-to-temple width at the lens plane!
    const pxPerCmX =
      (pxPerCmEye * 0.34 + pxPerCmBrow * 0.34 + pxPerCmEar * 0.32) * 1.03
    const pxPerCmY = pxPerCmX * 0.72 + pxPerCmVert * 0.28
    const pxPerCm = (pxPerCmX + pxPerCmY) * 0.5

    // Exact canonical bridge point: 0.60 * nasion(#6) + 0.40 * sellion(#168)
    // This point sits at canonical (0, 2.58, 5.62) cm — right at the bridge of the glasses!
    const bridgeX = sNasion.x * 0.6 + sSellion.x * 0.4 + userXOffset
    const bridgeY = sNasion.y * 0.6 + sSellion.y * 0.4 + userYOffset

    return {
      cx: bridgeX,
      cy: bridgeY,
      scale: pxPerCm * 7.6642 * sizeScaleFactor,
      pxPerCmX,
      pxPerCmY,
      pxPerCm,
      sizeScale: sizeScaleFactor,
      userScale: 1.0,
      yaw: rawYaw,
      pitch: rawPitch,
      roll,
      depthZ: ptNasion.z,
      anchors,
    }
  }

  if (anchor === "face-head") {
    // Fuse forehead-temple (#301-#71), hairline-temple (#389-#162), and ear-temple (#356-#127)
    const pxPerCmX =
      (pxPerCmHair * 0.42 + pxPerCmEar * 0.36 + pxPerCmBrow * 0.22) * 1.01
    const pxPerCmY = pxPerCmVert * 0.55 + pxPerCmX * 0.45
    const pxPerCm = (pxPerCmX + pxPerCmY) * 0.5

    // Canonical hat front band lock: 0.55 * mid-forehead(#151) + 0.45 * glabella(#9)
    // Sits at canonical (0, 5.80, 5.19) cm — directly on the lower forehead!
    const foreheadLockX = sMidForehead.x * 0.55 + sGlabella.x * 0.45 + userXOffset
    const foreheadLockY = sMidForehead.y * 0.55 + sGlabella.y * 0.45 + userYOffset

    return {
      cx: foreheadLockX,
      cy: foreheadLockY,
      scale: pxPerCm * 7.6642 * sizeScaleFactor,
      pxPerCmX,
      pxPerCmY,
      pxPerCm,
      sizeScale: sizeScaleFactor,
      userScale: 1.0,
      yaw: rawYaw,
      pitch: rawPitch,
      roll,
      depthZ: ptMidForehead.z,
      anchors,
    }
  }

  if (anchor === "body-torso") {
    const torsoTrack = armTracking?.torsoTracking
    if (torsoTrack && torsoTrack.detected) {
      // Anchored directly to detected shoulderCenter (midpoint of left & right shoulders)
      const shX = Number.isFinite(torsoTrack.shoulderCenter.x) ? torsoTrack.shoulderCenter.x : torsoTrack.torsoCenter.x
      const shY = Number.isFinite(torsoTrack.shoulderCenter.y) ? torsoTrack.shoulderCenter.y : torsoTrack.torsoCenter.y
      const cx = shX + userXOffset
      const cy = shY + userYOffset

      // Independent width & height scale factors
      const pxPerCmX = (Number.isFinite(torsoTrack.pxPerCmX) ? torsoTrack.pxPerCmX : torsoPxPerCmX) * sizeScaleFactor
      const pxPerCmY = (Number.isFinite(torsoTrack.pxPerCmY) ? torsoTrack.pxPerCmY : torsoPxPerCmY) * sizeScaleFactor
      const pxPerCm = (pxPerCmX + pxPerCmY) * 0.5

      return {
        cx,
        cy,
        scale: pxPerCmX * 7.6642,
        pxPerCmX,
        pxPerCmY,
        pxPerCm,
        sizeScale: sizeScaleFactor,
        userScale: 1.0,
        yaw: Number.isFinite(torsoTrack.yaw) ? torsoTrack.yaw : rawYaw * 0.7,
        pitch: Number.isFinite(torsoTrack.pitch) ? torsoTrack.pitch : rawPitch * 0.5,
        roll: Number.isFinite(torsoTrack.roll) ? torsoTrack.roll : roll,
        depthZ: Number.isFinite(torsoTrack.depthZ) ? torsoTrack.depthZ : ptChin.z,
        anchors,
        armTracking,
        torsoDetected: true,
      }
    }

    // Graceful fallback when body detection is pending or temporarily lost:
    // Anchored to shoulder center synthesized 8.0 cm below chin
    const pxPerCmX = torsoPxPerCmX * sizeScaleFactor
    const pxPerCmY = torsoPxPerCmY * sizeScaleFactor
    const pxPerCm = (pxPerCmX + pxPerCmY) * 0.5
    const shDrop = 8.0 * pxPerCmY
    const cx = sChin.x - upVecX * shDrop + userXOffset
    const cy = sChin.y - upVecY * shDrop + userYOffset

    return {
      cx,
      cy,
      scale: pxPerCmX * 7.6642,
      pxPerCmX,
      pxPerCmY,
      pxPerCm,
      sizeScale: sizeScaleFactor,
      userScale: 1.0,
      yaw: rawYaw * 0.7,
      pitch: rawPitch * 0.5,
      roll,
      depthZ: ptChin.z,
      anchors,
      armTracking,
      torsoDetected: true,
    }
  }

  // wrist-hand (Watch 3D): lock onto tracked wrist from handArmTracker or pointer
  const watchWrist = armTracking?.activeWatchWrist
  const pxPerCm = watchWrist?.pxPerCm ?? (pxPerCmZygoma * 0.5 + pxPerCmEye * 0.5) * 1.15
  const useTrackedWrist = watchWrist && (watchWrist.detected || !trackingContext?.pointerActive)
  const wx =
    (useTrackedWrist ? watchWrist.cx : (wristTargetNormalized?.x ?? 0.72) * W) + userXOffset
  const wy =
    (useTrackedWrist ? watchWrist.cy : (wristTargetNormalized?.y ?? 0.66) * H) + userYOffset

  return {
    cx: wx,
    cy: wy,
    scale: pxPerCm * 7.6642 * sizeScaleFactor,
    pxPerCmX: pxPerCm,
    pxPerCmY: pxPerCm,
    pxPerCm,
    sizeScale: sizeScaleFactor,
    userScale: 1.0,
    yaw: watchWrist ? watchWrist.yaw : rawYaw * 0.8 - 0.12,
    pitch: watchWrist ? watchWrist.pitch : rawPitch * 0.7 + 0.16,
    roll: watchWrist ? watchWrist.roll : roll * 0.6 - 0.1,
    depthZ: ptNoseTip.z,
    anchors,
    armTracking,
  }
}

// ============================================================================
// INTERACTIVE 3D PRODUCT VIEWER COMPONENT (CATALOG, DETAIL 360°, MINI-PREVIEW)
// ============================================================================

export function Product3DPreview({
  modelType,
  primaryColor,
  secondaryColor = "#334155",
  detailColor = "#38bdf8",
  variantName,
  interactive = false,
  autoRotate = true,
  scaleMultiplier = 1,
  wireframe = false,
  className = "",
  height = 220,
}: {
  modelType: Model3DType
  primaryColor: string
  secondaryColor?: string
  detailColor?: string
  variantName?: string
  interactive?: boolean
  autoRotate?: boolean
  scaleMultiplier?: number
  wireframe?: boolean
  className?: string
  height?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [rotation, setRotation] = useState({ yaw: -0.34, pitch: 0.16, roll: 0 })
  const isDragging = useRef(false)
  const lastPos = useRef({ x: 0, y: 0 })
  const rotRef = useRef(rotation)
  rotRef.current = rotation

  useEffect(() => {
    let raf = 0
    let start = performance.now()

    const tick = (now: number) => {
      const dt = (now - start) / 1000
      start = now

      if (autoRotate && !isDragging.current) {
        rotRef.current = {
          ...rotRef.current,
          yaw: rotRef.current.yaw + dt * 0.52,
        }
      }

      const canvas = canvasRef.current
      if (canvas) {
        const ctx = canvas.getContext("2d")
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2)
          const cw = (canvas.clientWidth || 300) * dpr
          const ch = (canvas.clientHeight || height) * dpr
          if (canvas.width !== Math.round(cw) || canvas.height !== Math.round(ch)) {
            canvas.width = Math.round(cw)
            canvas.height = Math.round(ch)
          }

          ctx.clearRect(0, 0, canvas.width, canvas.height)

          const isApparel = modelType === "shirt" || modelType === "hoodie" || modelType === "blazer"
          const isWatch = modelType === "smartwatch" || modelType === "chronograph"
          const isHat = modelType === "cap" || modelType === "bucket" || modelType === "fedora"

          const minDim = Math.min(canvas.width, canvas.height)
          const pxPerCm = isApparel
            ? minDim * 0.0112
            : isWatch
              ? minDim * 0.115
              : isHat
                ? minDim * 0.032
                : minDim * 0.052

          render3DMeshOnCanvas(
            ctx,
            modelType,
            {
              cx: canvas.width * 0.5,
              cy: canvas.height * (isHat ? 0.54 : isApparel ? 0.52 : 0.5),
              scale: pxPerCm * 7.6642,
              pxPerCmX: pxPerCm,
              pxPerCmY: pxPerCm,
              pxPerCm,
              sizeScale: scaleMultiplier,
              userScale: 1.0,
              yaw: rotRef.current.yaw,
              pitch: rotRef.current.pitch,
              roll: rotRef.current.roll,
              depthZ: 0,
            },
            {
              primaryColor,
              secondaryColor,
              detailColor,
              variantName,
              timeMs: Date.now(),
              wireframe,
              enableHeadOcclusion: false,
              isStandaloneViewer: true,
              drawGizmo: interactive,
            }
          )
        }
      }

      if (autoRotate || interactive || modelType === "smartwatch" || modelType === "chronograph") {
        raf = requestAnimationFrame(tick)
      }
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [
    modelType,
    primaryColor,
    secondaryColor,
    detailColor,
    variantName,
    autoRotate,
    interactive,
    scaleMultiplier,
    wireframe,
    height,
  ])

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return
    isDragging.current = true
    lastPos.current = { x: e.clientX, y: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !isDragging.current) return
    const dx = e.clientX - lastPos.current.x
    const dy = e.clientY - lastPos.current.y
    lastPos.current = { x: e.clientX, y: e.clientY }
    const next = {
      yaw: rotRef.current.yaw + dx * 0.012,
      pitch: Math.max(-0.85, Math.min(0.85, rotRef.current.pitch + dy * 0.012)),
      roll: 0,
    }
    rotRef.current = next
    setRotation(next)
  }

  const handlePointerUp = () => {
    isDragging.current = false
  }

  return React.createElement(
    "div",
    {
      className: `relative w-full h-full flex items-center justify-center select-none ${className}`,
      style: { minHeight: height },
    },
    React.createElement("canvas", {
      ref: canvasRef,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerUp,
      style: {
        width: "100%",
        height: "100%",
        display: "block",
        cursor: interactive ? "grab" : "pointer",
        touchAction: interactive ? "none" : "auto",
      },
    }),
    interactive
      ? React.createElement(
          "div",
          {
            style: {
              position: "absolute",
              bottom: 14,
              left: "50%",
              transform: "translateX(-50%)",
              background: "rgba(15, 23, 42, 0.78)",
              color: "white",
              padding: "5px 12px",
              borderRadius: 20,
              fontSize: 11,
              fontWeight: 600,
              pointerEvents: "none",
              backdropFilter: "blur(6px)",
              display: "flex",
              alignItems: "center",
              gap: 6,
              whiteSpace: "nowrap",
            },
          },
          React.createElement("span", null, "⟳ Geser 360° untuk memutar model 3D")
        )
      : null
  )
}
