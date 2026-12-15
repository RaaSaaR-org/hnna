/**
 * UC-01 page data. Every number here comes from research/usecase-thyssenkrupp-sheet-metal.md
 * (audit 2026-09-14, Run A 2026-09-14, HNNA interim report 25.09.2026) and research/update-2026-12.md
 * (30 of 44 occluded, wrist cameras Nov 2026). No invented values.
 */
import type { Shot } from '../../shared/three'
import type { L10n } from '../../shared'

/** Scene geometry (metres, robot at origin facing +Z, right hand at -X). Calibrated against ep 236. */
export const CELL = {
  tableY: 0.763,
  tableFront: 0.1,
  tableDepth: 0.72,
  tableWidth: 1.25,
  // the near wall stays at z 0.38: the recorded hand releases the plates at palm z ≈ 0.405, so a crate further
  // away would have the carried plate pass through its near wall (checked 09.12.2026)
  crate: { x: -0.03, z: 0.58, w: 0.6, d: 0.4, h: 0.22 },
}

/** Beats of episode 236 (two plates into the crate), read off the measured hand closure + palm trajectory. */
export interface Beat {
  t: number
  id: string
  title: L10n
  text: L10n
  shot: keyof typeof CAMS
}
export const BEATS: Beat[] = [
  { t: 0, id: 'idle', shot: 'intro', title: { en: 'Home pose', de: 'Ausgangspose' }, text: { en: 'Head camera looks down at the table. Two real thyssenkrupp stampings, one gray KLT crate.', de: 'Die Kopfkamera blickt auf den Tisch. Zwei echte thyssenkrupp-Pressteile, eine graue KLT-Kiste.' } },
  { t: 3, id: 'perceive', shot: 'shoulder', title: { en: 'Perceive', de: 'Wahrnehmen' }, text: { en: 'One RGB camera, 640×480 at 15 fps. Plus one sentence of plain language. That is all a VLA gets.', de: 'Eine RGB-Kamera, 640×480 bei 15 fps. Dazu ein Satz Klartext. Mehr bekommt ein VLA nicht.' } },
  { t: 8.5, id: 'approach', shot: 'side', title: { en: 'Approach', de: 'Annähern' }, text: { en: 'The right arm reaches for the edge of the panel nearest the robot.', de: 'Der rechte Arm greift zur Kante des nächstliegenden Blechs.' } },
  { t: 10.8, id: 'pinch', shot: 'macro', title: { en: 'Edge pinch', de: 'Kantengriff' }, text: { en: 'Thumb against index and middle finger, flat on the sheet edge. The closure trace steps up.', de: 'Daumen gegen Zeige- und Mittelfinger, flach an der Blechkante. Die Schließkurve springt hoch.' } },
  { t: 12.2, id: 'lift', shot: 'crane', title: { en: 'Lift + tilt', de: 'Anheben + kippen' }, text: { en: 'The panel comes up and tilts toward the camera while the wrist rotates.', de: 'Das Blech kommt hoch und kippt zur Kamera, das Handgelenk dreht.' } },
  { t: 14.4, id: 'transport', shot: 'crane', title: { en: 'Transport', de: 'Transport' }, text: { en: 'The arm swings the panel over the crate rim.', de: 'Der Arm schwenkt das Blech über den Kistenrand.' } },
  { t: 16.3, id: 'release', shot: 'top', title: { en: 'Release', de: 'Ablegen' }, text: { en: 'The hand opens and the panel drops in. In 30 of 44 audited episodes the head camera missed this moment: the reason for the wrist cameras.', de: 'Die Hand öffnet, das Blech fällt hinein. In 30 von 44 geprüften Episoden verpasste die Kopfkamera diesen Moment: der Grund für die Handgelenkkameras.' } },
  { t: 17.6, id: 'retract', shot: 'hero', title: { en: 'Retract', de: 'Zurückziehen' }, text: { en: 'Back to home. Plate 1 of 2 is in the crate.', de: 'Zurück in die Ausgangspose. Blech 1 von 2 liegt in der Kiste.' } },
  { t: 23.4, id: 'reposition', shot: 'shoulder', title: { en: 'Reposition', de: 'Nachschieben' }, text: { en: 'The left hand slides the second plate toward the right hand.', de: 'Die linke Hand schiebt das zweite Blech zur rechten Hand.' } },
  { t: 30.6, id: 'pinch2', shot: 'macro', title: { en: 'Pinch · plate 2', de: 'Griff · Blech 2' }, text: { en: 'Second grasp cycle. Slower closure, same edge grip.', de: 'Zweiter Greifzyklus. Langsameres Schließen, gleicher Kantengriff.' } },
  { t: 34.8, id: 'lift2', shot: 'crane', title: { en: 'Lift + transport', de: 'Anheben + Transport' }, text: { en: 'Up, over the rim, into the crate.', de: 'Hoch, über den Rand, in die Kiste.' } },
  { t: 38.2, id: 'release2', shot: 'top', title: { en: 'Release · 2 of 2', de: 'Ablegen · 2 von 2' }, text: { en: 'Both plates placed. Protocol C: two grasp cycles, 1.55× longer than protocol A.', de: 'Beide Bleche abgelegt. Protokoll C: zwei Greifzyklen, 1,55× länger als Protokoll A.' } },
  { t: 39.8, id: 'home', shot: 'wide', title: { en: 'Teleoperated demo, 1 of 250', de: 'Teleoperierte Demo, 1 von 250' }, text: { en: 'Recorded at ZeMA Saarbrücken. A human steered, the robot recorded every joint. Next, the model steers: the test on the real G1.', de: 'Aufgenommen im ZeMA Saarbrücken. Ein Mensch steuerte, der Roboter zeichnete jedes Gelenk auf. Als Nächstes steuert das Modell: der Test am echten G1.' } },
]

