import * as THREE from "three"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import type { Model3DType } from "../data/products"
import { CANONICAL_FACE_INDICES, CANONICAL_FACE_POSITIONS } from "./canonicalFace"
import type { ArmIKPose } from "./handArmTracker"
import {
  buildProductModel,
  kindOfModel,
  realSizeRatio,
  WRIST_A,
  WRIST_B,
  type BuiltModel,
  type ModelColors,
} from "./models"

// ============================================================================
// SINGLETON WEBGL PBR STUDIO & AR COMPOSITOR ENGINE
// ----------------------------------------------------------------------------
// Renders centimetre-accurate Three.js PBR models with studio IBL environment
// reflections, anatomical 3D head/cranium/neck/wrist depth occlusion, and
// contact shadows onto any target 2D canvas without exceeding WebGL context
// limits.
// ============================================================================

export interface WebGLRenderPose {
  /** Anchor pixel position on the target canvas (0..W, 0..H) */
  cx: number
  cy: number
  /** Pixels per canonical centimetre (horizontal, vertical, average) */
  pxPerCmX: number
  pxPerCmY: number
  pxPerCm: number
  /** Head/object 3D Euler angles in radians: yaw (+right), pitch (+down), roll (+tilt right) */
  yaw: number
  pitch: number
  roll: number
  /** Size multiplier from selected S/M/L/XL */
  sizeScale: number
  /** Optional user fine-tune scale multiplier (default 1.0) */
  userScale: number
  /** Whether to enable 3D head/neck/wrist depth occlusion */
  enableOcclusion?: boolean
  /** Whether this is a standalone product viewer (Catalog/Detail) vs live AR overlay */
  isStandaloneViewer?: boolean
  /** Real-time 2-bone Inverse Kinematics arm poses for interactive apparel sleeves */
  armPoses?: {
    rightScreenArm: ArmIKPose
    leftScreenArm: ArmIKPose
  }
}

export interface WebGLRenderStyle {
  primaryColor: string
  secondaryColor: string
  detailColor: string
  variantName?: string
  wireframe?: boolean
  timeMs?: number
}

interface EngineState {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  rootGroup: THREE.Group
  occluderGroup: THREE.Group
  faceOccluder: THREE.Mesh
  craniumOccluder: THREE.Mesh
  neckOccluder: THREE.Mesh
  wristOccluder: THREE.Mesh
  foreheadShadow: THREE.Mesh
  noseBridgeShadow: THREE.Mesh
  modelHolder: THREE.Group
  modelCache: Map<string, BuiltModel>
  activeKey: string | null
  activeModel: BuiltModel | null
}

let engineInstance: EngineState | null = null

/** Creates a soft radial shadow texture for nose-bridge and hat-brim contact AO. */
function createSoftShadowTexture(): THREE.Texture {
  const size = 128
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2)
  grad.addColorStop(0, "rgba(8, 12, 22, 0.42)")
  grad.addColorStop(0.55, "rgba(8, 12, 22, 0.18)")
  grad.addColorStop(1, "rgba(8, 12, 22, 0)")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

/**
 * Builds the 3D canonical face mesh in mirrored right-handed centimetre space:
 *   x = -X_canon (so screen-left #263/#454 is -x, screen-right #33/#234 is +x)
 *   y = +Y_canon (up)
 *   z = +Z_canon (towards camera)
 */
