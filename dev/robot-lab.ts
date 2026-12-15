// Dev-only robot lab (not part of the build): http://localhost:5180/dev/robot-lab.html
// URL params: ?pose=ready&look=silver&shot=front&stage=plinth&post=0&scan=0.5&grip=0.5
import '../src/shared/styles/index.css'
import { createRobotScene, POSES, SHOTS, type PoseName, type Look, type StageKind } from '../src/shared/three'

const q = new URLSearchParams(location.search)
const panel = document.getElementById('panel')!
const s = await createRobotScene(document.getElementById('lab')!, {
  pose: (q.get('pose') as PoseName) || 'stand',
  look: (q.get('look') as Look) || 'silver',
  stage: (q.get('stage') as StageKind) || 'plinth',
  shot: SHOTS[(q.get('shot') as keyof typeof SHOTS) || 'hero'],
  controls: true,
  post: q.get('post') === '0' ? false : undefined,
  parallax: 0,
})
;(window as any).hnna = s
if (q.has('scan')) s.robot.setScan(Number(q.get('scan')))
if (q.has('grip')) s.robot.grip('both', Number(q.get('grip')))
// ?j=right_elbow_joint:1.2,waist_yaw_joint:0.3  (short names ok: r.elbow / l.shoulder_roll)
for (const kv of (q.get('j') || '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':')
  const name = k.replace(/^r\./, 'right_').replace(/^l\./, 'left_')
  s.robot.setJoint(name.endsWith('_joint') ? name : name + '_joint', Number(v))
}
s.robot.update()
s.rig.controls!.enableZoom = true

const html: string[] = []
html.push(`<div class="row"><select id="pose">${Object.keys(POSES).map((p) => `<option>${p}</option>`).join('')}</select>
  <select id="look"><option>silver</option><option>hologram</option><option>xray</option></select>
  <select id="shot">${Object.keys(SHOTS).map((p) => `<option>${p}</option>`).join('')}</select></div>
  <label>scan <input id="scan" type="range" min="0" max="1" step="0.01" value="0"><span></span></label>
  <label>grip L <input id="gl" type="range" min="0" max="1" step="0.01" value="0"><span></span></label>
  <label>grip R <input id="gr" type="range" min="0" max="1" step="0.01" value="0"><span></span></label>
  <div class="row"><button id="copy">Copy pose JSON</button><button id="copyshot">Copy shot</button></div>`)
let group = ''
for (const name of s.robot.jointNames) {
  const g = name.replace(/_joint$/, '').split('_').slice(0, name.includes('hand') ? 2 : 1).join(' ')
  if (g !== group) html.push(`<h3>${(group = g)}</h3>`)
  const l = s.robot.limits(name)!
  html.push(`<label title="${name}">${name.replace(/^(left|right)_(hand_)?/, '').replace('_joint', '')}<input type="range" data-j="${name}" min="${l.lower}" max="${l.upper}" step="0.001" value="${s.robot.getJoint(name)}"><span>${s.robot.getJoint(name).toFixed(2)}</span></label>`)
}
panel.innerHTML = html.join('')
const sync = () => panel.querySelectorAll<HTMLInputElement>('[data-j]').forEach((i) => { i.value = String(s.robot.getJoint(i.dataset.j!)); i.nextElementSibling!.textContent = Number(i.value).toFixed(2) })
panel.addEventListener('input', (e) => {
  const i = e.target as HTMLInputElement
  if (i.dataset.j) { s.robot.setJoint(i.dataset.j, Number(i.value)); s.robot.update(); i.nextElementSibling!.textContent = Number(i.value).toFixed(2) }
  if (i.id === 'scan') s.robot.setScan(Number(i.value))
  if (i.id === 'gl') { s.robot.grip('left', Number(i.value)); sync() }
  if (i.id === 'gr') { s.robot.grip('right', Number(i.value)); sync() }
  s.requestRender()
})
panel.querySelector('#pose')!.addEventListener('change', (e) => { s.robot.setPose(POSES[(e.target as HTMLSelectElement).value as PoseName]); sync() })
panel.querySelector('#look')!.addEventListener('change', (e) => s.robot.setLook((e.target as HTMLSelectElement).value as Look))
panel.querySelector('#shot')!.addEventListener('change', (e) => s.rig.flyTo(SHOTS[(e.target as HTMLSelectElement).value as keyof typeof SHOTS], 1))
panel.querySelector('#copy')!.addEventListener('click', () => {
  const p = s.robot.getPose()
  navigator.clipboard.writeText(JSON.stringify(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, +v.toFixed(3)]))))
})
panel.querySelector('#copyshot')!.addEventListener('click', () => navigator.clipboard.writeText(JSON.stringify(s.rig.current())))