export function beatAt(t: number) {
  let i = 0
  for (let k = 0; k < BEATS.length; k++) if (BEATS[k].t <= t) i = k
  return i
}

/** Camera shots around the cell. */
export const CAMS = {
  cold: { position: [0.75, 2.05, 1.9], target: [-0.06, 0.9, 0.2], fov: 30 },
  /**
   * Hero intro (headline on screen): robot, both plates, crate and table in one calm 3/4 view from the robot's
   * right, low enough that the crate does not cover the plates (the old cold open looked across the crate and
   * its near wall hid them). Framed right of the headline column so the lead text never sits on the white
   * robot. Drifts slowly (lab.ts).
   */
  intro: { position: [-2.0, 1.72, 0.6], target: [-0.03, 0.93, 0.15], fov: 32 },
  /** hero intro on portrait phones: robot and crate in the free upper half, above the headline and lead text */
  introPortrait: { position: [-1.7, 2.0, 1.7], target: [0.0, 0.4, 0.25], fov: 50 },
  /** cold open on portrait phones: pulled back so the robot, table and crate read instead of a shoulder macro */
  coldPortrait: { position: [1.1, 2.4, 2.9], target: [-0.05, 0.95, 0.3], fov: 44 },
  hero: { position: [-1.55, 1.55, 1.15], target: [0.0, 0.92, 0.28], fov: 32 },
  /** "How it works" step 01: the intro line of sight, pulled back for the near-square How frame (robot, both plates and the whole crate; the hero view looked across the crate wall, which hid the plates) */
  start: { position: [-2.1, 2.1, 0.62], target: [-0.02, 0.86, 0.22], fov: 33 },
  shoulder: { position: [-0.55, 1.85, -0.35], target: [-0.05, 0.78, 0.42], fov: 42 },
  /** "How it works" step 02: the head-camera cone in profile, from the head down to the table (from inside the cone it never read as one) */
  cone: { position: [-1.85, 1.38, 0.18], target: [-0.05, 0.98, 0.4], fov: 38 },
  side: { position: [-1.25, 1.08, 0.3], target: [-0.12, 0.88, 0.28], fov: 30 },
  // the grip, as a mid shot from the robot's right side looking down onto the plate edge (the cinema grip beats use
  // the same line of sight). The old front-right close-up filled the frame with mesh facets and ran the plate into
  // the crate wall (was [-0.938, 1.144, 0.457] → [-0.14, 0.84, 0.21], fov 24)
  macro: { position: [-1.12, 1.32, 0.27], target: [-0.14, 0.86, 0.24], fov: 30 },
  crane: { position: [-1.4, 1.75, 0.15], target: [-0.08, 0.98, 0.38], fov: 34 },
  top: { position: [-0.04, 2.25, 0.86], target: [-0.04, 0.78, 0.62], fov: 38 },
  /** the lab's Top button: 0.22–0.26 m further toward the robot, so hands and plates sit mid-frame and the crate in
   *  the lower half (CAMS.top, kept for the release beats and How step 07, centred the empty crate under the HUD) */
  topLab: { position: [-0.04, 2.35, 0.66], target: [-0.04, 0.8, 0.4], fov: 42 },
  front: { position: [0.45, 1.5, 2.4], target: [0, 0.95, 0.2], fov: 30 },
  wide: { position: [-2.1, 1.8, 1.9], target: [0, 0.85, 0.3], fov: 30 },
  orbit: { position: [-1.7, 1.55, 1.3], target: [-0.02, 0.9, 0.35], fov: 32 },
} satisfies Record<string, Shot>

