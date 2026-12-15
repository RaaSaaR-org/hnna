/**
 * Shared 3D module: the REAL Unitree G1 + Dex3 hands.
 *   import { createRobotScene, POSES, dex3Grip, PoseTimeline, SHOTS } from '../../shared/three'
 * See ARCHITECTURE.md for the full API.
 */
export * as THREE from 'three'
export { createRobotScene, hasWebGL2, type RobotScene, type RobotSceneOptions, type TickFn } from './scene'
export { G1, type Look, type RigJoint, type RobotLoadOptions } from './robot'
export {
  POSES, dex3Grip, mirrorPose, pickSide, mergePoses, armJoints, handJoints, legJoints,
  ARM_JOINTS, HAND_JOINTS, LEG_JOINTS, WAIST_JOINTS, type Pose, type PoseName, type Side,
} from './poses'
export { PoseTimeline, blendPoses, animatePose, ease, type PoseKey, type EaseName, type EaseFn } from './timeline'
export { EPISODES, loadEpisode, frameAt, jointAt, applyEpisode, handClosure, EpisodePlayer, type Episode } from './episode'
export { CameraRig, SHOTS, lerpShot, type Shot } from './camera'
export { createStage, line, ring, radialTexture, type Stage, type StageKind, type StageOptions } from './stage'
export { createPost, type Post, type PostOptions } from './post'
export { createTrail, createLidarPulse, createCameraFrustum, createLabel, createGhostPath } from './fx'
export { createLookUniforms, createShellMaterial, createHologramMaterial, createEdgeMaterial, glowMaterial } from './materials'
export { mountLoader, type Loader } from './loader'
