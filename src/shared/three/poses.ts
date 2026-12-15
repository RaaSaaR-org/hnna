/**
 * Named poses for the real G1 + Dex3. Values in radians, keyed by URDF joint name.
 * MEASURED poses are copied from real recordings (NVIDIA AppleToPlate ep 0, ZeMA sheet-metal ep 236);
 * the rest are hand-tuned within URDF limits and should be labelled "illustrative" on the page.
 */
export type Pose = Record<string, number>
export type Side = 'left' | 'right'

/**
 * G1 joint conventions (verified visually in dev/robot-lab.html):
 *  - elbow 0 = forearm horizontal forward (90° bent); +1.5 ≈ arm straight down; negative = forearm up.
 *  - shoulder_pitch negative = arm forward/up; shoulder_roll + (left) / − (right) = arm out to the side.
 *  - shoulder_yaw rotates the forearm direction around the upper arm (wave: roll −1.35, yaw −1.5, elbow 0 on the right).
 *  - hip_pitch negative + knee positive + ankle_pitch negative (sum ≈ 0) = knees forward, torso upright.
 *  - root (pelvis) is fixed upright: legs never tilt the torso.
 */
export const LEG_JOINTS = ['hip_pitch', 'hip_roll', 'hip_yaw', 'knee', 'ankle_pitch', 'ankle_roll'] as const
export const ARM_JOINTS = ['shoulder_pitch', 'shoulder_roll', 'shoulder_yaw', 'elbow', 'wrist_roll', 'wrist_pitch', 'wrist_yaw'] as const
export const HAND_JOINTS = ['thumb_0', 'thumb_1', 'thumb_2', 'index_0', 'index_1', 'middle_0', 'middle_1'] as const
export const WAIST_JOINTS = ['waist_yaw_joint', 'waist_roll_joint', 'waist_pitch_joint'] as const

export const armJoints = (side: Side) => ARM_JOINTS.map((j) => `${side}_${j}_joint`)
export const handJoints = (side: Side) => HAND_JOINTS.map((j) => `${side}_hand_${j}_joint`)
export const legJoints = (side: Side) => LEG_JOINTS.map((j) => `${side}_${j}_joint`)

/**
 * Dex3-1 grip. g: 0 open … 1 closed. Mirrored signs handled (left fingers close negative, right positive).
 * g = 1 reproduces the measured right-hand power grasp of ZeMA sheet-metal ep 236 (t ≈ 15 s).
 * opts.pinch = true: tip pinch, thumb pad against index pad, middle half curled. At g = thumb = 1 the pads
 * close to a ≈ 1 mm gap (both hands; 1–2 mm on the standard mesh), and the gap opens with lower values
 * (0.75 → 41 mm, 0.5 → 82 mm). For thin parts / stickers. thumbRotate overrides the thumb rotation.
 */
export function dex3Grip(side: Side, g: number, thumb = g, opts: { pinch?: boolean; thumbRotate?: number } = {}): Pose {
  const s = side === 'left' ? -1 : 1
  const p = `${side}_hand_`
  if (opts.pinch) {
    // pose found with a headless search over the thumb/index ranges (see scripts/measure-grips.mjs pinch)
    return {
      [p + 'index_0_joint']: s * 0.3 * g,
      [p + 'index_1_joint']: s * 1.65 * g,
      [p + 'middle_0_joint']: s * 0.35 * g,
      [p + 'middle_1_joint']: s * 0.5 * g,
      [p + 'thumb_0_joint']: (opts.thumbRotate ?? -0.2) * thumb,
      [p + 'thumb_1_joint']: -s * 0.85 * thumb,
      [p + 'thumb_2_joint']: -s * 0.51 * thumb,
    }
  }
  return {
    [p + 'index_0_joint']: s * 0.9 * g,
    [p + 'index_1_joint']: s * 1.34 * g,
    [p + 'middle_0_joint']: s * 0.75 * g,
    [p + 'middle_1_joint']: s * 1.2 * g,
    [p + 'thumb_0_joint']: (opts.thumbRotate ?? 0.25) * thumb,
    [p + 'thumb_1_joint']: -s * 0.6 * thumb,
    [p + 'thumb_2_joint']: -s * 1.19 * thumb,
  }
}