/**
 * Portrait canvases: the shots were framed for landscape, where a vertical fov of 30° still spans ~50° across.
 * On a 390×844 phone the same shot is a ~14° keyhole. Widen the vertical fov so the horizontal span matches the
 * shot at `ref` aspect, capped so close-ups do not turn into fisheye.
 */
export function fitShot(shot: Shot, aspect: number, ref = 0.85, maxFov = 64): Shot {
  if (!(aspect > 0) || aspect >= ref) return shot
  const v = ((shot.fov ?? 35) * Math.PI) / 180
  const fov = Math.min(maxFov, (2 * Math.atan((Math.tan(v / 2) * ref) / aspect) * 180) / Math.PI)
  return { ...shot, fov }
}

/** Dataset audit (corrected 2026-09-14). */
export const DATASET = {
  raw: { episodes: 250, frames: 105443 },
  dead: { from: 200, to: 234 }, // 35 episodes, robot still, right-hand range 0.0000
  protocolC: { from: 235, to: 249 }, // 15 episodes, both plates placed
  clean: { episodes: 200, frames: 86214, minutes: 95.8 },
  usable: { episodes: 215, frames: 96441, minutes: 107.2 },
}

export function protocolOf(ep: number): { key: 'A1' | 'A2' | 'dead' | 'C'; label: L10n } {
  if (ep <= 119) return { key: 'A1', label: { en: 'Protocol A1 · 2 plates at start, 1 placed', de: 'Protokoll A1 · 2 Bleche, 1 abgelegt' } }
  if (ep <= 199) return { key: 'A2', label: { en: 'Protocol A2 · 1 plate at start, 1 placed', de: 'Protokoll A2 · 1 Blech, 1 abgelegt' } }
  if (ep <= 234) return { key: 'dead', label: { en: 'Dead block · robot physically still', de: 'Toter Block · Roboter steht still' } }
  return { key: 'C', label: { en: 'Protocol C · both plates placed', de: 'Protokoll C · beide Bleche abgelegt' } }
}

/** Apple benchmark (simulation, calibrated scene v16 vs s01), HNNA interim report. */
export const APPLE = {
  v16: { ref: 87, own: 62 },
  s01: { ref: 56, own: 21 },
}

/**
 * Visual audit of the first sheet-metal dataset (robot-dataset-audit skill, 12.–14.09.2026): 44 of 250 episodes
 * reviewed frame by frame. `occ` = tagged "occlusion" (the crate's near wall hides the interior, so the release is
 * never visible): 30 of 44. `dead` = robot standing still (dead block 200–234). Source: dataset-analysis/
 * g1-metal-plates-into-box/visual_review.json. Tile order = media/uc01/audit-44.jpg (11 × 4, by episode index).
 */
export const AUDIT44: { ep: number; occ: boolean; dead: boolean }[] = (
  [
    [0, 1], [1, 1], [2, 1], [3, 1], [9, 1], [12, 1], [21, 1], [29, 1], [34, 1], [41, 1], [46, 1],
    [53, 1], [58, 1], [66, 1], [70, 1], [79, 1], [82, 0], [90, 1], [95, 1], [100, 1], [110, 1], [118, 1],
    [121, 1], [129, 1], [136, 1], [142, 0], [145, 0], [152, 0], [156, 0], [167, 0], [169, 1], [180, 0], [183, 1],
    [191, 0], [198, 0], [200, 0], [208, 0], [215, 0], [221, 0], [229, 0], [236, 1], [239, 1], [248, 1], [249, 1],
  ] as const
).map(([ep, occ]) => ({ ep, occ: occ === 1, dead: ep >= 200 && ep <= 234 }))

/**
 * Cinema mode: one continuous camera move per beat (from -> to across the beat), hard cut at the beat change.
 * Framed for a 16:9 canvas; portrait canvases widen the fov (fitShot).
 */
