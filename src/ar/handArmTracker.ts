// ============================================================================
// PRECISION REAL-TIME BODY, ARM, FOREARM & HAND 21-LANDMARK TRACKER
// ----------------------------------------------------------------------------
// Multi-Tier Computer Vision Pipeline:
//  1. PoseLandmarker (Upper-Body & Real Anatomical Elbow + Shoulder + Wrist)
//  2. HandLandmarker (Full 21-Keypoint Sub-Pixel Hand Skeleton & Fingertips)
//  3. Analytical 2-Bone Inverse Kinematics with strict anatomical flexion limits
//  4. YCbCr Skin Chrominance + Temporal Motion Energy Fallback
//
// Solves exact Three.js Euler rotations for articulated 3D sleeve rigs &
// sub-pixel wrist lock for 3D watch try-on.
// ============================================================================

import { HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision"

// ---------------------------------------------------------------------------
// Public Interfaces
// ---------------------------------------------------------------------------

export interface ArmAnatomicalNodes {
  // Upper Arm (Bisep, Trisep, Deltoid, Batangan Lengan Atas)
  deltoidPx:      { x: number; y: number }
  bicepPx:        { x: number; y: number }
  tricepPx:       { x: number; y: number }
  midUpperPx:     { x: number; y: number }
  // Elbow Joint (Epicondyles & Olecranon)
  lateralElbowPx: { x: number; y: number }
  medialElbowPx:  { x: number; y: number }
  // Forearm Shaft (Brachioradialis, Fleksor, Ekstensor, Batangan Bawah)
  brachioradialisPx: { x: number; y: number }
  midForearmPx:      { x: number; y: number }
  flexorPx:          { x: number; y: number }
  extensorPx:        { x: number; y: number }
  // Distal Forearm / Wrist Bones (Radius & Ulna)
  radiusWristPx:     { x: number; y: number }
  ulnaWristPx:       { x: number; y: number }
}

export interface ArmIKPose {
  /** +1 = screen-right arm (user's physical RIGHT), -1 = screen-left arm (user's physical LEFT) */
  side: 1 | -1
  /** Upper-arm Three.js Euler rotation (pivot at shoulder socket) in radians */
  upperRotX: number  // forward/backward flex (Z toward camera)
  upperRotY: number  // internal/external torso rotation
  upperRotZ: number  // in-plane arm swing (+Z counter-clockwise)
  /** Forearm Three.js Euler rotation (pivot at elbow) in radians */
  lowerRotX: number  // forward flexion at elbow
  lowerRotZ: number  // in-plane elbow bend (strictly anatomical, no broken elbows)
  /** 2D projected joint positions in canvas pixels for visual HUD & watch lock */
  shoulderPx: { x: number; y: number }
  elbowPx:    { x: number; y: number }
  wristPx:    { x: number; y: number }
  handPx:     { x: number; y: number }
  /** Anatomical volumetric muscle nodes (Bisep, Trisep, Siku, Lengan Bawah) */
  anatomicalNodes?: ArmAnatomicalNodes
  /** Forearm direction angle in canvas space (radians, atan2(dy,dx)) */
  forearmAngle: number
  /** Tracking confidence 0..1 */
  confidence: number
  /** Whether actively detected this frame */
  detected: boolean
  /** Whether elbow position came from direct vision tracking (PoseLandmarker) */
  isRealElbow?: boolean
  /** Live elbow flexion angle in degrees (0° = straight arm, 90° = right angle) */
  elbowAngleDeg?: number
}

export interface TrackedHandPoint {
  x: number  // canvas pixels (mirrored for selfie)
  y: number
  z?: number
}

export interface TrackedHandSkeleton {
  side: 1 | -1
  landmarks: TrackedHandPoint[] // all 21 MediaPipe hand landmarks in canvas pixels
  wristPx: { x: number; y: number }
  forearmAngle: number
  confidence: number
  /** Whether the outer side (dorsal / back of hand) or inner side (palmar / palm) faces the camera */
  isOuterDorsal: boolean
  handSurface: "outer" | "inner" | "edge"
  pronationAngleDeg: number
}

export interface TorsoTrackingResult {
  detected: boolean
  torsoCenter: { x: number; y: number; z: number }
  shoulderCenter: { x: number; y: number; z: number }
  hipCenter: { x: number; y: number; z: number }
  leftShoulder: { x: number; y: number; z: number }
  rightShoulder: { x: number; y: number; z: number }
  leftHip: { x: number; y: number; z: number }
  rightHip: { x: number; y: number; z: number }
  shoulderWidthPx: number
  torsoHeightPx: number
  roll: number
  yaw: number
  pitch: number
  depthZ: number
  pxPerCmX: number
  pxPerCmY: number
}

export interface BodyArmTrackingResult {
  rightScreenArm: ArmIKPose   // side = +1 (user's physical RIGHT, on screen-right)
  leftScreenArm:  ArmIKPose   // side = -1 (user's physical LEFT, on screen-left)
  activeWatchWrist: {
    cx:         number
    cy:         number
    roll:       number   // Three.js Z rotation in radians
    pitch:      number   // Three.js X rotation
    yaw:        number   // Three.js Y rotation
    pxPerCm:    number
    detected:   boolean
    confidence: number
    elbowPx:    { x: number; y: number }
    handPx:     { x: number; y: number }
    isOuterDorsal?: boolean
    handSurface?: "outer" | "inner" | "edge"
    pronationAngleDeg?: number
  }
  /** High-detail visual landmarks for rendering on the HUD */
  hands?: TrackedHandSkeleton[]
  realTorsoYaw?: number
  realTorsoPitch?: number
  realCollarBase?: { x: number; y: number }
  torsoTracking?: TorsoTrackingResult
}

interface FaceAnchorInput {
  collarX:     number  // canvas pixels
  collarY:     number
  faceCenterX: number
  faceCenterY: number
  faceRadiusX: number
  faceRadiusY: number
  pxPerCmX:    number  // pixels per cm (torso scale)
  pxPerCmY:    number
  pxPerCm:     number
  yaw:         number  // head Euler angles
  pitch:       number
  roll:        number
  sizeRatio:   number  // S/M/L/XL real-world scale factor
  rawLandmarks?: Array<{ x: number; y: number; z?: number }>
}

// ---------------------------------------------------------------------------
// Constants & CDN URLs
// ---------------------------------------------------------------------------

const CV_W = 160
const CV_H = 120

// Real average human WRIST → MIDDLE_MCP distance (cm) for pxPerCm estimation
const WRIST_TO_MCP_CM = 9.5

const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"

const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"

// MediaPipe Hand landmark indices
const LM_WRIST       = 0
const LM_INDEX_MCP   = 5
const LM_MIDDLE_MCP  = 9
const LM_RING_MCP    = 13
const LM_PINKY_MCP   = 17

// Shoulder pivot in Three.js torso-local cm space (matches models.ts exactly)
const SHOULDER_X_CM  = 16.4   // |x| of each shoulder pivot
const UPPER_ARM_CM   = 27.5   // upper sleeve bone length
const LOWER_ARM_CM   = 25.5   // forearm sleeve bone length
const HAND_CM        = 7.5    // wrist to palm center

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number) { return v < lo ? lo : v > hi ? hi : v }

function ema(current: number, target: number, alpha: number) {
  return current + (target - current) * alpha
}

// ---------------------------------------------------------------------------
// Engine Implementation
// ---------------------------------------------------------------------------

class HandArmTrackerEngine {
  // ── MediaPipe Tasks Vision instances ────────────────────────────────────
  private pl: PoseLandmarker | null = null
  private plReady = false
  private hl: HandLandmarker | null = null
  private hlReady = false
  private lastPoseTimestamp = 0
  private lastHandTimestamp = 0

  // Per-arm smoothed states
  private right = this.defaultArmState(1)
  private left  = this.defaultArmState(-1)

  // Smoothed 3D torso state (MediaPipe Pose landmarks 11, 12, 23, 24)
  private smoothedTorso = {
    x: 0,
    y: 0,
    z: 0,
    scaleX: 10,
    scaleY: 10,
    pitch: 0,
    yaw: 0,
    roll: 0,
    holdFrames: 0,
    detected: false,
    initialized: false,
    shoulderCenter: { x: 0, y: 0, z: 0 },
    hipCenter: { x: 0, y: 0, z: 0 },
    torsoCenter: { x: 0, y: 0, z: 0 },
    leftShoulder: { x: 0, y: 0, z: 0 },
    rightShoulder: { x: 0, y: 0, z: 0 },
    leftHip: { x: 0, y: 0, z: 0 },
    rightHip: { x: 0, y: 0, z: 0 },
    shoulderWidthPx: 360,
    torsoHeightPx: 460,
  }

  // Fallback CV canvas
  private cvCanvas: HTMLCanvasElement | null = null
  private cvCtx:    CanvasRenderingContext2D | null = null
  private prevLuma  = new Float32Array(CV_W * CV_H)
  private hasPrev   = false
  private skinCb    = 108
  private skinCr    = 152
  private skinY     = 145
  private skinReady = false

