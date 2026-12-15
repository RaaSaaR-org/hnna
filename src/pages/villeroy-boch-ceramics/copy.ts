/** UC-02 strings used from JS (EN/DE). Page HTML carries the rest inline. */
import type { L10n } from '../../shared'
import type { Beat } from './touchtest'

export const BEAT_COPY: Record<Beat['id'], { label: L10n; caption: L10n }> = {
  reveal: {
    label: { en: 'Reveal', de: 'Auftakt' },
    caption: { en: 'UC-02 · Villeroy & Boch: a washbasin, a brush, a 50 mm sticker.', de: 'UC-02 · Villeroy & Boch: ein Waschbecken, ein Pinsel, ein 50-mm-Aufkleber.' },
  },
  perceive: {
    label: { en: 'Perceive', de: 'Wahrnehmen' },
    caption: { en: 'The head depth camera (D435i) scans the basin and finds the decor spot.', de: 'Die Kopf-Tiefenkamera (D435i) tastet das Becken ab und findet die Dekorstelle.' },
  },
  tool: {
    label: { en: 'Tool', de: 'Werkzeug' },
    caption: { en: 'Grasp the brush, dip, coat the spot with controlled force on the unfired blank.', de: 'Pinsel greifen, eintauchen, die Stelle mit kontrollierter Kraft auf dem Rohling bestreichen.' },
  },
  pinch: {
    label: { en: 'Sticker pinch', de: 'Aufkleber-Griff' },
    caption: { en: "Thumb against index finger at the edge. 33 sensors feel it. The model doesn't yet.", de: 'Daumen gegen Zeigefinger an der Kante. 33 Sensoren spüren es. Das Modell noch nicht.' },
  },
  place: {
    label: { en: 'Place', de: 'Platzieren' },
    caption: { en: 'The hand hides the target. The sticker lands several millimetres off, creased.', de: 'Die Hand verdeckt das Ziel. Der Aufkleber landet mehrere Millimeter daneben, geknickt.' },
  },
  verdict: {
    label: { en: 'Finding', de: 'Befund' },
    caption: { en: 'Not yet possible. What it takes: tactile in the model, a close-range view, a tool.', de: 'Noch nicht möglich. Es braucht: Taktil im Modell, Nahsicht, ein Werkzeug.' },
  },
  future: {
    label: { en: 'Future kit', de: 'Zukunfts-Kit' },
    caption: { en: 'Concept: wrist cameras, touch wired into the model, an applicator tool.', de: 'Konzept: Handgelenkkameras, Tastsinn im Modell, ein Applikator.' },
  },
}

export const CAMERA_COPY: Record<string, L10n> = {
  director: { en: 'Director', de: 'Regie' },
  overview: { en: 'Overview', de: 'Übersicht' },
  hands: { en: 'Macro: hand', de: 'Makro: Hand' },
  top: { en: 'Top-down', de: 'Von oben' },
  head: { en: 'Robot POV', de: 'Roboter-Sicht' },
  free: { en: 'Free orbit', de: 'Frei drehen' },
}

export const TAG_COPY = {
  basin: { en: 'basin', de: 'Becken' },
  spot: { en: 'decor spot · 6-DoF pose', de: 'Dekorstelle · 6-DoF-Pose' },
  brush: { en: 'brush', de: 'Pinsel' },
  sticker: { en: 'sticker 50 × 50 mm', de: 'Aufkleber 50 × 50 mm' },
  vla: { en: 'VLA model · GR00T N1.7 (open weights) + touch · concept', de: 'VLA-Modell · GR00T N1.7 (offene Gewichte) + Tastsinn · Konzept' },
  cam: { en: 'wrist cam · on the G1, untested here', de: 'Handkamera · am G1, hier ungetestet' },
} satisfies Record<string, L10n>