/** noCone: hide the head-camera cone during this shot (hand close-ups, where it tinted the frame orange) */
export interface CineShot { t: number; from: Shot; to: Shot; noCone?: boolean }
export const CINE: CineShot[] = [
  // opening (title card): the CAMS.intro line of sight from the robot's right, so both plates read in front of the
  // crate (the old front view looked across the crate and its near wall hid them); slow push-in, swinging further
  // to the side, never round to where the crate covers the plates. Target low and towards the robot, so the
  // subject sits in the upper right, clear of the big caption bottom left.
  { t: 0, from: { position: [-2.6, 1.9, 0.72], target: [-0.08, 0.8, -0.05], fov: 31 }, to: { position: [-2.46, 1.82, 0.52], target: [-0.08, 0.82, -0.03], fov: 30.5 } },
  { t: 3, from: { position: [-0.62, 1.86, -0.42], target: [-0.05, 0.8, 0.42], fov: 42 }, to: { position: [-0.38, 1.92, -0.3], target: [-0.05, 0.8, 0.44], fov: 38 } },
  // side line of sight: it looks along the head-camera cone, whose stacked faces turned the upper third of the frame
  // into a dark-red wedge, so the cone is hidden here (it is the subject of beat 02 only)
  { t: 8.5, from: { position: [-1.3, 1.06, 0.18], target: [-0.12, 0.88, 0.28], fov: 30 }, to: { position: [-1.08, 1.02, 0.46], target: [-0.13, 0.87, 0.27], fov: 29 }, noCone: true },
  // grip beats: a mid shot from the robot's right side, higher than beat 03 and looking down onto the plate edge, so
  // the hand reads on the edge and the plate on open table (the front-right macro filled the frame with mesh facets
  // and its line of sight put plate 2 behind the crate wall; checked 09.12.2026)
  { t: 10.8, from: { position: [-1.25, 1.36, 0.06], target: [-0.14, 0.86, 0.24], fov: 28 }, to: { position: [-1.1, 1.3, 0.3], target: [-0.14, 0.86, 0.24], fov: 26 }, noCone: true },
  { t: 12.2, from: { position: [-1.42, 1.62, 0.08], target: [-0.08, 0.98, 0.36], fov: 34 }, to: { position: [-1.3, 1.82, 0.42], target: [-0.08, 0.99, 0.4], fov: 34 } },
  { t: 14.4, from: { position: [-1.2, 1.9, 0.62], target: [-0.06, 0.95, 0.46], fov: 34 }, to: { position: [-0.92, 2.04, 0.98], target: [-0.05, 0.9, 0.52], fov: 34 } },
  { t: 16.3, from: { position: [-0.05, 2.3, 0.95], target: [-0.04, 0.78, 0.62], fov: 38 }, to: { position: [-0.05, 2.08, 0.76], target: [-0.04, 0.78, 0.62], fov: 38 } },
  { t: 17.6, from: { position: [-1.6, 1.58, 1.2], target: [0.0, 0.92, 0.3], fov: 32 }, to: { position: [-0.95, 1.55, 1.85], target: [0.0, 0.92, 0.32], fov: 32 } },
  { t: 23.4, from: { position: [0.7, 1.66, 2.2], target: [0.0, 0.97, 0.32], fov: 33 }, to: { position: [1.15, 1.74, 1.75], target: [0.02, 0.97, 0.3], fov: 33 } },
  { t: 30.6, from: { position: [-1.3, 1.38, 0.1], target: [-0.14, 0.86, 0.26], fov: 28 }, to: { position: [-1.12, 1.3, 0.34], target: [-0.14, 0.86, 0.26], fov: 26 }, noCone: true },
  { t: 34.8, from: { position: [-1.35, 1.7, 0.95], target: [-0.06, 0.95, 0.4], fov: 33 }, to: { position: [-1.15, 1.95, 0.45], target: [-0.06, 0.96, 0.42], fov: 33 } },
  { t: 38.2, from: { position: [0.1, 2.28, 0.95], target: [-0.04, 0.78, 0.62], fov: 38 }, to: { position: [-0.1, 2.1, 0.78], target: [-0.04, 0.78, 0.62], fov: 38 } },
  { t: 39.8, from: { position: [-2.0, 1.75, 1.85], target: [0.0, 0.85, 0.3], fov: 30 }, to: { position: [-2.7, 2.15, 2.75], target: [0.0, 0.88, 0.3], fov: 30 } },
]
export function cineAt(t: number) {
  let i = 0
  for (let k = 0; k < CINE.length; k++) if (CINE[k].t <= t) i = k
  return i
}