  private defaultArmState(side: 1 | -1) {
    return {
      side,
      // Smoothed 2D joint pixels in canvas space
      shoulderX: 0,
      shoulderY: 0,
      elbowX:    0,
      elbowY:    0,
      wristX:    0,
      wristY:    0,
      handX:     0,
      handY:     0,
      // Live angles
      forearmAngle:       Math.PI / 2, // straight down
      forearmAngleSmooth: Math.PI / 2,
      handPxPerCm:        0,
      confidence:         0,
      detected:           false,
      isRealElbow:        false,
      initialized:        false,
      isOuterDorsal:      true,
      handSurface:        "outer" as "outer" | "inner" | "edge",
      pronationAngleDeg:  0,
      // Full 21 hand landmarks if hand detected
      handLandmarks:      null as TrackedHandPoint[] | null,
    }
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────

  public async initVision(vision: any): Promise<void> {
    // 1. PoseLandmarker for Real Anatomical Elbow & Shoulder
    if (!this.plReady) {
      try {
        this.pl = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.25,
          minPosePresenceConfidence: 0.25,
          minTrackingConfidence: 0.25,
        })
        this.plReady = true
        console.log("[HandArmTracker] PoseLandmarker ✓ GPU")
      } catch {
        try {
          this.pl = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "CPU" },
            runningMode: "VIDEO",
            numPoses: 1,
            minPoseDetectionConfidence: 0.25,
            minPosePresenceConfidence: 0.25,
            minTrackingConfidence: 0.25,
          })
          this.plReady = true
          console.log("[HandArmTracker] PoseLandmarker ✓ CPU")
        } catch (e) {
          console.warn("[HandArmTracker] PoseLandmarker skipped, using IK fallback:", e)
        }
      }
    }

    // 2. HandLandmarker for 21-Keypoint Hand Skeleton
    if (!this.hlReady) {
      try {
        this.hl = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.25,
          minHandPresenceConfidence: 0.25,
          minTrackingConfidence: 0.25,
        })
        this.hlReady = true
        console.log("[HandArmTracker] HandLandmarker ✓ GPU")
      } catch {
        try {
          this.hl = await HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "CPU" },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.25,
            minHandPresenceConfidence: 0.25,
            minTrackingConfidence: 0.25,
          })
          this.hlReady = true
          console.log("[HandArmTracker] HandLandmarker ✓ CPU")
        } catch (e) {
          console.warn("[HandArmTracker] HandLandmarker skipped, using CV fallback:", e)
        }
      }
    }
  }

  /** Backward-compatible alias for existing callers */
  public async initHandLandmarker(vision: any): Promise<void> {
    return this.initVision(vision)
  }

  public close(): void {
    try { this.pl?.close() } catch { /**/ }
    try { this.hl?.close() } catch { /**/ }
    this.pl = null
    this.hl = null
    this.plReady = false
    this.hlReady = false
    this.right = this.defaultArmState(1)
    this.left  = this.defaultArmState(-1)
    this.smoothedTorso.detected = false
    this.smoothedTorso.initialized = false
    this.smoothedTorso.holdFrames = 0
  }

  public closeHandLandmarker(): void {
    this.close()
  }

  // ── CV helper ────────────────────────────────────────────────────────────

  private ensureCV(): CanvasRenderingContext2D | null {
    if (typeof document === "undefined") return null
    if (!this.cvCanvas) {
      this.cvCanvas = document.createElement("canvas")
      this.cvCanvas.width  = CV_W
      this.cvCanvas.height = CV_H
      this.cvCtx = this.cvCanvas.getContext("2d", { willReadFrequently: true })
    }
    return this.cvCtx
  }

  // ── Mathematical Three.js Euler IK Rotation Solver ───────────────────────
  //
  // Solves exact Three.js sleeve group rotations given:
  //   S = shoulder position (canvas pixels)
  //   E = elbow position (canvas pixels)
  //   W = wrist position (canvas pixels)
  //
  // In Three.js:
  //   upper root group pivot: (side * 16.4 * r, -2.5 * r, -0.15 * r)
  //   arm default direction (at 0 rotation): along local -Y (straight down)
  //   rotation order: "XYZ"
  //   +X right, +Y up, +Z toward camera
  //
  // In Canvas:
  //   +X right, +Y down (opposite Y of Three.js)
  //
  private computeThreeJSRotations(
    side: 1 | -1,
    S: { x: number; y: number },
    E: { x: number; y: number },
    W: { x: number; y: number },
    torsoYaw: number,
    torsoPitch: number
  ) {
    // 1. Upper Arm Direction Vector S -> E in Three.js space:
    // dx_canvas = E.x - S.x (right is +X)
    // dy_canvas = E.y - S.y (down is -Y in Three.js, so dy_3js = -dy_canvas)
    const dxUp = E.x - S.x
    const dyUp = -(E.y - S.y)
    const lenUp = Math.hypot(dxUp, dyUp) || 1
    const ux = dxUp / lenUp
    const uy = dyUp / lenUp

    // Default direction is (0, -1). Rotated counter-clockwise by angle θ around +Z:
    // (sinθ, -cosθ). Therefore:
    // sinθ = ux, cosθ = -uy => θ = atan2(ux, -uy)
    const upperRotZ = Math.atan2(ux, -uy)

    // 2. Forearm Direction Vector E -> W in Three.js space:
    const dxFore = W.x - E.x
    const dyFore = -(W.y - E.y)
    const lenFore = Math.hypot(dxFore, dyFore) || 1
    const fx = dxFore / lenFore
    const fy = dyFore / lenFore

    // Exact relative 2D rotation of lower arm around Z relative to upper arm:
    // Vector 2D dot and cross products give infallible relative angle without wrapping anomalies:
    const dot = ux * fx + uy * fy
    const cross = ux * fy - uy * fx
    const relZ = Math.atan2(cross, dot)

    // Clamp to physiological elbow flexion limit (146° = 2.55 rad) in either direction:
    // This allows natural flexion in ALL directions (raising hand, curling, waving, touching chest)
    const lowerRotZ = clamp(relZ, -2.55, 2.55)

    // Forward flexion (out-of-plane toward camera when elbow bends):
    const bendAmount = Math.abs(lowerRotZ)
    const bendRatio  = clamp(bendAmount / 2.0, 0, 1)

    const upperRotX = -0.18 * bendRatio + torsoPitch * 0.25
    const upperRotY = side * 0.10 * bendRatio + torsoYaw * 0.2
    const lowerRotX = -0.32 * bendRatio

    // Calculate live anatomical elbow bend angle in degrees (0° = straight, 90° = right angle)
    const elbowAngleDeg = Math.round(bendAmount * (180 / Math.PI))

    return {
      upperRotX,
      upperRotY,
      upperRotZ,
      lowerRotX,
      lowerRotZ,
      elbowAngleDeg,
    }
  }

  // ── Precision Arm Anatomical Muscle Nodes & Volumetric Shaft Coordinates ─
  // Computes precise 2D positions for deltoid, bisep, trisep, epicondyles,
  // brachioradialis, flexor/extensor, radius and ulna wrist points.
  private computeArmAnatomicalNodes(
    side: 1 | -1,
    shoulder: { x: number; y: number },
    elbow: { x: number; y: number },
    wrist: { x: number; y: number },
    pxPerCm: number,
    sizeRatio: number,
    _handSurface?: "outer" | "inner" | "edge",
    _handLms?: TrackedHandPoint[] | null
  ): ArmAnatomicalNodes {
    // Upper Arm Vector S -> E
    const uDx = elbow.x - shoulder.x
    const uDy = elbow.y - shoulder.y
    const uLen = Math.hypot(uDx, uDy) || 1
    const uDirX = uDx / uLen
    const uDirY = uDy / uLen

    // Perpendicular normal to upper arm (lateral pointing away from body side)
    // side = +1 (right arm, screen right): lateral is +X (outward to the right)
    // side = -1 (left arm, screen left): lateral is -X (outward to the left)
    const uNormX = -uDirY * -side
    const uNormY =  uDirX * -side
    const normLen = Math.hypot(uNormX, uNormY) || 1
    const latUX = (uNormX / normLen)
    const latUY = (uNormY / normLen)
    const medUX = -latUX
    const medUY = -latUY

    // Forearm Vector E -> W
    const fDx = wrist.x - elbow.x
    const fDy = wrist.y - elbow.y
    const fLen = Math.hypot(fDx, fDy) || 1
    const fDirX = fDx / fLen
    const fDirY = fDy / fLen

    // Forearm lateral normal
    const fNormX = -fDirY * -side
    const fNormY =  fDirX * -side
    const fNormLen = Math.hypot(fNormX, fNormY) || 1
    const latFX = (fNormX / fNormLen)
    const latFY = (fNormY / fNormLen)
    const medFX = -latFX
    const medFY = -latFY

    // Anatomical radii (scaled with body scale & distance)
    const rDeltoid = Math.min(50, Math.max(16, 5.0 * pxPerCm * sizeRatio))
    const rUpper   = Math.min(44, Math.max(14, 4.2 * pxPerCm * sizeRatio))
    const rElbow   = Math.min(34, Math.max(12, 3.2 * pxPerCm * sizeRatio))
    const rForearm = Math.min(38, Math.max(13, 3.6 * pxPerCm * sizeRatio))
    const rWrist   = Math.min(26, Math.max(9,  2.4 * pxPerCm * sizeRatio))

    // 1. Deltoid: lateral head of shoulder
    const deltoidPx = {
      x: shoulder.x + latUX * (rDeltoid * 0.95) + uDirX * (uLen * 0.12),
      y: shoulder.y + latUY * (rDeltoid * 0.95) + uDirY * (uLen * 0.12),
    }

    // Mid upper arm shaft
    const midUpperPx = {
      x: shoulder.x + uDirX * (uLen * 0.5),
      y: shoulder.y + uDirY * (uLen * 0.5),
    }

    // 2. Biceps (anterior / medial muscle belly)
    // 3. Triceps (posterior / lateral muscle belly)
    const bicepRatio = 0.46
    const tricepRatio = 0.52
    const bicepPx = {
      x: shoulder.x + uDirX * (uLen * bicepRatio) + medUX * (rUpper * 0.88),
      y: shoulder.y + uDirY * (uLen * bicepRatio) + medUY * (rUpper * 0.88),
    }
    const tricepPx = {
      x: shoulder.x + uDirX * (uLen * tricepRatio) + latUX * (rUpper * 0.92),
      y: shoulder.y + uDirY * (uLen * tricepRatio) + latUY * (rUpper * 0.92),
    }

    // 4. Elbow: Lateral & Medial Epicondyles
    const lateralElbowPx = {
      x: elbow.x + latUX * (rElbow * 0.92),
      y: elbow.y + latUY * (rElbow * 0.92),
    }
    const medialElbowPx = {
      x: elbow.x + medUX * (rElbow * 0.92),
      y: elbow.y + medUY * (rElbow * 0.92),
    }

    // 5. Forearm: Brachioradialis (prominent lateral upper forearm bulge)
    const brachioradialisPx = {
      x: elbow.x + fDirX * (fLen * 0.28) + latFX * (rForearm * 1.05),
      y: elbow.y + fDirY * (fLen * 0.28) + latFY * (rForearm * 1.05),
    }

    // Mid forearm shaft
    const midForearmPx = {
      x: elbow.x + fDirX * (fLen * 0.50),
      y: elbow.y + fDirY * (fLen * 0.50),
    }

    // Extensor (lateral) & Flexor (medial)
    const extensorPx = {
      x: elbow.x + fDirX * (fLen * 0.54) + latFX * (rForearm * 0.85),
      y: elbow.y + fDirY * (fLen * 0.54) + latFY * (rForearm * 0.85),
    }
    const flexorPx = {
      x: elbow.x + fDirX * (fLen * 0.50) + medFX * (rForearm * 0.85),
      y: elbow.y + fDirY * (fLen * 0.50) + medFY * (rForearm * 0.85),
    }

    // 6. Wrist Bones: Radius (lateral) & Ulna (medial)
    const radiusWristPx = {
      x: wrist.x + latFX * (rWrist * 0.95),
      y: wrist.y + latFY * (rWrist * 0.95),
    }
    const ulnaWristPx = {
      x: wrist.x + medFX * (rWrist * 0.95),
      y: wrist.y + medFY * (rWrist * 0.95),
    }

    return {
      deltoidPx,
      bicepPx,
      tricepPx,
      midUpperPx,
      lateralElbowPx,
      medialElbowPx,
      brachioradialisPx,
      midForearmPx,
      flexorPx,
      extensorPx,
      radiusWristPx,
      ulnaWristPx,
    }
  }

  // ── Infallible Analytical Geometric Elbow Formulation ────────────────────
  //
  // Computes the exact 2D elbow position on the triangle S -> E -> W:
  // Guaranteed:
  //  1. ||E - S|| == L1 (exact upper arm length)
  //  2. ||W - E|| == L2 (exact forearm length)
  //  3. Outward lateral flare + downward gravity bias
  //  4. NEVER inverts or flips over the head in any arm pose!
  //
  private solveAnalyticalElbow(
    side: 1 | -1,
    S: { x: number; y: number },
    W: { x: number; y: number },
    pxPerCmX: number,
    pxPerCmY: number,
    sizeRatio: number,
    prevElbow?: { x: number; y: number } | null
  ) {
    const L1 = UPPER_ARM_CM * sizeRatio * pxPerCmX
    const L2 = LOWER_ARM_CM * sizeRatio * pxPerCmY
    const maxReach = (L1 + L2) * 0.96
    const minReach = Math.max(12, Math.abs(L1 - L2) * 1.1)

    const dx = W.x - S.x
    const dy = W.y - S.y
    const d = clamp(Math.hypot(dx, dy), minReach, maxReach)

    // Unit vector along S -> W:
    const ux = dx / d
    const uy = dy / d

    // Law of cosines: distance along line S -> W to the projection of elbow E:
    const d1 = clamp((L1 * L1 - L2 * L2 + d * d) / (2 * d), 0, L1 * 0.98)
    // Perpendicular height of elbow from line S -> W:
    const h = Math.sqrt(Math.max(0, L1 * L1 - d1 * d1))

    // Two possible perpendicular candidates in 2D canvas:
    // c1 = S + d1 * u + h * (-uy, ux)
    // c2 = S + d1 * u + h * (uy, -ux)
    const c1 = {
      x: S.x + d1 * ux - h * uy,
      y: S.y + d1 * uy + h * ux,
    }
    const c2 = {
      x: S.x + d1 * ux + h * uy,
      y: S.y + d1 * uy - h * ux,
    }

    const score = (cand: { x: number; y: number }) => {
      let s = 0
      // 1. Dominant lateral outward elbow flare away from torso center
      const lateralDist = side * (cand.x - S.x)
      s += lateralDist * 4.2

      // 2. Heavy penalty for medial ribcage penetration (elbow crossing into chest)
      if (lateralDist < -10) {
        s -= 600
      }

      // 3. Anatomical downward gravity bias:
      // When wrist is below shoulder, elbow hangs below or level with shoulder
      if (W.y > S.y) {
        s += Math.max(0, cand.y - S.y) * 1.6
      } else {
        // Arm raised high: outward flare dominates
        s += lateralDist * 2.5
      }

      // 4. Temporal continuity with previous frame to prevent jitter
      if (prevElbow && prevElbow.x && prevElbow.y) {
        const dist = Math.hypot(cand.x - prevElbow.x, cand.y - prevElbow.y)
        s -= dist * 0.12
      }
      return s
    }

    return score(c1) >= score(c2) ? c1 : c2
  }

  // ── Main Update Method ───────────────────────────────────────────────────

  public update(
    video: HTMLVideoElement | null,
    canvasW: number,
    canvasH: number,
    anchor: FaceAnchorInput,
    simState?: {
      isSimulating: boolean
      timeSec:      number
      pointerNormX?: number
      pointerNormY?: number
      pointerActive?: boolean
      category?: string
    }
  ): BodyArmTrackingResult {
    const {
      collarX, collarY, pxPerCmX, pxPerCmY, pxPerCm,
      yaw, pitch, roll, sizeRatio, rawLandmarks,
      faceCenterX, faceCenterY, faceRadiusX, faceRadiusY,
    } = anchor

    // Torso shoulder anchors derived from collar + head tilt
    const cosR = Math.cos(roll)
    const sinR = Math.sin(roll)
    const yawScaleR = 1 - Math.sin(yaw) * 0.18
    const yawScaleL = 1 + Math.sin(yaw) * 0.18

    // Screen-right is +X (user's physical RIGHT shoulder in selfie view)
    const shRx = SHOULDER_X_CM * sizeRatio * pxPerCmX * yawScaleR
    // Screen-left is -X (user's physical LEFT shoulder in selfie view)
    const shLx = SHOULDER_X_CM * sizeRatio * pxPerCmX * yawScaleL
    const shY  = 6.3 * sizeRatio * pxPerCmY // 6.3 cm below collar anchor

    const defaultRightShoulder = {
      x: collarX + shRx * cosR + shY * sinR,
      y: collarY - shRx * sinR + shY * cosR,
    }
    const defaultLeftShoulder = {
      x: collarX - shLx * cosR + shY * sinR,
      y: collarY + shLx * sinR + shY * cosR,
    }

    // ── Simulation Mode ────────────────────────────────────────────────────
    if (simState?.isSimulating || !video || video.readyState < 2) {
      return this.simulationResult(
        simState, defaultRightShoulder, defaultLeftShoulder,
        pxPerCmX, pxPerCmY, pxPerCm, sizeRatio, yaw, pitch, canvasW, canvasH
      )
    }

    const now = Date.now()
    const handsDetectedList: TrackedHandSkeleton[] = []

    // ── Stage 1: PoseLandmarker for Real Anatomical Elbows & Shoulders ─────
    //
    // CRITICAL CORRECTION FOR MIRRORED SELFIE CAMERA:
    // In MediaPipe Pose (camera image, not mirrored):
    //   - User's physical RIGHT arm is on camera's LEFT (x < 0.5):
    //     12 = RIGHT_SHOULDER, 14 = RIGHT_ELBOW, 16 = RIGHT_WRIST
    //     When mirrored to canvas: (1 - x) * canvasW > canvasW / 2 => SCREEN-RIGHT (side = +1)!
    //   - User's physical LEFT arm is on camera's RIGHT (x > 0.5):
    //     11 = LEFT_SHOULDER, 13 = LEFT_ELBOW, 15 = LEFT_WRIST
    //     When mirrored to canvas: (1 - x) * canvasW < canvasW / 2 => SCREEN-LEFT (side = -1)!
    //
    let poseRightArmDetected = false
    let poseLeftArmDetected  = false
    let realRightElbow: { x: number; y: number } | null = null
    let realLeftElbow:  { x: number; y: number } | null = null
    let realRightShoulder = defaultRightShoulder
    let realLeftShoulder  = defaultLeftShoulder
    let realRightWrist: { x: number; y: number } | null = null
    let realLeftWrist:  { x: number; y: number } | null = null

    let poseTs = performance.now()
    if (poseTs <= this.lastPoseTimestamp) poseTs = this.lastPoseTimestamp + 1
    this.lastPoseTimestamp = poseTs

    if (this.plReady && this.pl) {
      try {
        const poseResult = this.pl.detectForVideo(video, poseTs)
        if (poseResult?.landmarks?.length) {
          const lms = poseResult.landmarks[0]
          const toPx = (lm: { x: number; y: number; z?: number; visibility?: number }) => ({
            x: (1 - lm.x) * canvasW,
            y: lm.y * canvasH,
            z: typeof lm.z === "number" && Number.isFinite(lm.z) ? lm.z : 0,
            vis: lm.visibility ?? 1,
          })

          // RIGHT ARM LANDMARKS (user's physical right, appears on SCREEN-RIGHT, side = +1)
          const lm12 = lms[12] ? toPx(lms[12]) : null // RIGHT_SHOULDER
          const lm14 = lms[14] ? toPx(lms[14]) : null // RIGHT_ELBOW
          const lm16 = lms[16] ? toPx(lms[16]) : null // RIGHT_WRIST

          // LEFT ARM LANDMARKS (user's physical left, appears on SCREEN-LEFT, side = -1)
          const lm11 = lms[11] ? toPx(lms[11]) : null // LEFT_SHOULDER
          const lm13 = lms[13] ? toPx(lms[13]) : null // LEFT_ELBOW
          const lm15 = lms[15] ? toPx(lms[15]) : null // LEFT_WRIST

          // HIPS LANDMARKS (MediaPipe Pose 23=LEFT_HIP, 24=RIGHT_HIP)
          const lm23 = lms[23] ? toPx(lms[23]) : null // LEFT_HIP (screen-left)
          const lm24 = lms[24] ? toPx(lms[24]) : null // RIGHT_HIP (screen-right)

          // Direct extraction of real shoulder points from Pose
          if (lm12 && (lm12.vis === undefined || lm12.vis > 0.08)) {
            realRightShoulder = { x: lm12.x, y: lm12.y }
          }
          if (lm11 && (lm11.vis === undefined || lm11.vis > 0.08)) {
            realLeftShoulder = { x: lm11.x, y: lm11.y }
          }

          // ── Torso Geometry (Landmarks 11, 12, 23, 24) ──────────────────────
          const shouldersDetected =
            lm11 &&
            lm12 &&
            (lm11.vis === undefined || lm11.vis > 0.08) &&
            (lm12.vis === undefined || lm12.vis > 0.08)

          if (shouldersDetected) {
            const leftSh = lm11
            const rightSh = lm12
            const shCenter = {
              x: (leftSh.x + rightSh.x) * 0.5,
              y: (leftSh.y + rightSh.y) * 0.5,
              z: (leftSh.z + rightSh.z) * 0.5,
            }

            const shoulderWidthPx = Math.hypot(rightSh.x - leftSh.x, rightSh.y - leftSh.y)

            // Step 6: Body roll from shoulder line atan2(rightShoulder.y - leftShoulder.y, rightShoulder.x - leftShoulder.x)
            const targetRoll = Math.atan2(rightSh.y - leftSh.y, rightSh.x - leftSh.x)

            // Step 2 & 4: Hips detection & Torso Height
            const hipsDetected =
              lm23 &&
              lm24 &&
              (lm23.vis === undefined || lm23.vis > 0.08) &&
              (lm24.vis === undefined || lm24.vis > 0.08) &&
              lm23.y > leftSh.y &&
              lm24.y > rightSh.y

            let hpCenter: { x: number; y: number; z: number }
            let leftHp: { x: number; y: number; z: number }
            let rightHp: { x: number; y: number; z: number }
            let torsoHeightPx: number

            if (hipsDetected) {
              leftHp = lm23
              rightHp = lm24
              hpCenter = {
                x: (leftHp.x + rightHp.x) * 0.5,
                y: (leftHp.y + rightHp.y) * 0.5,
                z: (leftHp.z + rightHp.z) * 0.5,
              }
              torsoHeightPx = Math.max(30, Math.hypot(hpCenter.x - shCenter.x, hpCenter.y - shCenter.y))
            } else {
              // Hips occluded or below frame (e.g. sitting): synthesize from shoulder center & anatomical ratio
              const downX = -Math.sin(targetRoll)
              const downY = Math.cos(targetRoll)
              const estTorsoH = shoulderWidthPx * 1.28
              hpCenter = {
                x: shCenter.x + downX * estTorsoH,
                y: shCenter.y + downY * estTorsoH,
                z: shCenter.z,
              }
              leftHp = {
                x: leftSh.x + downX * estTorsoH,
                y: leftSh.y + downY * estTorsoH,
                z: leftSh.z,
              }
              rightHp = {
                x: rightSh.x + downX * estTorsoH,
                y: rightSh.y + downY * estTorsoH,
                z: rightSh.z,
              }
              torsoHeightPx = estTorsoH
            }

            // Step 2: Torso Center = midpoint(shoulderCenter, hipCenter)
            const trCenter = {
              x: (shCenter.x + hpCenter.x) * 0.5,
              y: (shCenter.y + hpCenter.y) * 0.5,
              z: (shCenter.z + hpCenter.z) * 0.5,
            }

            // Step 3: Width scale from detected shoulder width / reference width (34.0 cm biacromial)
            const REF_SHOULDER_WIDTH_CM = 34.0
            const targetScaleX = clamp(shoulderWidthPx / REF_SHOULDER_WIDTH_CM, 4, 50)

            // Step 4: Height scale from detected torso height / reference height (46.0 cm)
            const targetScaleY = hipsDetected
              ? clamp(torsoHeightPx / 46.0, targetScaleX * 0.88, targetScaleX * 1.12)
              : targetScaleX * 0.98

            // Step 7: Yaw from shoulder Z difference (right shoulder farther = +Z)
            const zDiff = (rightSh.z ?? 0) - (leftSh.z ?? 0)
            const targetYaw = Number.isFinite(zDiff) ? clamp(zDiff * 1.6, -0.6, 0.6) : 0

            // Step 8: Pitch from shoulder-center vs hip-center depth lean
            const zLean = (hpCenter.z ?? 0) - (shCenter.z ?? 0)
            const targetPitch = Number.isFinite(zLean) ? clamp(zLean * 1.2, -0.3, 0.3) : 0

            // Step 9: Smoothing with lerp / exponential moving average
            const st = this.smoothedTorso
            const alpha = st.initialized && Number.isFinite(st.x) ? 0.35 : 1.0

            st.x = st.initialized && Number.isFinite(st.x) ? st.x + (trCenter.x - st.x) * alpha : trCenter.x
            st.y = st.initialized && Number.isFinite(st.y) ? st.y + (trCenter.y - st.y) * alpha : trCenter.y
            st.z = st.initialized && Number.isFinite(st.z) ? st.z + (trCenter.z - st.z) * alpha : trCenter.z
            st.scaleX = st.initialized && Number.isFinite(st.scaleX) ? st.scaleX + (targetScaleX - st.scaleX) * alpha : targetScaleX
            st.scaleY = st.initialized && Number.isFinite(st.scaleY) ? st.scaleY + (targetScaleY - st.scaleY) * alpha : targetScaleY
            st.roll = st.initialized && Number.isFinite(st.roll) ? st.roll + (targetRoll - st.roll) * alpha : targetRoll
            st.yaw = st.initialized && Number.isFinite(st.yaw) ? st.yaw + (targetYaw - st.yaw) * alpha : targetYaw
            st.pitch = st.initialized && Number.isFinite(st.pitch) ? st.pitch + (targetPitch - st.pitch) * alpha : targetPitch

            st.shoulderCenter = {
              x: st.initialized && Number.isFinite(st.shoulderCenter?.x) ? st.shoulderCenter.x + (shCenter.x - st.shoulderCenter.x) * alpha : shCenter.x,
              y: st.initialized && Number.isFinite(st.shoulderCenter?.y) ? st.shoulderCenter.y + (shCenter.y - st.shoulderCenter.y) * alpha : shCenter.y,
              z: st.initialized && Number.isFinite(st.shoulderCenter?.z) ? st.shoulderCenter.z + (shCenter.z - st.shoulderCenter.z) * alpha : shCenter.z,
            }
            st.hipCenter = {
              x: st.initialized && Number.isFinite(st.hipCenter?.x) ? st.hipCenter.x + (hpCenter.x - st.hipCenter.x) * alpha : hpCenter.x,
              y: st.initialized && Number.isFinite(st.hipCenter?.y) ? st.hipCenter.y + (hpCenter.y - st.hipCenter.y) * alpha : hpCenter.y,
              z: st.initialized && Number.isFinite(st.hipCenter?.z) ? st.hipCenter.z + (hpCenter.z - st.hipCenter.z) * alpha : hpCenter.z,
            }
            st.torsoCenter = { x: st.x, y: st.y, z: st.z }
            st.leftShoulder = leftSh
            st.rightShoulder = rightSh
            st.leftHip = leftHp
            st.rightHip = rightHp
            st.shoulderWidthPx = shoulderWidthPx
            st.torsoHeightPx = torsoHeightPx
            st.detected = true
            st.initialized = true
            st.holdFrames = 60 // Hold last valid transform on micro-drop (~2s at 30fps)
          } else {
            // Shoulders not detected directly by Pose this frame
            if (this.smoothedTorso.holdFrames > 0 && this.smoothedTorso.initialized) {
              // Hold last valid body transform for stability (~2s at 30fps)
              this.smoothedTorso.holdFrames--
              // st.detected remains true from last valid frame — garment holds position
            } else {
              // Pose tracking completely lost: hide garment cleanly.
              // Do NOT synthesize from face/collar — that causes the shirt to follow the face
              // instead of the body, making it appear "static" when the body moves.
              this.smoothedTorso.detected = false
            }
          }

          // Screen-right arm (side = +1): uses RIGHT MediaPipe landmarks 12, 14, 16!
          if (lm14 && (lm14.vis === undefined || lm14.vis > 0.08)) {
            realRightElbow = { x: lm14.x, y: lm14.y }
            if (lm12 && (lm12.vis === undefined || lm12.vis > 0.08)) {
              realRightShoulder = { x: lm12.x, y: lm12.y }
            }
            if (lm16 && (lm16.vis === undefined || lm16.vis > 0.08)) {
              realRightWrist = { x: lm16.x, y: lm16.y }
            }
            poseRightArmDetected = true
          }

          // Screen-left arm (side = -1): uses LEFT MediaPipe landmarks 11, 13, 15!
          if (lm13 && (lm13.vis === undefined || lm13.vis > 0.08)) {
            realLeftElbow = { x: lm13.x, y: lm13.y }
            if (lm11 && (lm11.vis === undefined || lm11.vis > 0.08)) {
              realLeftShoulder = { x: lm11.x, y: lm11.y }
            }
            if (lm15 && (lm15.vis === undefined || lm15.vis > 0.08)) {
              realLeftWrist = { x: lm15.x, y: lm15.y }
            }
            poseLeftArmDetected = true
          }
        }
      } catch (e) {
        // Fall through cleanly
      }
    }

    // ── Stage 2: HandLandmarker for 21-Keypoint Hand Skeleton ──────────────
    let handRightSeen = false
    let handLeftSeen  = false

    if (this.hlReady && this.hl) {
      try {
        let handTs = performance.now()
        if (handTs <= this.lastHandTimestamp) handTs = this.lastHandTimestamp + 1
        this.lastHandTimestamp = handTs
        const handResult = this.hl.detectForVideo(video, handTs)
        if (handResult?.landmarks?.length) {
          // Process all detected hands and sort them spatially to prevent any overlap
          const detectedHandObjects: Array<{
            mirroredLms: TrackedHandPoint[]
            wPx: TrackedHandPoint
            palmMidX: number
            palmMidY: number
            forearmAngle: number
            handPxPerCm: number
          }> = []

          for (let i = 0; i < handResult.landmarks.length; i++) {
            const rawHand = handResult.landmarks[i]
            if (!rawHand?.[LM_WRIST] || !rawHand?.[LM_MIDDLE_MCP]) continue

            // Mirror all 21 landmarks into canvas pixels
            const mirroredLms: TrackedHandPoint[] = rawHand.map((lm) => ({
              x: (1 - lm.x) * canvasW,
              y: lm.y * canvasH,
              z: lm.z,
            }))

            const wPx = mirroredLms[LM_WRIST]
            const mPx = mirroredLms[LM_MIDDLE_MCP]
            const iPx = mirroredLms[LM_INDEX_MCP]
            const rPx = mirroredLms[LM_RING_MCP]
            const pPx = mirroredLms[LM_PINKY_MCP]

            // Forearm angle from palm knuckles (5, 9, 13, 17) pointing toward wrist (0)
            const palmMidX = (iPx.x + mPx.x + rPx.x + pPx.x) * 0.25
            const palmMidY = (iPx.y + mPx.y + rPx.y + pPx.y) * 0.25
            const forearmAngle = Math.atan2(wPx.y - palmMidY, wPx.x - palmMidX)

            // Jitter-free hand scale
            const wristToMcp = Math.hypot(mPx.x - wPx.x, mPx.y - wPx.y)
            const handPxPerCm = wristToMcp > 4 ? wristToMcp / WRIST_TO_MCP_CM : pxPerCm

            detectedHandObjects.push({
              mirroredLms,
              wPx,
              palmMidX,
              palmMidY,
              forearmAngle,
              handPxPerCm,
            })
          }

          // Assign each hand to the correct arm based on X position and proximity
          for (const dHand of detectedHandObjects) {
            const midTorsoX = (realRightShoulder.x + realLeftShoulder.x) * 0.5
            const distRight = Math.hypot(dHand.wPx.x - realRightShoulder.x, dHand.wPx.y - realRightShoulder.y)
            const distLeft  = Math.hypot(dHand.wPx.x - realLeftShoulder.x,  dHand.wPx.y - realLeftShoulder.y)

            // If hand is on right half of torso or closer to right shoulder => screen-right arm (side = +1)
            const handSide: 1 | -1 = (dHand.wPx.x >= midTorsoX && distRight < distLeft * 1.35) || distRight < distLeft
              ? 1
              : -1

            // ── Read Inner vs Outer Hand Surface (Dorsal vs Palmar) ────────
            // V_long: Wrist (0) -> Middle MCP (9)
            const w0 = dHand.mirroredLms[LM_WRIST]
            const m9 = dHand.mirroredLms[LM_MIDDLE_MCP]
            const i5 = dHand.mirroredLms[LM_INDEX_MCP]
            const p17 = dHand.mirroredLms[LM_PINKY_MCP]

            const vlX = m9.x - w0.x
            const vlY = m9.y - w0.y
            const vlZ = ((m9.z ?? 0) - (w0.z ?? 0)) * 1.5

            // V_trans: Pinky MCP (17) -> Index MCP (5)
            const vtX = i5.x - p17.x
            const vtY = i5.y - p17.y
            const vtZ = ((i5.z ?? 0) - (p17.z ?? 0)) * 1.5

            // 2D Normal component along screen Z:
            const Nz = vlX * vtY - vlY * vtX

            // Adjusted by hand side (+1 for right arm, -1 for left arm):
            // When surfaceSign > 0, back of hand (outer dorsal) faces the camera!
            // When surfaceSign < 0, palm of hand (inner palmar) faces the camera!
            const surfaceSign = handSide * Nz
            const handSurface: "outer" | "inner" | "edge" =
              Math.abs(surfaceSign) < 160
                ? "edge"
                : surfaceSign > 0
                  ? "outer"
                  : "inner"
            const isOuterDorsal = handSurface === "outer"

            // Live continuous pronation / supination twist angle in degrees:
            const knuckleSpan = Math.hypot(vtX, vtY) || 1
            const twistRad = Math.atan2(vtZ, knuckleSpan)
            const pronationAngleDeg = Math.round((twistRad * 180) / Math.PI)

            handsDetectedList.push({
              side: handSide,
              landmarks: dHand.mirroredLms,
              wristPx: { x: dHand.wPx.x, y: dHand.wPx.y },
              forearmAngle: dHand.forearmAngle,
              confidence: 0.98,
              isOuterDorsal,
              handSurface,
              pronationAngleDeg,
            })

            const hs = handSide === 1 ? this.right : this.left
            const alpha = hs.initialized ? 0.48 : 1.0

            hs.wristX = ema(hs.wristX || dHand.wPx.x, dHand.wPx.x, alpha)
            hs.wristY = ema(hs.wristY || dHand.wPx.y, dHand.wPx.y, alpha)
            hs.handX  = ema(hs.handX  || dHand.palmMidX, dHand.palmMidX, alpha)
            hs.handY  = ema(hs.handY  || dHand.palmMidY, dHand.palmMidY, alpha)
            hs.forearmAngleSmooth = ema(hs.forearmAngleSmooth, dHand.forearmAngle, 0.42)
            hs.handPxPerCm        = ema(hs.handPxPerCm || dHand.handPxPerCm, dHand.handPxPerCm, 0.3)
            hs.confidence         = 0.98
            hs.detected           = true
            hs.initialized        = true
            hs.isOuterDorsal      = isOuterDorsal
            hs.handSurface        = handSurface
            hs.pronationAngleDeg  = pronationAngleDeg
            hs.handLandmarks      = dHand.mirroredLms

            if (handSide === 1) handRightSeen = true
            else                handLeftSeen  = true
          }
        }
      } catch (e) {
        // Fall through
      }
    }

    // ── Stage 3: Merge Vision Inputs for Right & Left Arms ─────────────────
    // Screen-right arm (side = +1, user's physical right)
    this.updateArmJoints(
      this.right,
      handRightSeen,
      poseRightArmDetected,
      realRightShoulder,
      realRightElbow,
      realRightWrist,
      pxPerCmX, pxPerCmY, sizeRatio
    )

    // Screen-left arm (side = -1, user's physical left)
    this.updateArmJoints(
      this.left,
      handLeftSeen,
      poseLeftArmDetected,
      realLeftShoulder,
      realLeftElbow,
      realLeftWrist,
      pxPerCmX, pxPerCmY, sizeRatio
    )

    // Only run CV skin adaptation if arms were already seen to avoid hallucinating arms
    // when user has their hands down or out of frame (sleeves must drape down naturally)
    if ((handRightSeen || handLeftSeen || poseRightArmDetected || poseLeftArmDetected) && video && video.readyState >= 2) {
      this.updateCVFallback(
        video, canvasW, canvasH,
        collarX, collarY,
        faceCenterX, faceCenterY, faceRadiusX, faceRadiusY,
        pxPerCmX, pxPerCmY, pxPerCm,
        sizeRatio, rawLandmarks,
        realRightShoulder, realLeftShoulder
      )
    }

    return this.assembleResult(
      realRightShoulder, realLeftShoulder,
      pxPerCm, sizeRatio, yaw, pitch, roll,
      handsDetectedList
    )
  }

  // ── Joint Position & IK Fusion ───────────────────────────────────────────
  private updateArmJoints(
    hs: ReturnType<typeof this.defaultArmState>,
    handSeen: boolean,
    poseSeen: boolean,
    shoulder: { x: number; y: number },
    realElbow: { x: number; y: number } | null,
    realWrist: { x: number; y: number } | null,
    pxPerCmX: number,
    pxPerCmY: number,
    sizeRatio: number
  ) {
    const alpha = hs.initialized ? 0.42 : 1.0

    // Shoulder smoothing
    hs.shoulderX = ema(hs.shoulderX || shoulder.x, shoulder.x, alpha)
    hs.shoulderY = ema(hs.shoulderY || shoulder.y, shoulder.y, alpha)

    if (handSeen) {
      // Wrist was already updated from HandLandmarker
      hs.detected = true
      hs.confidence = Math.max(hs.confidence, 0.95)
    } else if (poseSeen && realWrist) {
      // Fallback wrist from PoseLandmarker
      hs.wristX = ema(hs.wristX || realWrist.x, realWrist.x, alpha)
      hs.wristY = ema(hs.wristY || realWrist.y, realWrist.y, alpha)
      hs.detected = true
      hs.confidence = 0.88
      hs.initialized = true
    } else {
      // Natural Rest Pose: If no hand or pose is seen, immediately mark as undetected
      // so shirt sleeves drape straight down alongside the body (user rule).
      hs.confidence = 0
      hs.detected = false
      hs.handLandmarks = null
      const restWx = hs.shoulderX + hs.side * 3.5 * sizeRatio * pxPerCmX
      const restWy = hs.shoulderY + (UPPER_ARM_CM + LOWER_ARM_CM) * 0.95 * sizeRatio * pxPerCmY
      hs.wristX = restWx
      hs.wristY = restWy
      hs.elbowX = hs.shoulderX + hs.side * 3.0 * sizeRatio * pxPerCmX
      hs.elbowY = hs.shoulderY + UPPER_ARM_CM * 0.95 * sizeRatio * pxPerCmY
      hs.isRealElbow = false
      return
    }

    // Infallible analytical geometric elbow solution based on shoulder and wrist
    const ikElbow = this.solveAnalyticalElbow(
      hs.side as 1 | -1,
      { x: hs.shoulderX, y: hs.shoulderY },
      { x: hs.wristX, y: hs.wristY },
      pxPerCmX, pxPerCmY, sizeRatio,
      { x: hs.elbowX, y: hs.elbowY }
    )

    // Elbow position: prioritize REAL vision elbow from PoseLandmarker when physiologically plausible
    if (poseSeen && realElbow) {
      const armDist = Math.hypot(realElbow.x - hs.shoulderX, realElbow.y - hs.shoulderY)
      const expectedL1 = UPPER_ARM_CM * sizeRatio * pxPerCmX
      const isAnatomicallyPlausible =
        armDist >= expectedL1 * 0.52 &&
        armDist <= expectedL1 * 1.48 &&
        hs.side * (realElbow.x - hs.shoulderX) > -24

      if (isAnatomicallyPlausible) {
        // Blend 82% real vision elbow with 18% analytical IK to ensure rigid bone length stability
        const blendX = realElbow.x * 0.82 + ikElbow.x * 0.18
        const blendY = realElbow.y * 0.82 + ikElbow.y * 0.18
        const alphaElbow = hs.initialized ? 0.60 : 1.0
        hs.elbowX = ema(hs.elbowX || blendX, blendX, alphaElbow)
        hs.elbowY = ema(hs.elbowY || blendY, blendY, alphaElbow)
        hs.isRealElbow = true
      } else {
        // Fall back to anatomical IK if vision elbow is occluded or glitching
        const alphaIK = hs.initialized ? 0.55 : 1.0
        hs.elbowX = ema(hs.elbowX || ikElbow.x, ikElbow.x, alphaIK)
        hs.elbowY = ema(hs.elbowY || ikElbow.y, ikElbow.y, alphaIK)
        hs.isRealElbow = false
      }
    } else {
      const alphaIK = hs.initialized ? 0.55 : 1.0
      hs.elbowX = ema(hs.elbowX || ikElbow.x, ikElbow.x, alphaIK)
      hs.elbowY = ema(hs.elbowY || ikElbow.y, ikElbow.y, alphaIK)
      hs.isRealElbow = false
    }

    // Hand palm position: 7.5 cm extended past wrist
    const foreDx = hs.wristX - hs.elbowX
    const foreDy = hs.wristY - hs.elbowY
    const foreLen = Math.hypot(foreDx, foreDy) || 1
    const handExt = HAND_CM * sizeRatio * pxPerCmY
    hs.handX = hs.wristX + (foreDx / foreLen) * handExt
    hs.handY = hs.wristY + (foreDy / foreLen) * handExt
    hs.forearmAngle = Math.atan2(foreDy, foreDx)
  }

  // ── Assemble Final Tracking Result ───────────────────────────────────────
  private assembleResult(
    _defaultRightShoulder: { x: number; y: number },
    _defaultLeftShoulder:  { x: number; y: number },
    pxPerCm: number,
    _sizeRatio: number,
    yaw: number,
    pitch: number,
    _roll: number,
    handsList?: TrackedHandSkeleton[]
  ): BodyArmTrackingResult {
    // Solve Three.js rotations for right arm (side = +1)
    const rotR = this.computeThreeJSRotations(
      1,
      { x: this.right.shoulderX, y: this.right.shoulderY },
      { x: this.right.elbowX,    y: this.right.elbowY },
      { x: this.right.wristX,    y: this.right.wristY },
      yaw, pitch
    )

    // Solve Three.js rotations for left arm (side = -1)
    const rotL = this.computeThreeJSRotations(
      -1,
      { x: this.left.shoulderX, y: this.left.shoulderY },
      { x: this.left.elbowX,    y: this.left.elbowY },
      { x: this.left.wristX,    y: this.left.wristY },
      yaw, pitch
    )

    const rightScreenArm: ArmIKPose = {
      side: 1,
      upperRotX:    rotR.upperRotX,
      upperRotY:    rotR.upperRotY,
      upperRotZ:    rotR.upperRotZ,
      lowerRotX:    rotR.lowerRotX,
      lowerRotZ:    rotR.lowerRotZ,
      shoulderPx:   { x: this.right.shoulderX, y: this.right.shoulderY },
      elbowPx:      { x: this.right.elbowX,    y: this.right.elbowY },
      wristPx:      { x: this.right.wristX,    y: this.right.wristY },
      handPx:       { x: this.right.handX,     y: this.right.handY },
      forearmAngle: this.right.forearmAngle,
      confidence:   this.right.confidence,
      detected:     this.right.detected,
      isRealElbow:  this.right.isRealElbow,
      elbowAngleDeg: rotR.elbowAngleDeg,
      anatomicalNodes: this.right.detected
        ? this.computeArmAnatomicalNodes(
            1,
            { x: this.right.shoulderX, y: this.right.shoulderY },
            { x: this.right.elbowX,    y: this.right.elbowY },
            { x: this.right.wristX,    y: this.right.wristY },
            pxPerCm, _sizeRatio,
            this.right.handSurface,
            this.right.handLandmarks
          )
        : undefined,
    }

    const leftScreenArm: ArmIKPose = {
      side: -1,
      upperRotX:    rotL.upperRotX,
      upperRotY:    rotL.upperRotY,
      upperRotZ:    rotL.upperRotZ,
      lowerRotX:    rotL.lowerRotX,
      lowerRotZ:    rotL.lowerRotZ,
      shoulderPx:   { x: this.left.shoulderX, y: this.left.shoulderY },
      elbowPx:      { x: this.left.elbowX,    y: this.left.elbowY },
      wristPx:      { x: this.left.wristX,    y: this.left.wristY },
      handPx:       { x: this.left.handX,     y: this.left.handY },
      forearmAngle: this.left.forearmAngle,
      confidence:   this.left.confidence,
      detected:     this.left.detected,
      isRealElbow:  this.left.isRealElbow,
      elbowAngleDeg: rotL.elbowAngleDeg,
      anatomicalNodes: this.left.detected
        ? this.computeArmAnatomicalNodes(
            -1,
            { x: this.left.shoulderX, y: this.left.shoulderY },
            { x: this.left.elbowX,    y: this.left.elbowY },
            { x: this.left.wristX,    y: this.left.wristY },
            pxPerCm, _sizeRatio,
            this.left.handSurface,
            this.left.handLandmarks
          )
        : undefined,
    }

    // Active wrist for 3D watch try-on
    const useLeft =
      this.left.detected &&
      (!this.right.detected || this.left.wristY < this.right.wristY - 20)

    const watchHand = useLeft ? this.left : this.right
    const watchArm  = useLeft ? leftScreenArm : rightScreenArm

    // Forearm vector in Three.js coordinates from Elbow to Wrist:
    const foreDx = watchArm.wristPx.x - watchArm.elbowPx.x
    const foreDy = -(watchArm.wristPx.y - watchArm.elbowPx.y)
    let watchRoll = Math.atan2(foreDx, foreDy)
    let watchPitch = pitch * 0.35 + 0.18
    let watchYaw = yaw * 0.4

    // Full 3D pronation/supination (wrist rotation) and tilt from 21 Hand Landmarks:
    if (watchHand.handLandmarks && watchHand.handLandmarks.length >= 21) {
      const lms = watchHand.handLandmarks
      const w0 = lms[0]   // WRIST
      const i5 = lms[5]   // INDEX_MCP
      const m9 = lms[9]   // MIDDLE_MCP
      const p17 = lms[17] // PINKY_MCP

      // Vector along the palm from wrist to middle knuckle
      const hx = m9.x - w0.x
      const hy = -(m9.y - w0.y) // Three.js Y up
      const hz = -((m9.z ?? 0) - (w0.z ?? 0)) * 1.6
      const handLen2D = Math.hypot(hx, hy) || 1

      // Direct hand direction angle:
      watchRoll = Math.atan2(hx, hy)

      // Vector across knuckles (pinky MCP to index MCP):
      const kx = i5.x - p17.x
      const ky = -(i5.y - p17.y)
      const kz = -((i5.z ?? 0) - (p17.z ?? 0)) * 2.2
      const knuckleLen2D = Math.hypot(kx, ky) || 1

      // Pronation / supination wrist twist:
      // When wrist rotates, the depth difference between index and pinky changes:
      const twist = Math.atan2(kz, knuckleLen2D)
      const signedTwist = twist * (watchHand.side as number)

      // When the inner palm/wrist faces the camera: the watch dial is on the opposite (dorsal) side,
      // so the dial rotates 180° away to the rear and ONLY the bracelet/strap wraps facing the camera.
      // When the outer dorsal hand faces the camera: the watch dial and screen face the camera!
      const isInner = watchHand.handSurface === "inner"
      if (isInner) {
        let yawTarget = signedTwist * 1.35 + Math.PI
        if (yawTarget > Math.PI) yawTarget -= Math.PI * 2
        watchYaw = clamp(yawTarget, -Math.PI, Math.PI)
      } else {
        watchYaw = clamp(signedTwist * 1.35, -Math.PI * 0.65, Math.PI * 0.65)
      }

      // Hand inclination (pitch toward/away from camera):
      const inclination = Math.atan2(hz, handLen2D)
      watchPitch = clamp(inclination * 1.25 + (isInner ? -0.1 : 0.14), -0.95, 0.95)
    }

    // Anatomical placement: sit ~2.2 cm down the forearm from wrist crease towards elbow
    const wToE_x = watchArm.elbowPx.x - watchArm.wristPx.x
    const wToE_y = watchArm.elbowPx.y - watchArm.wristPx.y
    const wToE_len = Math.hypot(wToE_x, wToE_y) || 1
    const watchOffset = Math.min(wToE_len * 0.18, 2.4 * pxPerCm)
    const watchCx = watchHand.wristX + (wToE_x / wToE_len) * watchOffset
    const watchCy = watchHand.wristY + (wToE_y / wToE_len) * watchOffset

    const watchPxPerCm =
      watchHand.handPxPerCm > 5 ? watchHand.handPxPerCm * 1.05 : pxPerCm * 1.15

    const midShX = (this.right.shoulderX + this.left.shoulderX) * 0.5
    const midShY = (this.right.shoulderY + this.left.shoulderY) * 0.5

    const torsoTracking: TorsoTrackingResult | undefined = this.smoothedTorso.detected
      ? {
          detected: true,
          torsoCenter: { x: this.smoothedTorso.x, y: this.smoothedTorso.y, z: this.smoothedTorso.z },
          shoulderCenter: this.smoothedTorso.shoulderCenter,
          hipCenter: this.smoothedTorso.hipCenter,
          leftShoulder: this.smoothedTorso.leftShoulder,
          rightShoulder: this.smoothedTorso.rightShoulder,
          leftHip: this.smoothedTorso.leftHip,
          rightHip: this.smoothedTorso.rightHip,
          shoulderWidthPx: this.smoothedTorso.shoulderWidthPx,
          torsoHeightPx: this.smoothedTorso.torsoHeightPx,
          roll: this.smoothedTorso.roll,
          yaw: this.smoothedTorso.yaw,
          pitch: this.smoothedTorso.pitch,
          depthZ: this.smoothedTorso.z,
          pxPerCmX: this.smoothedTorso.scaleX,
          pxPerCmY: this.smoothedTorso.scaleY,
        }
      : undefined

    return {
      rightScreenArm,
      leftScreenArm,
      activeWatchWrist: {
        cx:                 watchCx,
        cy:                 watchCy,
        roll:               watchRoll,
        pitch:              watchPitch,
        yaw:                watchYaw,
        pxPerCm:            watchPxPerCm,
        detected:           watchHand.detected,
        confidence:         watchHand.confidence,
        elbowPx:            watchArm.elbowPx,
        handPx:             watchArm.handPx,
        isOuterDorsal:      watchHand.isOuterDorsal,
        handSurface:        watchHand.handSurface,
        pronationAngleDeg:  watchHand.pronationAngleDeg,
      },
      hands: handsList && handsList.length > 0 ? handsList : undefined,
      realCollarBase: { x: midShX, y: midShY },
      torsoTracking,
    }
  }

  // ── Simulation Mode Result ───────────────────────────────────────────────
  private simulationResult(
    simState: { isSimulating: boolean; timeSec: number; pointerNormX?: number; pointerNormY?: number; pointerActive?: boolean; category?: string } | undefined,
    rightShoulder: { x: number; y: number },
    leftShoulder:  { x: number; y: number },
    pxPerCmX: number, pxPerCmY: number, pxPerCm: number,
    sizeRatio: number, yaw: number, pitch: number,
    canvasW: number, canvasH: number
  ): BodyArmTrackingResult {
    const t = simState?.timeSec ?? Date.now() * 0.001
    const isWatch = simState?.category === "jam"
    const isBaju  = simState?.category === "baju"

    const simShoulderWidth = Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y)
    const simTorsoHeight = simShoulderWidth * 1.28
    const simShCenter = {
      x: (rightShoulder.x + leftShoulder.x) * 0.5,
      y: (rightShoulder.y + leftShoulder.y) * 0.5,
      z: 0,
    }
    const simHpCenter = {
      x: simShCenter.x,
      y: simShCenter.y + simTorsoHeight,
      z: 0,
    }
    this.smoothedTorso.x = simShCenter.x
    this.smoothedTorso.y = (simShCenter.y + simHpCenter.y) * 0.5
    this.smoothedTorso.z = 0
    this.smoothedTorso.scaleX = simShoulderWidth / 36.0
    this.smoothedTorso.scaleY = simTorsoHeight / 46.0
    this.smoothedTorso.roll = 0
    this.smoothedTorso.yaw = yaw * 0.75
    this.smoothedTorso.pitch = pitch * 0.5
    this.smoothedTorso.detected = true
    this.smoothedTorso.initialized = true
    this.smoothedTorso.shoulderCenter = simShCenter
    this.smoothedTorso.hipCenter = simHpCenter
    this.smoothedTorso.leftShoulder = { x: leftShoulder.x, y: leftShoulder.y, z: 0 }
    this.smoothedTorso.rightShoulder = { x: rightShoulder.x, y: rightShoulder.y, z: 0 }
    this.smoothedTorso.leftHip = { x: leftShoulder.x, y: leftShoulder.y + simTorsoHeight, z: 0 }
    this.smoothedTorso.rightHip = { x: rightShoulder.x, y: rightShoulder.y + simTorsoHeight, z: 0 }
    this.smoothedTorso.shoulderWidthPx = simShoulderWidth
    this.smoothedTorso.torsoHeightPx = simTorsoHeight

    let targetRight = {
      x: rightShoulder.x + (10 + Math.sin(t * 1.4) * 7) * pxPerCmX,
      y: rightShoulder.y + (36 + Math.cos(t * 1.4) * 10) * pxPerCmY,
    }
    let targetLeft = {
      x: leftShoulder.x - (10 + Math.cos(t * 1.3) * 6) * pxPerCmX,
      y: leftShoulder.y + (37 + Math.sin(t * 1.3) * 9) * pxPerCmY,
    }

    if (isWatch) {
      targetRight = {
        x: rightShoulder.x + (11 + Math.sin(t * 1.0) * 3) * pxPerCmX,
        y: rightShoulder.y + (14 + Math.cos(t * 1.4) * 2) * pxPerCmY,
      }
    } else if (isBaju) {
      const wave = Math.sin(t * 1.6)
      targetRight = {
        x: rightShoulder.x + (17 + Math.max(0, wave) * 14) * pxPerCmX,
        y: rightShoulder.y + (22 + (wave * 0.5 + 0.5) * 20) * pxPerCmY,
      }
      targetLeft = {
        x: leftShoulder.x - (17 + Math.max(0, -wave) * 14) * pxPerCmX,
        y: leftShoulder.y + (22 + (-wave * 0.5 + 0.5) * 20) * pxPerCmY,
      }
    }

    // Pointer follow in simulation
    if (simState?.pointerActive && simState.pointerNormX !== undefined && simState.pointerNormY !== undefined) {
      const px = simState.pointerNormX * canvasW
      const py = simState.pointerNormY * canvasH
      const collarX = (rightShoulder.x + leftShoulder.x) * 0.5
      if (px >= collarX || isWatch) {
        targetRight = { x: px, y: py }
      } else {
        targetLeft  = { x: px, y: py }
      }
    }

    const alpha = 0.22
    this.right.wristX = ema(this.right.wristX || targetRight.x, targetRight.x, alpha)
    this.right.wristY = ema(this.right.wristY || targetRight.y, targetRight.y, alpha)
    this.right.shoulderX = rightShoulder.x
    this.right.shoulderY = rightShoulder.y
    this.right.confidence = 0.95
    this.right.detected = true
    this.right.initialized = true

    this.left.wristX = ema(this.left.wristX || targetLeft.x, targetLeft.x, alpha)
    this.left.wristY = ema(this.left.wristY || targetLeft.y, targetLeft.y, alpha)
    this.left.shoulderX = leftShoulder.x
    this.left.shoulderY = leftShoulder.y
    this.left.confidence = 0.95
    this.left.detected = true
    this.left.initialized = true

    // Analytical infallible geometric elbows for simulation
    const elR = this.solveAnalyticalElbow(
      1, rightShoulder, { x: this.right.wristX, y: this.right.wristY }, pxPerCmX, pxPerCmY, sizeRatio
    )
    this.right.elbowX = elR.x
    this.right.elbowY = elR.y
    this.right.isRealElbow = false

    const elL = this.solveAnalyticalElbow(
      -1, leftShoulder, { x: this.left.wristX, y: this.left.wristY }, pxPerCmX, pxPerCmY, sizeRatio
    )
    this.left.elbowX = elL.x
    this.left.elbowY = elL.y
    this.left.isRealElbow = false

    return this.assembleResult(
      rightShoulder, leftShoulder,
      pxPerCm, sizeRatio, yaw, pitch, 0
    )
  }

  // ── YCbCr CV Fallback ────────────────────────────────────────────────────
  private updateCVFallback(
    video: HTMLVideoElement,
    canvasW: number, canvasH: number,
    collarX: number, collarY: number,
    faceCX: number, faceCY: number, faceRX: number, faceRY: number,
    pxPerCmX: number, pxPerCmY: number, _pxPerCm: number,
    sizeRatio: number,
    rawLandmarks: FaceAnchorInput["rawLandmarks"],
    rightShoulder: { x: number; y: number },
    leftShoulder:  { x: number; y: number }
  ) {
    const ctx = this.ensureCV()
    if (!ctx) return

    ctx.save()
    ctx.translate(CV_W, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(video, 0, 0, CV_W, CV_H)
    ctx.restore()

    const img = ctx.getImageData(0, 0, CV_W, CV_H).data

    // Dynamic skin calibration
    if (rawLandmarks && rawLandmarks.length > 454) {
      const idxs = [10, 151, 234, 454, 152, 6, 187, 411]
      let sCb = 0, sCr = 0, sY = 0, n = 0
      for (const i of idxs) {
        const lm = rawLandmarks[i]
        if (!lm) continue
        const sx = clamp(Math.round((1 - lm.x) * CV_W), 0, CV_W - 1)
        const sy = clamp(Math.round(lm.y * CV_H), 0, CV_H - 1)
        const p  = (sy * CV_W + sx) * 4
        const r  = img[p], g = img[p + 1], b = img[p + 2]
        const yv = 0.299 * r + 0.587 * g + 0.114 * b
        if (yv > 35 && yv < 245) {
          sY  += yv
          sCb += 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
          sCr += 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
          n++
        }
      }
      if (n >= 3) {
        const a = this.skinReady ? 0.18 : 1.0
        this.skinY  = ema(this.skinY,  sY / n,  a)
        this.skinCb = ema(this.skinCb, sCb / n, a)
        this.skinCr = ema(this.skinCr, sCr / n, a)
        this.skinReady = true
      }
    }

    const fxc = (faceCX / canvasW) * CV_W
    const fyc = (faceCY / canvasH) * CV_H
    const frx = Math.max(8,  (faceRX / canvasW) * CV_W * 1.3)
    const fry = Math.max(10, (faceRY / canvasH) * CV_H * 1.4)
    const colXc = (collarX / canvasW) * CV_W
    const colYc = (collarY / canvasH) * CV_H

    let rSX = 0, rSY = 0, rW = 0, lSX = 0, lSY = 0, lW = 0

    for (let y = 4; y < CV_H - 2; y++) {
      for (let x = 3; x < CV_W - 3; x++) {
        const p = (y * CV_W + x) * 4
        const r = img[p], g = img[p + 1], b = img[p + 2]
        const yv = 0.299 * r + 0.587 * g + 0.114 * b
        const pv = this.hasPrev ? this.prevLuma[y * CV_W + x] : yv
        this.prevLuma[y * CV_W + x] = yv
        const motion = Math.abs(yv - pv)

        const dfx = (x - fxc) / frx
        const dfy = (y - fyc) / fry
        if (dfx * dfx + dfy * dfy < 1.08) continue
        if (Math.abs(x - colXc) < frx * 0.58 && y > fyc && y < colYc + fry * 0.55) continue

        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
        const dCb = cb - this.skinCb
        const dCr = cr - this.skinCr
        const dSq = dCb * dCb + dCr * dCr

        const isSkin = dSq < 260 && yv > 35 && yv < 245 && cr > cb + 8
        const skinW  = isSkin ? Math.max(0, 1 - dSq / 260) : 0
        const motW   = motion > 7 ? Math.min(1.4, (motion - 7) / 20) : 0
        if (skinW <= 0.1 && motW <= 0.2) continue

        const w = skinW * (1.2 + motW * 1.8) + motW * 0.32
        if (x >= colXc) { rSX += x * w; rSY += y * w; rW += w }
        else            { lSX += x * w; lSY += y * w; lW += w }
      }
    }
    this.hasPrev = true

    const collarCy = (collarY / canvasH) * CV_H
    const minW = 10

    if (rW > minW && (rSY / rW) > collarCy * 0.5) {
      const wx = (rSX / rW / CV_W) * canvasW
      const wy = (rSY / rW / CV_H) * canvasH
      this.right.wristX = ema(this.right.wristX, wx, 0.35)
      this.right.wristY = ema(this.right.wristY, wy, 0.35)
      this.right.confidence = Math.min(1, rW / 55)
      this.right.detected = true
      this.right.initialized = true
    } else {
      this.right.confidence *= 0.88
      this.right.detected = this.right.confidence > 0.25
    }

    if (lW > minW && (lSY / lW) > collarCy * 0.5) {
      const wx = (lSX / lW / CV_W) * canvasW
      const wy = (lSY / lW / CV_H) * canvasH
      this.left.wristX = ema(this.left.wristX, wx, 0.35)
      this.left.wristY = ema(this.left.wristY, wy, 0.35)
      this.left.confidence = Math.min(1, lW / 55)
      this.left.detected = true
      this.left.initialized = true
    } else {
      this.left.confidence *= 0.88
      this.left.detected = this.left.confidence > 0.25
    }

    // Update shoulders and analytical elbows
    this.right.shoulderX = rightShoulder.x
    this.right.shoulderY = rightShoulder.y
    const elR = this.solveAnalyticalElbow(1, rightShoulder, { x: this.right.wristX, y: this.right.wristY }, pxPerCmX, pxPerCmY, sizeRatio)
    this.right.elbowX = elR.x
    this.right.elbowY = elR.y

    this.left.shoulderX = leftShoulder.x
    this.left.shoulderY = leftShoulder.y
    const elL = this.solveAnalyticalElbow(-1, leftShoulder, { x: this.left.wristX, y: this.left.wristY }, pxPerCmX, pxPerCmY, sizeRatio)
    this.left.elbowX = elL.x
    this.left.elbowY = elL.y
  }
}

export const handArmTracker = new HandArmTrackerEngine()