function buildCanonicalFaceOccluderGeometry(): THREE.BufferGeometry {
  const vertCount = CANONICAL_FACE_POSITIONS.length / 3
  const positions = new Float32Array(vertCount * 3)
  for (let i = 0; i < vertCount; i++) {
    const cx = -CANONICAL_FACE_POSITIONS[i * 3]
    const cy = CANONICAL_FACE_POSITIONS[i * 3 + 1]
    const cz = CANONICAL_FACE_POSITIONS[i * 3 + 2]
    // Inset slightly in Z (-0.28 cm) on the front cheeks/brow so eyewear front rims
    // never clip into the face, while the nose bridge and side temples still occlude
    // anything behind them.
    const isSideOrNose = Math.abs(cx) > 5.8 || (Math.abs(cx) < 1.35 && cy > 0.2 && cy < 3.4)
    const zInset = isSideOrNose ? -0.08 : -0.34
    positions[i * 3] = cx
    positions[i * 3 + 1] = cy
    positions[i * 3 + 2] = cz + zInset
  }

  // Flip triangle winding because we negated X
  const indices: number[] = []
  for (let i = 0; i < CANONICAL_FACE_INDICES.length; i += 3) {
    indices.push(
      CANONICAL_FACE_INDICES[i],
      CANONICAL_FACE_INDICES[i + 2],
      CANONICAL_FACE_INDICES[i + 1]
    )
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function getEngine(): EngineState {
  if (engineInstance) return engineInstance

  const glCanvas = document.createElement("canvas")
  glCanvas.width = 960
  glCanvas.height = 600

  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
  })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12

  const scene = new THREE.Scene()

  // Studio IBL environment for realistic reflections on lenses, brushed metal & acetate
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTex
  pmrem.dispose()

  // Three-point studio lighting
  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.95)
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.65)
  keyLight.position.set(28, 42, 65)
  scene.add(keyLight)

  const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.85)
  fillLight.position.set(-38, 12, 48)
  scene.add(fillLight)

  const rimLight = new THREE.DirectionalLight(0xffffff, 0.9)
  rimLight.position.set(0, 35, -55)
  scene.add(rimLight)

  // Perspective camera at (0, 0, 120) cm looking toward origin (0, 0, 0)
  // Using a moderate telephoto FOV (26°) gives natural portrait perspective
  // matching typical webcam lenses while avoiding wide-angle distortion.
  const camera = new THREE.PerspectiveCamera(26, 960 / 600, 5, 600)
  camera.position.set(0, 0, 120)
  camera.lookAt(0, 0, 0)

  const rootGroup = new THREE.Group()
  scene.add(rootGroup)

  // Depth-only material: writes to depth buffer (renderOrder = 0) so back of hat band,
  // far eyewear temple arm, back of shirt collar, and back of watch strap are occluded!
  const depthOnlyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  })

  const occluderGroup = new THREE.Group()
  occluderGroup.renderOrder = 0
  rootGroup.add(occluderGroup)

  // 1. Canonical 468-vertex 3D Face Mesh Occluder
  const faceGeo = buildCanonicalFaceOccluderGeometry()
  const faceOccluder = new THREE.Mesh(faceGeo, depthOnlyMat)
  faceOccluder.renderOrder = 0
  occluderGroup.add(faceOccluder)

  // 2. 3D Cranium Ellipsoid Occluder (occludes back of hat crown & rear temple tips)
  const craniumGeo = new THREE.SphereGeometry(1, 32, 24)
  const craniumOccluder = new THREE.Mesh(craniumGeo, depthOnlyMat)
  // Canonical head width is ±7.66 cm; cranium sits centered at (0, 1.9, -3.65) cm
  craniumOccluder.scale.set(7.55, 8.6, 8.4)
  craniumOccluder.position.set(0, 1.9, -3.65)
  craniumOccluder.renderOrder = 0
  occluderGroup.add(craniumOccluder)

  // 3. 3D Neck & Upper Chest Cylinder Occluder (occludes back of shirt collar / hoodie hood)
  const neckGeo = new THREE.CylinderGeometry(5.6, 6.4, 14, 28)
  const neckOccluder = new THREE.Mesh(neckGeo, depthOnlyMat)
  neckOccluder.scale.set(1.05, 1, 0.88)
  neckOccluder.position.set(0, 5.2, -1.2)
  neckOccluder.renderOrder = 0
  occluderGroup.add(neckOccluder)

  // 4. 3D Forearm / Wrist Occluder (occludes back of watch strap)
  const wristGeo = new THREE.CylinderGeometry(1, 1, 14, 28)
  const wristOccluder = new THREE.Mesh(wristGeo, depthOnlyMat)
  wristOccluder.scale.set(WRIST_A * 0.96, 1, WRIST_B * 0.96)
  wristOccluder.renderOrder = 0
  occluderGroup.add(wristOccluder)

  // Soft Contact Shadows on Skin (renderOrder = 1)
  const shadowTex = createSoftShadowTexture()
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  })

  // Nose bridge & under-brow contact shadow for eyewear
  const noseBridgeShadow = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.4), shadowMat)
  noseBridgeShadow.position.set(0, 2.35, 5.45)
  noseBridgeShadow.rotation.x = -0.15
  noseBridgeShadow.renderOrder = 1
  occluderGroup.add(noseBridgeShadow)

  // Forehead visor/brim contact shadow for headwear
  const foreheadShadow = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 4.2), shadowMat)
  foreheadShadow.position.set(0, 5.05, 5.25)
  foreheadShadow.rotation.x = -0.18
  foreheadShadow.renderOrder = 1
  occluderGroup.add(foreheadShadow)

  const modelHolder = new THREE.Group()
  modelHolder.renderOrder = 2
  rootGroup.add(modelHolder)

  engineInstance = {
    renderer,
    scene,
    camera,
    rootGroup,
    occluderGroup,
    faceOccluder,
    craniumOccluder,
    neckOccluder,
    wristOccluder,
    foreheadShadow,
    noseBridgeShadow,
    modelHolder,
    modelCache: new Map(),
    activeKey: null,
    activeModel: null,
  }
  return engineInstance
}

