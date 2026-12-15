/**
 * Visit the robot · data for the G1 station in ZeMA Halle 10.
 *
 * Frames (same conventions as EmAI's ZeMA web twin, coords.js / manifest.json of zema-halle10-twin-v2):
 *   W   twin world frame: metres, right-handed, +z up, floor z = 0. All positions below are W.
 *   GL  three.js frame: (x, y, z)_W -> (x, z, -y)_GL. hall-10.glb is authored in GL.
 *   CAM panorama camera "x right, y down, z forward" (OpenCV); pose: d_W = R_W_cam · d_cam, centre t_W.
 *   Equirect (3DVista): yaw 0 = image centre, + = right; pitch + = up.
 * Sources: zema-twin assets data/manifest.json (pano poses, spawn, intro, cut boxes), data/stations.json
 * (G1 station today: root (7.236, -9.833), yaw 114.9°, fitted to a hand-held video of the hall).
 */
import type { L10n } from '../../shared'

export type V3 = [number, number, number]

/** W -> GL as a plain tuple. */
export const gl = (w: V3 | [number, number]): V3 => [w[0], w.length > 2 ? (w as V3)[2] : 0, -w[1]]

/** The G1 today: root on the floor, heading 114.9° (CCW from +x_W, seen from above). */
export const ROBOT = { w: [7.236, -9.833] as [number, number], headingDeg: 114.9 }
/** G1 root faces GL +Z (= W heading -90°): rotation about GL +y = heading + 90°. */
export const ROBOT_ROT_Y = ((ROBOT.headingDeg + 90) * Math.PI) / 180

export interface Pano {
  id: string
  url: string
  t: V3
  /** R_W_cam, row-major */
  R: [V3, V3, V3]
  /** exposure gain against the baked hall texture (linear RGB) */
  gain?: V3
  label: L10n
}

/** Elevated hub panorama "Halle 10" (start of the intro). */
export const HUB: Pano = {
  id: 'media_2EDB1CA7_1E55_2AD5_41B1_9DB5C9B14916',
  url: 'media/virtual-tour/pano-hall-10-hub.jpg',
  t: [15.9475, -5.3465, 4.3248],
  R: [
    [0.914122786, 0.02065322, 0.404911072],
    [-0.405108651, 0.006314787, 0.914246741],
    [0.016325212, -0.999766757, 0.014139289],
  ],
  gain: [0.9243, 0.8993, 0.8863],
  label: { en: 'Halle 10 overview', de: 'Halle 10 Überblick' },
}

/** The capture position closest to the G1 (1.8 m): the tour's "AI inspection (VADER)" panorama (people masked). */
export const STATION_PANO: Pano = {
  id: 'media_9D15058B_1FCD_1A4E_41BC_01F37658EB07',
  url: 'media/virtual-tour/pano-g1-station.jpg',
  t: [8.1988, -8.3093, 1.4602],
  R: [
    [-0.898384365, 0.000509399, 0.439209828],
    [-0.439100381, 0.021311358, -0.898185215],
    [-0.009817693, -0.999772757, -0.018922113],
  ],
  gain: [0.7563, 0.7618, 0.767],
  label: { en: 'AI inspection (VADER) station', de: 'Station KI-Inspektion (VADER)' },
}

/** The 11 registered Halle 10 panoramas (positions only, for the locator). */
export const CAPTURES: { t: V3; label: L10n; near?: boolean; hub?: boolean }[] = [
  { t: [21.528, -9.209, 1.48], label: { en: 'HRI with speech (UR10)', de: 'MRI mit Sprache (UR10)' } },
  { t: [8.199, -8.309, 1.46], label: { en: 'AI inspection (VADER)', de: 'KI-Inspektion (VADER)' }, near: true },
  { t: [30.157, 1.746, 1.441], label: { en: 'Fuel-cell disassembly', de: 'Demontage Brennstoffzellen' } },
  { t: [15.947, -5.346, 4.325], label: { en: 'Halle 10 (overview)', de: 'Halle 10 (Überblick)' }, hub: true },
  { t: [11.389, -0.279, 1.727], label: { en: 'LLM demonstrator', de: 'LLM-Demonstrator' } },
  { t: [30.954, -3.107, 1.538], label: { en: 'HRC (RICAIP)', de: 'MRK (RICAIP)' } },
  { t: [38.061, -1.448, 1.467], label: { en: 'HRC riveting', de: 'MRK-Nietprozess' } },
  { t: [28.554, -7.068, 1.533], label: { en: 'Mei – assembly picking', de: 'Mei – Assembly-Picking' } },
  { t: [21.97, -3.004, 1.5], label: { en: 'Sensitive robotics', de: 'Sensitive Robotik' } },
  { t: [41.654, 2.657, 1.451], label: { en: 'Semi-automated station (H2)', de: 'Teilautomatisierte Station (H2)' } },
  { t: [39.707, 9.546, 1.435], label: { en: 'Pre-assembly station (H2)', de: 'Vormontagestation (H2)' } },
]