/**
 * Mirror a pose left <-> right (sagittal plane). Pitch joints (axis y) keep their sign,
 * roll/yaw (x/z) and all z-axis finger joints flip; thumb_0 (axis y) keeps its sign.
 */
export function mirrorPose(pose: Pose): Pose {
  const o: Pose = {}
  for (const [k, v] of Object.entries(pose)) {
    const name = k.startsWith('left_') ? 'right_' + k.slice(5) : k.startsWith('right_') ? 'left_' + k.slice(6) : k
    const keep = /_pitch_joint$|_knee_joint$|_elbow_joint$|thumb_0_joint$/.test(k)
    o[name] = keep ? v : -v
  }
  return o
}

/** Only the joints of one side (e.g. to blend just the working arm). */
export function pickSide(pose: Pose, side: Side): Pose {
  return Object.fromEntries(Object.entries(pose).filter(([k]) => k.startsWith(side + '_')))
}
export const mergePoses = (...poses: Pose[]): Pose => Object.assign({}, ...poses)

// ───────── measured: NVIDIA GR00T-N1.7-AppleToPlate ep 0 (sim-teleop, CC BY 4.0), left hand ─────────
const LEGS_STAND: Pose = {
  left_hip_pitch_joint: -0.579, left_hip_roll_joint: 0.088, left_hip_yaw_joint: 0.048, left_knee_joint: 1.005, left_ankle_pitch_joint: -0.414, left_ankle_roll_joint: 0.009,
  right_hip_pitch_joint: -0.439, right_hip_roll_joint: -0.139, right_hip_yaw_joint: -0.027, right_knee_joint: 1.022, right_ankle_pitch_joint: -0.483, right_ankle_roll_joint: 0.107,
}
/** Symmetric, slightly softer stance (illustrative) – looks calmer for hero shots. */
const LEGS_HERO: Pose = {
  left_hip_pitch_joint: -0.32, left_hip_roll_joint: 0.06, left_hip_yaw_joint: 0, left_knee_joint: 0.62, left_ankle_pitch_joint: -0.3, left_ankle_roll_joint: -0.06,
  right_hip_pitch_joint: -0.32, right_hip_roll_joint: -0.06, right_hip_yaw_joint: 0, right_knee_joint: 0.62, right_ankle_pitch_joint: -0.3, right_ankle_roll_joint: 0.06,
}
const WAIST_ZERO: Pose = { waist_yaw_joint: 0, waist_roll_joint: 0, waist_pitch_joint: 0 }
const RIGHT_IDLE: Pose = {
  right_shoulder_pitch_joint: -0.753, right_shoulder_roll_joint: -0.593, right_shoulder_yaw_joint: 0.154, right_elbow_joint: 1.139,
  right_wrist_roll_joint: -0.373, right_wrist_pitch_joint: 0.056, right_wrist_yaw_joint: -0.105,
}
const OPEN = { ...dex3Grip('left', 0.05), ...dex3Grip('right', 0.05) }

