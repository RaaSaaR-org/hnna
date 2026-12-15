import * as THREE from 'three'
import { asset } from '../asset'
import type { G1 } from './robot'

/** Browser JSON written by apple-pnp prepare-episode.py / scripts/prepare-uc01-episode.py */
export interface Episode {
  id: number
  fps: number
  duration: number
  dataset: string
  task?: string
  license?: string
  attribution?: string
  /** names for q (measured joint positions), always map BY NAME (hand orders differ from URDF) */
  jointNames: string[]
  /** names for a (commanded action targets) */
  actionJointNames: string[]
  frames: { t: number; q: number[]; a: number[] }[]
  note?: string
}

/** Real recordings shipped in public/data. */
export const EPISODES = {
  /** NVIDIA GR00T-N1.7-AppleToPlate ep 0 (CC BY 4.0), 30 Hz, 19.6 s, left hand moves apple to plate */
  apple: { json: 'data/episode-000000.json', video: 'data/episode-000000.mp4', poster: 'data/episode-000000.jpg' },
  /** ZeMA HNNA UC-01 sheet metal ep 236 (holdout), 15 Hz, 43.6 s, right hand, two plates into the grey box.
   *  Real VR-teleop at ZeMA. Partner approval (thyssenkrupp/ZeMA) required before public release. */
  sheetMetal: { json: 'data/uc01-episode-000236.json', video: 'data/uc01-episode-000236.mp4', poster: 'data/uc01-episode-000236.jpg' },
} as const

export async function loadEpisode(path: string): Promise<Episode> {
  const r = await fetch(asset(path))
  if (!r.ok) throw Error('Episode failed to load: ' + path)
  return r.json()
}

export function frameAt(ep: Episode, t: number) {
  let lo = 0
  let hi = ep.frames.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ep.frames[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  const a = ep.frames[lo]
  const b = ep.frames[Math.min(lo + 1, ep.frames.length - 1)]
  return { index: lo, a, b, alpha: b.t > a.t ? THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1) : 0 }
}

/** Measured joint value of one joint at time t (e.g. for a HUD trace). */
export function jointAt(ep: Episode, name: string, t: number, field: 'q' | 'a' = 'q') {
  const i = (field === 'q' ? ep.jointNames : ep.actionJointNames).indexOf(name)
  if (i < 0) return 0
  const { a, b, alpha } = frameAt(ep, t)
  return THREE.MathUtils.lerp(a[field][i], b[field][i], alpha)
}

/** Pose the robot at time t of a recording (by joint name). opts.only filters joints (e.g. upper body). */
export function applyEpisode(robot: G1, ep: Episode, t: number, opts: { only?: (name: string) => boolean } = {}) {
  const { a, b, alpha } = frameAt(ep, t)
  ep.jointNames.forEach((n, i) => {
    if (!opts.only || opts.only(n)) robot.setJoint(n, THREE.MathUtils.lerp(a.q[i], b.q[i], alpha))
  })
  robot.update()
}

/** 0 (open) … 1 (closed) hand closure from the measured finger joints – nice for HUD traces. */
export function handClosure(ep: Episode, side: 'left' | 'right', t: number) {
  const s = side === 'left' ? -1 : 1
  const v =
    (s * jointAt(ep, `${side}_hand_index_0_joint`, t)) / 0.9 +
    (s * jointAt(ep, `${side}_hand_index_1_joint`, t)) / 1.34 +
    (s * jointAt(ep, `${side}_hand_middle_0_joint`, t)) / 0.75 +
    (s * jointAt(ep, `${side}_hand_middle_1_joint`, t)) / 1.2
  return THREE.MathUtils.clamp(v / 4, 0, 1)
}

/**
 * Plays a recording on the robot, optionally synced to a <video> (head camera).
 *   const player = new EpisodePlayer(robot, ep, { video, loop: true })
 *   scene.onTick((dt) => player.tick(dt))
 * If a video is attached and playing, the video clock is the master (perfect sync).
 */
export class EpisodePlayer {
  time = 0
  speed = 1
  playing = true
  loop: boolean
  onTime?: (t: number) => void
  constructor(
    public robot: G1,
    public episode: Episode,
    public opts: { video?: HTMLVideoElement; loop?: boolean; only?: (name: string) => boolean } = {},
  ) {
    this.loop = opts.loop ?? true
    this.seek(0)
  }
  get duration() {
    return this.episode.duration
  }
  seek(t: number) {
    this.time = THREE.MathUtils.clamp(t, 0, this.duration)
    applyEpisode(this.robot, this.episode, this.time, { only: this.opts.only })
    const v = this.opts.video
    if (v && Math.abs(v.currentTime - this.time) > 0.25) v.currentTime = this.time
    this.onTime?.(this.time)
  }
  tick(dt: number) {
    if (!this.playing) return
    const v = this.opts.video
    if (v && !v.paused && v.readyState >= 2) {
      this.time = v.currentTime
      applyEpisode(this.robot, this.episode, this.time, { only: this.opts.only })
      this.onTime?.(this.time)
      return
    }
    let t = this.time + dt * this.speed
    if (t >= this.duration) t = this.loop ? 0 : this.duration
    this.seek(t)
  }
  play() {
    this.playing = true
    this.opts.video?.play().catch(() => {})
  }
  pause() {
    this.playing = false
    this.opts.video?.pause()
  }
}