/** Extent of the reconstruction (W, manifest bounds_W), used for the top-down locator. */
export const BOUNDS = { min: [-5.5, -23.5] as [number, number], max: [50.2, 12.7] as [number, number] }

/**
 * Hall geometry that is gone today (manifest extra_meshes[0].cut_W, "hall_visual: cut"): the VADER cell and the
 * green tool cabinet. The G1 station stands there now. W boxes, z from just above the floor.
 */
export const CUT_BOXES_W: { x: [number, number]; y: [number, number]; z: [number, number] }[] = [
  { x: [3.95, 5.95], y: [-10.85, -7.1], z: [0.03, 2.7] },
  { x: [6.12, 6.84], y: [-10.2, -9.32], z: [0.03, 1.15] },
]

/** Intro (manifest.intro): hub photo, start yaw -150°, then a flight to the station via two waypoints. */
export const INTRO = {
  startYaw: -150,
  startPitch: -8,
  via: [
    [13.6, -5.9, 3.0],
    [9.9, -5.6, 2.1],
  ] as V3[],
}

export type ViewId = 'arrival' | 'station' | 'eye' | 'top' | 'photo'

export interface ViewDef {
  id: ViewId
  label: L10n
  hint: L10n
  /** 'orbit': drag orbits the robot; 'look': drag turns the head (camera stays put) */
  mode: 'orbit' | 'look'
}

/** first view after the intro (and on load without it): the closest, cleanest framing */
export const DEFAULT_VIEW: ViewId = 'station'

export const VIEWS: ViewDef[] = [
  {
    id: 'station',
    label: { en: 'At the station', de: 'An der Station' },
    hint: { en: 'Close up, from the side of the 360° photo spot', de: 'Aus der Nähe, von der Seite des 360°-Fotopunkts' },
    mode: 'orbit',
  },
  {
    id: 'arrival',
    label: { en: 'From the aisle', de: 'Vom Gang' },
    hint: { en: 'What you see as you walk up the aisle', de: 'So sehen Sie die Station vom Gang aus' },
    mode: 'orbit',
  },
  {
    id: 'eye',
    label: { en: 'Robot’s eye', de: 'Robotersicht' },
    hint: { en: 'From the head camera (D435i), looking ahead', de: 'Von der Kopfkamera (D435i) aus, Blick nach vorn' },
    mode: 'look',
  },
  {
    id: 'top',
    label: { en: 'Top view', de: 'Von oben' },
    hint: { en: 'The station in the hall as a plan: roof removed, 1 m grid', de: 'Die Station in der Halle als Plan: ohne Dach, 1-m-Raster' },
    mode: 'orbit',
  },
  {
    id: 'photo',
    label: { en: 'Photo vs 3D', de: 'Foto vs. 3D' },
    hint: { en: 'The real 360° photo over the reconstruction', de: 'Das echte 360°-Foto über der Rekonstruktion' },
    mode: 'look',
  },
]

export type Chip = 'measured' | 'illustrative' | 'spec'
export interface Hotspot {
  id: string
  /** robot link to follow, or a fixed W point */
  link?: string
  /** point in the robot's local frame (faces +Z, left = +X, metres) */
  local?: V3
  w?: V3
  /** offset in metres, in GL, added to the anchor */
  offset?: V3
  title: L10n
  text: L10n
  chips: { kind: Chip; label: L10n }[]
  /** camera view to fly to when opened */
  view?: ViewId
}