export const POSES = {
  /** Arms hanging relaxed, hands open (illustrative). */
  stand: {
    ...LEGS_HERO, ...WAIST_ZERO, ...OPEN,
    left_shoulder_pitch_joint: 0.15, left_shoulder_roll_joint: 0.12, left_shoulder_yaw_joint: 0, left_elbow_joint: 1.25,
    left_wrist_roll_joint: 0, left_wrist_pitch_joint: 0, left_wrist_yaw_joint: 0,
    right_shoulder_pitch_joint: 0.15, right_shoulder_roll_joint: -0.12, right_shoulder_yaw_joint: 0, right_elbow_joint: 1.25,
    right_wrist_roll_joint: 0, right_wrist_pitch_joint: 0, right_wrist_yaw_joint: 0,
  } as Pose,
  /** Forearms raised, ready to work (illustrative, symmetric). */
  ready: {
    ...LEGS_HERO, ...WAIST_ZERO, ...OPEN,
    left_shoulder_pitch_joint: -0.25, left_shoulder_roll_joint: 0.2, left_shoulder_yaw_joint: -0.1, left_elbow_joint: 0.3,
    left_wrist_roll_joint: 0, left_wrist_pitch_joint: 0, left_wrist_yaw_joint: 0,
    right_shoulder_pitch_joint: -0.25, right_shoulder_roll_joint: -0.2, right_shoulder_yaw_joint: 0.1, right_elbow_joint: 0.3,
    right_wrist_roll_joint: 0, right_wrist_pitch_joint: 0, right_wrist_yaw_joint: 0,
  } as Pose,
  /** MEASURED: AppleToPlate ep 0, t = 0 s (start). */
  appleStart: {
    ...LEGS_STAND, waist_yaw_joint: -0.123, waist_roll_joint: 0.005, waist_pitch_joint: -0.016, ...RIGHT_IDLE,
    left_shoulder_pitch_joint: -0.391, left_shoulder_roll_joint: 0.818, left_shoulder_yaw_joint: 0.613, left_elbow_joint: 1.002,
    left_wrist_roll_joint: -0.294, left_wrist_pitch_joint: -0.674, left_wrist_yaw_joint: -0.207,
    left_hand_thumb_0_joint: 0.08, left_hand_thumb_1_joint: 0.07, left_hand_thumb_2_joint: 0.069, left_hand_middle_0_joint: -0.062,
    left_hand_middle_1_joint: -0.056, left_hand_index_0_joint: -0.059, left_hand_index_1_joint: -0.06,
  } as Pose,
  /** MEASURED: AppleToPlate ep 0, t = 4 s (reach, pre-grasp). */
  appleReach: {
    ...LEGS_STAND, waist_yaw_joint: -0.122, waist_roll_joint: 0.007, waist_pitch_joint: -0.014, ...RIGHT_IDLE,
    left_shoulder_pitch_joint: -0.328, left_shoulder_roll_joint: 0.599, left_shoulder_yaw_joint: 0.078, left_elbow_joint: 0.457,
    left_wrist_roll_joint: -0.164, left_wrist_pitch_joint: -0.101, left_wrist_yaw_joint: -0.63,
    left_hand_thumb_0_joint: 0.08, left_hand_thumb_1_joint: 0.069, left_hand_thumb_2_joint: 0.067, left_hand_middle_0_joint: -0.063,
    left_hand_middle_1_joint: -0.056, left_hand_index_0_joint: -0.06, left_hand_index_1_joint: -0.06,
  } as Pose,
  /** MEASURED: AppleToPlate ep 0, t = 6.6 s (fingers closed on the apple). */
  appleGrasp: {
    ...LEGS_STAND, waist_yaw_joint: -0.12, waist_roll_joint: 0.01, waist_pitch_joint: -0.014, ...RIGHT_IDLE,
    left_shoulder_pitch_joint: -0.382, left_shoulder_roll_joint: 0.529, left_shoulder_yaw_joint: -0.143, left_elbow_joint: 0.399,
    left_wrist_roll_joint: 0.14, left_wrist_pitch_joint: -0.314, left_wrist_yaw_joint: -0.526,
    left_hand_thumb_0_joint: 0.077, left_hand_thumb_1_joint: 0.223, left_hand_thumb_2_joint: 0.43, left_hand_middle_0_joint: -0.476,
    left_hand_middle_1_joint: -0.53, left_hand_index_0_joint: -0.624, left_hand_index_1_joint: -0.61,
  } as Pose,
  /** MEASURED: AppleToPlate ep 0, t = 9 s (carry). */
  appleCarry: {
    ...LEGS_STAND, waist_yaw_joint: -0.121, waist_roll_joint: 0.011, waist_pitch_joint: -0.014, ...RIGHT_IDLE,
    left_shoulder_pitch_joint: -0.612, left_shoulder_roll_joint: 0.35, left_shoulder_yaw_joint: -0.258, left_elbow_joint: 0.358,
    left_wrist_roll_joint: 0.27, left_wrist_pitch_joint: -0.164, left_wrist_yaw_joint: -0.323,
    left_hand_thumb_0_joint: 0.077, left_hand_thumb_1_joint: 0.226, left_hand_thumb_2_joint: 0.447, left_hand_middle_0_joint: -0.752,
    left_hand_middle_1_joint: -0.857, left_hand_index_0_joint: -0.649, left_hand_index_1_joint: -0.68,
  } as Pose,
  /** MEASURED: AppleToPlate ep 0, t = 10.4 s (release over the plate). */
  appleRelease: {
    ...LEGS_STAND, waist_yaw_joint: -0.12, waist_roll_joint: 0.015, waist_pitch_joint: -0.015, ...RIGHT_IDLE,
    left_shoulder_pitch_joint: -0.679, left_shoulder_roll_joint: 0.243, left_shoulder_yaw_joint: -0.585, left_elbow_joint: 0.515,
    left_wrist_roll_joint: 0.292, left_wrist_pitch_joint: -0.301, left_wrist_yaw_joint: -0.241,
    left_hand_thumb_0_joint: 0.077, left_hand_thumb_1_joint: 0.211, left_hand_thumb_2_joint: 0.382, left_hand_middle_0_joint: -0.676,
    left_hand_middle_1_joint: -0.768, left_hand_index_0_joint: -0.552, left_hand_index_1_joint: -0.563,
  } as Pose,
  /** MEASURED: ZeMA sheet-metal ep 236, t = 5 s (right arm reaching down to the plate edge). Upper body only. */
  sheetReach: {
    waist_yaw_joint: 0.039, waist_roll_joint: 0.005, waist_pitch_joint: -0.038,
    right_shoulder_pitch_joint: 0.117, right_shoulder_roll_joint: -0.557, right_shoulder_yaw_joint: 0.147, right_elbow_joint: -0.122,
    right_wrist_roll_joint: 1.494, right_wrist_pitch_joint: 0.679, right_wrist_yaw_joint: -0.132,
    ...dex3Grip('right', 0.05),
  } as Pose,
  /** MEASURED: ZeMA sheet-metal ep 236, t = 15 s (plate gripped and lifted). Upper body only. */
  sheetLift: {
    waist_yaw_joint: 0.039, waist_roll_joint: 0.003, waist_pitch_joint: -0.031,
    right_shoulder_pitch_joint: -1.255, right_shoulder_roll_joint: -0.383, right_shoulder_yaw_joint: 0.361, right_elbow_joint: 0.827,
    right_wrist_roll_joint: 0.75, right_wrist_pitch_joint: 0.425, right_wrist_yaw_joint: -0.205,
    right_hand_thumb_0_joint: 0.291, right_hand_thumb_1_joint: -0.613, right_hand_thumb_2_joint: -1.188, right_hand_index_0_joint: 0.881,
    right_hand_index_1_joint: 1.343, right_hand_middle_0_joint: 0.623, right_hand_middle_1_joint: 1.201,
  } as Pose,
  /** Friendly wave with the right hand (illustrative) – for intros / CTAs. */
  wave: {
    ...LEGS_HERO, ...WAIST_ZERO, ...OPEN,
    left_shoulder_pitch_joint: 0.15, left_shoulder_roll_joint: 0.12, left_shoulder_yaw_joint: 0, left_elbow_joint: 1.25,
    left_wrist_roll_joint: 0, left_wrist_pitch_joint: 0, left_wrist_yaw_joint: 0,
    right_shoulder_pitch_joint: 0, right_shoulder_roll_joint: -1.35, right_shoulder_yaw_joint: -1.5, right_elbow_joint: 0,
    right_wrist_roll_joint: 0, right_wrist_pitch_joint: 0, right_wrist_yaw_joint: 0,
  } as Pose,
} satisfies Record<string, Pose>

export type PoseName = keyof typeof POSES