function getOrBuildModel(
  engine: EngineState,
  modelType: Model3DType,
  style: WebGLRenderStyle,
  sizeScale: number
): BuiltModel {
  const kind = kindOfModel(modelType)
  const ratio = Number(realSizeRatio(kind, sizeScale).toFixed(3))
  const vName = style.variantName || style.primaryColor
  const key = `${modelType}|${style.primaryColor}|${style.secondaryColor}|${style.detailColor}|${vName}|${ratio}`

  if (engine.activeKey === key && engine.activeModel) {
    return engine.activeModel
  }

  let built = engine.modelCache.get(key)
  if (!built) {
    const colors: ModelColors = {
      primary: style.primaryColor,
      secondary: style.secondaryColor,
      detail: style.detailColor,
      variantName: vName,
    }
    built = buildProductModel(modelType, colors, ratio)
    engine.modelCache.set(key, built)
  }

  // Swap model in holder
  while (engine.modelHolder.children.length > 0) {
    engine.modelHolder.remove(engine.modelHolder.children[0])
  }
  engine.modelHolder.add(built.root)
  engine.activeKey = key
  engine.activeModel = built
  return built
}

function setWireframeRecursive(obj: THREE.Object3D, wf: boolean) {
  obj.traverse((child) => {
    const m = child as THREE.Mesh
    if (m.isMesh && m.material) {
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) {
        if ("wireframe" in mat) {
          ; (mat as THREE.MeshStandardMaterial).wireframe = wf
        }
      }
    }
  })
}

/**
 * Canonical anchor point (in cm) inside the model's local coordinate system
 * that must project to `(pose.cx, pose.cy)` on the canvas:
 *  - Eyewear: `(0, 2.52, 5.65)` cm = exact sellion / nasion bridge point!
 *  - Headwear: `(0, 5.65, 5.15)` cm = exact forehead front sweatband center!
 *  - Apparel: `(0, 3.8, 0)` cm = exact collar center below the chin!
 *  - Watch: `(0, 0, 0)` cm = wrist center!
 */