/** Specs from research/project.md (FINAL §1.1, §3.1; M1 §2, §5), usecase-*.md. Nothing beyond that. */
export const HOTSPOTS: Hotspot[] = [
  {
    id: 'camera',
    link: 'd435_link',
    offset: [0, 0.02, 0],
    title: { en: 'Head camera · RealSense D435i', de: 'Kopfkamera · RealSense D435i' },
    text: {
      en: 'The depth camera in the head is the robot’s main eye. In the UC-01 sheet-metal recordings it delivered the stream the model learns from: 640 × 480 pixels at 15 frames per second.',
      de: 'Die Tiefenkamera im Kopf ist das Hauptauge des Roboters. In den UC-01-Blechaufnahmen lieferte sie den Bildstrom, aus dem das Modell lernt: 640 × 480 Pixel, 15 Bilder pro Sekunde.',
    },
    chips: [{ kind: 'spec', label: { en: 'spec · recordings', de: 'Spezifikation · Aufnahmen' } }],
    view: 'eye',
  },
  {
    id: 'lidar',
    link: 'mid360_link',
    offset: [0, 0.17, 0],
    title: { en: 'LiDAR · Livox MID-360', de: 'LiDAR · Livox MID-360' },
    text: {
      en: 'A laser scanner in the head measures the space around the robot. The head also carries a 4-microphone array.',
      de: 'Ein Laserscanner im Kopf vermisst den Raum um den Roboter. Im Kopf sitzt außerdem ein Array aus vier Mikrofonen.',
    },
    chips: [{ kind: 'spec', label: { en: 'spec', de: 'Spezifikation' } }],
  },
  {
    id: 'hands',
    link: 'right_hand_palm_link',
    offset: [0, -0.02, 0],
    title: { en: 'Two Dex3-1 hands', de: 'Zwei Dex3-1-Hände' },
    text: {
      en: 'Three fingers and 7 joints per hand (thumb 3, index 2, middle 2), up to 500\u00a0g payload each. 33 pressure sensors per hand (10\u00a0g to 2,500\u00a0g, 1,000\u00a0Hz) deliver values at ZeMA, but are not yet calibrated or part of the model’s input.',
      de: 'Drei Finger und 7 Gelenke pro Hand (Daumen 3, Zeige- 2, Mittelfinger 2), bis 500\u00a0g Traglast je Hand. 33 Drucksensoren pro Hand (10\u00a0g bis 2.500\u00a0g, 1.000\u00a0Hz) liefern im ZeMA Werte, sind aber noch nicht kalibriert und noch kein Eingang des Modells.',
    },
    chips: [
      { kind: 'spec', label: { en: 'spec', de: 'Spezifikation' } },
      { kind: 'spec', label: { en: 'tactile: not in the model yet', de: 'Taktil: noch nicht im Modell' } },
    ],
  },
  {
    id: 'body',
    link: 'torso_link',
    offset: [0, 0.05, 0.12],
    title: { en: 'Unitree G1 EDU 4 · 43 joints', de: 'Unitree G1 EDU 4 · 43 Gelenke' },
    text: {
      en: '1.3\u00a0m tall, 43 joints: 29 in the body, 7 in each hand. For grasping the legs stay put and Unitree’s balance controller keeps the robot upright; the learned model moves 28 joints, both arms and both hands.',
      de: '1,3\u00a0m groß, 43 Gelenke: 29 im Körper, 7 in jeder Hand. Beim Greifen bleiben die Beine stehen und Unitrees Balance-Regler hält den Roboter aufrecht; das gelernte Modell bewegt 28 Gelenke, beide Arme und beide Hände.',
    },
    chips: [{ kind: 'spec', label: { en: 'spec', de: 'Spezifikation' } }],
    view: 'station',
  },
  {
    id: 'station',
    local: [0.62, 1.95, -0.58],
    title: { en: 'The station today', de: 'Die Station heute' },
    text: {
      en: 'Gantry with safety harness, a yellow mat, four posts with red belts. The panoramas predate the robot, so this station was modelled in addition from a hand-held video of the hall; its shapes here are simplified.',
      de: 'Portal mit Sicherheitsgeschirr, gelbe Matte, vier Pfosten mit roten Gurtbändern. Die Panoramen sind älter als der Roboter, deshalb wurde die Station nach einem Handvideo der Halle ergänzend modelliert; die Formen sind hier vereinfacht.',
    },
    chips: [{ kind: 'illustrative', label: { en: 'modelled in addition · illustrative', de: 'ergänzend modelliert · illustrativ' } }],
    view: 'arrival',
  },
  {
    id: 'pano',
    w: [8.1988, -8.3093, 1.4602],
    offset: [0, 0.18, 0],
    title: { en: 'The 360° camera stood here', de: 'Hier stand die 360°-Kamera' },
    text: {
      en: 'One of the 11 tour panoramas EmAI registered in the hall: position and direction recovered to about ±0.2\u00a0m. Step in and slide between the real photo and the reconstruction.',
      de: 'Eines der 11 Rundgang-Panoramen, die EmAI in der Halle verortet hat: Position und Blickrichtung auf etwa ±0,2\u00a0m bestimmt. Treten Sie ein und schieben Sie zwischen echtem Foto und Rekonstruktion.',
    },
    chips: [{ kind: 'measured', label: { en: 'pose ±0.2\u00a0m · measured', de: 'Pose ±0,2\u00a0m · gemessen' } }],
    view: 'photo',
  },
]