export function getCanonicalAnchorCm(modelType: Model3DType, sizeScale = 1): THREE.Vector3 {
  const kind = kindOfModel(modelType)
  if (kind === "eyewear") {
    // Canonical coordinate of 0.60 * nasion(#6) + 0.40 * sellion(#168)
    return new THREE.Vector3(0, 2.58, 5.62)
  }
  if (kind === "headwear") {
    // Canonical coordinate of 0.55 * mid-forehead(#151) + 0.45 * glabella(#9)
    return new THREE.Vector3(0, 5.8, 5.19)
  }
  if (kind === "apparel") {
    const ratio = realSizeRatio("apparel", sizeScale)
    // Garment anchor at shoulder line center (y = -2.0 in model space, width = 40.4 cm)
    // Anchored directly to detected shoulderCenter for exact symmetrical fit!
    return new THREE.Vector3(0, -2.0 * ratio, 0.4 * ratio)
  }
  return new THREE.Vector3(0, 0, 0)
}

/**
 * Renders the photorealistic Three.js PBR model onto the given 2D canvas context
 * with exact 1:1 centimetre scale and anatomical anchor lock.
 */
export function renderWebGLModelToCanvas(
  targetCtx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  modelType: Model3DType,
  pose: WebGLRenderPose,
  style: WebGLRenderStyle
) {
  if (canvasWidth < 4 || canvasHeight < 4) return
  const engine = getEngine()
  const { renderer, scene, camera } = engine

  // Match WebGL render target size to destination canvas
  const glCanvas = renderer.domElement
  if (glCanvas.width !== canvasWidth || glCanvas.height !== canvasHeight) {
    renderer.setSize(canvasWidth, canvasHeight, false)
  }

  camera.aspect = canvasWidth / canvasHeight
  camera.updateProjectionMatrix()

  const built = getOrBuildModel(engine, modelType, style, pose.sizeScale)
  if (built.update) {
    built.update(style.timeMs ?? Date.now())
  }
  setWireframeRecursive(built.root, !!style.wireframe)

  // Drive interactive 2-bone articulated sleeves on apparel models
  if (built.sleeves && built.sleeves.length > 0) {
    for (const sleeve of built.sleeves) {
      sleeve.upper.rotation.order = "ZYX"
      if (sleeve.lower) sleeve.lower.rotation.order = "ZYX"

      if (pose.isStandaloneViewer || !pose.armPoses) {
        // Tailored studio mannequin stance
        sleeve.upper.rotation.set(-0.04, 0, sleeve.side * 0.16)
        if (sleeve.lower) {
          sleeve.lower.rotation.set(-0.1, 0, sleeve.side * 0.12)
        }
      } else {
        const ik =
          sleeve.side === 1 ? pose.armPoses.rightScreenArm : pose.armPoses.leftScreenArm
        if (!ik.detected) {
          // Natural downward drape: When no hands/arms are visible in camera, sleeves hang straight down
          sleeve.upper.rotation.set(-0.04, 0, sleeve.side * 0.12)
          if (sleeve.lower) {
            sleeve.lower.rotation.set(-0.06, 0, sleeve.side * 0.04)
          }
        } else {
          // Arm actively tracked in camera:
          // Cancel torso roll so the sleeve angles match exact 2D camera screen orientation
          const rollComp = pose.roll || 0
          sleeve.upper.rotation.set(ik.upperRotX, ik.upperRotY, ik.upperRotZ + rollComp)
          if (sleeve.lower) {
            sleeve.lower.rotation.set(ik.lowerRotX, 0, ik.lowerRotZ)
          }
        }
      }
    }
  }

  const kind = built.kind
  const enableOcc = pose.enableOcclusion !== false && !pose.isStandaloneViewer && !style.wireframe

  // Configure category-specific 3D depth occluders & soft contact shadows
  engine.occluderGroup.visible = enableOcc
  if (enableOcc) {
    engine.faceOccluder.visible = kind === "eyewear" || kind === "headwear"
    engine.craniumOccluder.visible = kind === "eyewear" || kind === "headwear"
    engine.noseBridgeShadow.visible = kind === "eyewear"
    engine.foreheadShadow.visible = kind === "headwear"
    engine.neckOccluder.visible = kind === "apparel"
    engine.wristOccluder.visible = kind === "watch"
  }

  // Camera sits at Z_cam = 120 cm, with vertical focal length in pixels:
  const fovRad = THREE.MathUtils.degToRad(camera.fov)
  const focalPx = canvasHeight / (2 * Math.tan(fovRad / 2))
  const camZ = camera.position.z // 120 cm

  // At Z = 0 (120 cm in front of camera), 1 world unit projects to (focalPx / 120) pixels.
  // So to make 1 canonical centimetre project to `pose.pxPerCm` pixels at the anchor depth,
  // we scale the root group by `worldUnitsPerCm`:
  const baseWorldPerPx = camZ / focalPx
  const userMul = pose.userScale || 1.0
  const sx = pose.pxPerCmX * baseWorldPerPx * userMul
  const sy = pose.pxPerCmY * baseWorldPerPx * userMul
  const sz = ((sx + sy) * 0.5)

  engine.rootGroup.scale.set(sx, sy, sz)

  // Apply 3D head/object orientation:
  // In our right-handed camera space (+X right, +Y up, +Z toward camera):
  //  - pose.yaw > 0 means user turns toward screen-right (+X) -> rotation.y = +pose.yaw
  //  - pose.pitch > 0 means user nods down (-Y) -> rotation.x = +pose.pitch
  //  - pose.roll > 0 means user tilts head clockwise on screen -> rotation.z = -pose.roll
  const euler = new THREE.Euler(pose.pitch, pose.yaw, -pose.roll, "YXZ")
  engine.rootGroup.quaternion.setFromEuler(euler)

  // Compute exact 3D translation of rootGroup so that the local anatomical anchor
  // `anchorCm` (after scaling and rotating by rootGroup) projects to the EXACT pixel `(pose.cx, pose.cy)`!
  const anchorCm = pose.isStandaloneViewer
    ? getStandaloneCenterCm(modelType, pose.sizeScale)
    : getCanonicalAnchorCm(modelType, pose.sizeScale)

  const rotatedAnchor = anchorCm
    .clone()
    .multiply(engine.rootGroup.scale)
    .applyQuaternion(engine.rootGroup.quaternion)

  // Place rootGroup so that `anchorCm` sits at world Z = 0 (exact distance `camZ`
  // from the camera) and projects to the exact sub-pixel coordinate `(pose.cx, pose.cy)`.
  const targetWorldX = ((pose.cx - canvasWidth * 0.5) / focalPx) * camZ
  const targetWorldY = ((canvasHeight * 0.5 - pose.cy) / focalPx) * camZ

  engine.rootGroup.position.set(
    targetWorldX - rotatedAnchor.x,
    targetWorldY - rotatedAnchor.y,
    -rotatedAnchor.z
  )

  renderer.render(scene, camera)

  // Composite rendered WebGL frame onto target 2D canvas
  targetCtx.save()
  targetCtx.setTransform(1, 0, 0, 1, 0, 0)
  targetCtx.drawImage(glCanvas, 0, 0, canvasWidth, canvasHeight)
  targetCtx.restore()
}

/** Geometric center (in cm) for standalone 360° catalog/detail viewers. */
function getStandaloneCenterCm(modelType: Model3DType, sizeScale = 1): THREE.Vector3 {
  const kind = kindOfModel(modelType)
  if (kind === "eyewear") return new THREE.Vector3(0, 2.35, 1.4)
  if (kind === "headwear") {
    return modelType === "cap"
      ? new THREE.Vector3(0, 9.6, -1.2)
      : new THREE.Vector3(0, 9.6, -2.4)
  }
  if (kind === "apparel") {
    const ratio = realSizeRatio("apparel", sizeScale)
    return new THREE.Vector3(0, -29.5 * ratio, 0)
  }
  return new THREE.Vector3(0, 0, 0.8)
}
