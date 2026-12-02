import { isDemoActive, useDemoActive } from '../_shared/active'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import { CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js'
import { Spring, buzz, clamp, getInputKind, isTyping, mulberry32, setInputKind, useInputKind, useSize } from '../_shared/util'
import { DirRepeater, PAD, PadReader } from '../_shared/pad'
import { sfx } from '../_shared/sfx'
import { SoundToggle } from '../_shared/SoundToggle'
import { BACK_URL, CARDS, CARD_H, CARD_W, TABLE_URL, drawBack, drawFace, loadImage, makeTexture } from './cards'
import type { CardData, Stamp } from './cards'
import { THICK, buildWorld, drawTableBase, drawTablePrint, inRect, makeCard, makeLayout } from './world'
import type { CardView, Layout, MeterBlock } from './world'
import './style.css'


const BUDGET = 20, HAND_MAX = 5, HOLD_Y = 0.72, FOV = 36, GRAVITY = 19, FRICTION = 15
type Where = 'deck' | 'hand' | 'mat' | 'pile' | 'read' | 'air'
type Mode = 'spring' | 'held' | 'phys' | 'flight'
interface Flight { p0: THREE.Vector3; q0: THREE.Quaternion; p1: THREE.Vector3; q1: THREE.Quaternion; t: number; dur: number; arc: number; turns: number; done?: () => void }
interface Sim {
  id: number; data: CardData; view: CardView; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; img: HTMLImageElement | null
  where: Where; from: Where; mode: Mode
  pos: THREE.Vector3; vel: THREE.Vector3; quat: THREE.Quaternion
  yaw: number; spin: number; landed: boolean
  tx: number; tz: number; tyaw: number; seq: number
  stamp: Stamp; flight: Flight | null
  bendX: Spring; bendY: Spring; tiltX: Spring; tiltZ: Spring; pop: Spring
  jitter: number
}
interface Ui { hand: number[]; order: number[]; deck: number; used: number; reading: number | null; read: number; skipped: number; sel: number; over: boolean; undo: boolean }

const qFlat = (yaw: number, up: boolean, out = new THREE.Quaternion()) => out.setFromEuler(new THREE.Euler(up ? -Math.PI / 2 : Math.PI / 2, yaw, 0, 'YXZ'))
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function TonightsHand() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const glHost = useRef<HTMLDivElement>(null)
  const cssHost = useRef<HTMLDivElement>(null)
  const size = useSize(rootRef)
  const narrow = size.w < 720
  const input = useInputKind()
  const keys = input === 'key' || input === 'mouse'
  const [ui, setUi] = useState<Ui>({ hand: [], order: [], deck: CARDS.length, used: 0, reading: null, read: 0, skipped: 0, sel: -1, over: false, undo: false })
  const [msg, setMsg] = useState<{ text: string; tone: '' | 'warn'; n: number }>(() => ({ text: getInputKind() === 'touch' ? '上へ投げると今夜読む。横へ払うと見送り。' : '手札は 5 枚まで。場に出せるのは、今夜の 20 分ぶん。', tone: '', n: 0 }))
  const [pageEl, setPageEl] = useState<HTMLDivElement | null>(null)
  const [, setPad] = useState(false)
  const api = useRef<{ draw: () => void; play: (id: number) => void; discard: (id: number) => void; read: () => void; finish: () => void; close: () => void; reset: () => void; undo: () => void; select: (d: number) => void; selected: () => number | null } | null>(null)

  const say = useCallback((text: string, tone: '' | 'warn' = '') => setMsg((m) => ({ text, tone, n: m.n + 1 })), [])

  useEffect(() => {
    const root = rootRef.current!, gl = glHost.current!, cssEl = cssHost.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.1
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.VSMShadowMap
    gl.appendChild(renderer.domElement)
    const cssRenderer = new CSS3DRenderer()
    cssEl.appendChild(cssRenderer.domElement)
    const world = buildWorld(renderer)
    setPageEl(world.panel.el)
    const camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.1, 60)
    const tanH = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
    let RM = reducedMotion()
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onMq = () => { RM = mq.matches }
    mq.addEventListener('change', onMq)

    // ---- カード ----
    const backCanvas = document.createElement('canvas')
    drawBack(backCanvas, null)
    const backTex = makeTexture(backCanvas, renderer)
    let emblem: HTMLImageElement | null = null
    if (BACK_URL) loadImage(BACK_URL).then((im) => { drawBack(backCanvas, im); backTex.needsUpdate = true; emblem = im; tableBase = drawTableBase(L, tableImg, emblem); G.printSig = '' }).catch(() => {})
    const rnd = mulberry32(11)
    const cards: Sim[] = CARDS.map((data, id) => {
      const canvas = document.createElement('canvas')
      drawFace(canvas, data, null, null)
      const tex = makeTexture(canvas, renderer)
      const view = makeCard(tex, backTex)
      world.scene.add(view.group)
      const c: Sim = {
        id, data, view, canvas, tex, img: null, where: 'deck', from: 'deck', mode: 'spring',
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), yaw: 0, spin: 0, landed: true,
        tx: 0, tz: 0, tyaw: 0, seq: 0, stamp: null, flight: null,
        bendX: new Spring(0, 0, 150, 7), bendY: new Spring(0, 0, 150, 7), tiltX: new Spring(0, 0, 95, 6.5), tiltZ: new Spring(0, 0, 95, 6.5), pop: new Spring(1, 1, 320, 15),
        jitter: rnd(),
      }
      loadImage(data.url).then((im) => { c.img = im; drawFace(canvas, data, im, c.stamp); tex.needsUpdate = true }).catch(() => {})
      return c
    })
    const redraw = (c: Sim) => { drawFace(c.canvas, c.data, c.img, c.stamp); c.tex.needsUpdate = true }

    // ---- 卓の状態 ----
    const G = {
      deck: [] as number[], hand: [] as number[], pile: [] as number[],
      held: null as Sim | null, hover: -1, sel: -1, reading: null as Sim | null, unfold: new Spring(0, 0, 70, 7),
      seq: 0, overT: 0, started: false, pointer: { x: 0, y: 0, nx: 0, ny: 0 },
      press: null as null | { c: Sim; x: number; y: number; deck: boolean }, samples: [] as { t: number; x: number; z: number }[], grab: new THREE.Vector3(),
      sig: '', printSig: '', time: 0, over: 0,
      // 見送った直後だけ取り消せる (つぎに引く・見送る・読み始めるまで)
      undo: null as null | { id: number; from: 'hand' | 'mat' },
    }
    let L: Layout = makeLayout(1.6)
    let W = 0, H = 0, aspect = 1.6
    const camBase = new THREE.Vector3(), camTarget = new THREE.Vector3()
    const timers = new Set<number>()
    const after = (ms: number, fn: () => void) => { const id = window.setTimeout(() => { timers.delete(id); fn() }, RM ? Math.min(ms, 60) : ms); timers.add(id) }
    let tableBase = drawTableBase(L, null)
    let tableImg: HTMLImageElement | null = null
    if (TABLE_URL) loadImage(TABLE_URL).then((im) => { tableImg = im; tableBase = drawTableBase(L, im, emblem); G.printSig = '' }).catch(() => {})

    const matCards = () => cards.filter((c) => c.where === 'mat')
    const axisOf = (c: Sim) => (L.axis === 'x' ? c.pos.x : c.pos.z)
    const order = (withHeld = true) => {
      const list = matCards()
      const h = G.held
      if (withHeld && h && inRect(L.mat, h.pos.x, h.pos.z, 0.2)) list.push(h)
      return list.sort((a, b) => axisOf(a) - axisOf(b))
    }
    const usedMinutes = (except?: Sim) => matCards().filter((c) => c !== except).reduce((n, c) => n + c.data.minutes, 0)

    function sync() {
      const ord = order(false)
      setUi({
        hand: G.hand.slice(), order: ord.map((c) => c.id), deck: G.deck.length, used: ord.reduce((n, c) => n + c.data.minutes, 0), reading: G.reading?.id ?? null,
        read: G.pile.filter((i) => cards[i].stamp === 'read').length, skipped: G.pile.filter((i) => cards[i].stamp === 'skip').length, sel: G.sel, over: G.overT > 0, undo: !!G.undo,
      })
    }

    // ---- 置き場所 ----
    const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), camFwd = new THREE.Vector3()
    const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpV = new THREE.Vector3()
    const Zaxis = new THREE.Vector3(0, 0, 1), Xaxis = new THREE.Vector3(1, 0, 0)
    function handPose(i: number, n: number, outP: THREE.Vector3, outQ: THREE.Quaternion, t: number) {
      const D = L.portrait ? 9.3 : 6.7
      const hh = D * tanH, hw = hh * aspect
      const k = i - (n - 1) / 2
      const step = n > 1 ? Math.min(L.portrait ? 0.8 : 0.93, (hw * 2 * (L.portrait ? 0.9 : 0.8) - CARD_W) / (n - 1)) : 0
      const lifted = (G.hover === G.hand[i] || G.sel === i) && !G.held
      const focus = G.hover >= 0 ? G.hand.indexOf(G.hover) : G.sel
      const push = focus >= 0 && !G.held && focus !== i ? Math.sign(i - focus) * 0.1 : 0
      const breathe = RM ? 0 : Math.sin(t * 1.3 + i * 1.7) * 0.012
      outP.copy(camera.position).addScaledVector(camFwd, D - i * 0.03 - (lifted ? 0.45 : 0))
        .addScaledVector(camRight, k * step + push + (L.portrait ? 0 : -0.12))
        .addScaledVector(camUp, (L.portrait ? -0.65 : -0.6) * hh - k * k * 0.03 + (lifted ? 0.22 : 0) + breathe - (G.reading ? hh * 0.95 : 0))
      tmpQ.setFromAxisAngle(Zaxis, -k * 0.075 + (lifted ? k * 0.03 : 0))
      tmpQ2.setFromAxisAngle(Xaxis, -0.16)
      outQ.copy(camera.quaternion).multiply(tmpQ).multiply(tmpQ2)
    }
    function readPose(outP: THREE.Vector3, outQ: THREE.Quaternion) {
      const spreadW = L.portrait ? CARD_W : CARD_W * 2
      const d = L.portrait ? (spreadW / 0.92) / (2 * tanH * aspect) : Math.max(CARD_H / 0.7 / (2 * tanH), (spreadW / 0.86) / (2 * tanH * aspect))
      outP.copy(camera.position).addScaledVector(camFwd, d).addScaledVector(camRight, L.portrait ? 0 : -CARD_W / 2).addScaledVector(camUp, L.portrait ? CARD_H * 0.74 : 0.035)
      outQ.copy(camera.quaternion)
    }
    const restY = (rank: number) => THICK / 2 + 0.003 + rank * THICK
    const matRank = (c: Sim) => matCards().filter((o) => o.seq < c.seq).length
    function target(c: Sim, outP: THREE.Vector3, outQ: THREE.Quaternion, t: number) {
      if (c.where === 'hand') { const i = G.hand.indexOf(c.id); handPose(Math.max(0, i), G.hand.length, outP, outQ, t) }
      else if (c.where === 'deck') { const k = G.deck.indexOf(c.id); outP.set(L.deck.x + (c.jitter - 0.5) * 0.03, restY(k) + (G.hover === c.id && !G.held ? 0.09 : 0), L.deck.z + (c.jitter - 0.5) * 0.02); qFlat((c.jitter - 0.5) * 0.07, false, outQ) }
      else if (c.where === 'pile') {
        const k = G.pile.indexOf(c.id)
        // 取り消せる間は、まだ手を離しきっていないように少し浮いている
        const lift = undoable(c) ? 0.1 + (G.hover === c.id ? 0.1 : 0) + (RM ? 0 : Math.sin(t * 2.6) * 0.025) : 0
        outP.set(L.pile.x + (c.jitter - 0.5) * 0.16, restY(k) + lift, L.pile.z + (((c.jitter * 7) % 1) - 0.5) * 0.14)
        qFlat((c.jitter - 0.5) * (lift ? 0.2 : 0.5), true, outQ)
      }
      else if (c.where === 'mat') { outP.set(c.tx, restY(matRank(c)) + (G.hover === c.id && !G.held ? 0.07 : 0), c.tz); qFlat(c.tyaw, true, outQ) }
      else if (c.where === 'read') readPose(outP, outQ)
    }

    // ---- 動かし方 ----
    function fly(c: Sim, arc: number, dur: number, turns = 0, done?: () => void) {
      const p1 = new THREE.Vector3(), q1 = new THREE.Quaternion()
      target(c, p1, q1, G.time)
      if (RM) { arc = 0; turns = 0; dur = 0.12 }
      c.flight = { p0: c.pos.clone(), q0: c.quat.clone(), p1, q1, t: 0, dur, arc, turns, done }
      c.mode = 'flight'
      c.vel.set(0, 0, 0)
    }
    function slap(c: Sim, power: number) {
      buzz(Math.round(6 + power * 8))
      c.bendX.v += -power * 5; c.bendY.v += -power * 3.4
      sfx.tick(-9 + c.data.minutes)
    }

    function toHand(c: Sim, quiet = false) {
      c.where = 'hand'
      if (!G.hand.includes(c.id)) {
        // 落とした場所の横位置に合わせて、手札の何枚目に入るかを決める
        let at = G.hand.length
        const sx = tmpV.copy(c.pos).project(camera).x
        for (let i = 0; i < G.hand.length; i++) { if (sx < tmpV.copy(cards[G.hand[i]].pos).project(camera).x) { at = i; break } }
        G.hand.splice(at, 0, c.id)
      }
      fly(c, 0.5, 0.38, 0, () => { c.mode = 'spring' })
      if (!quiet) sfx.move(-3)
      sync()
    }
    function toPile(c: Sim, stamp: Stamp) {
      c.where = 'pile'
      G.pile.push(c.id)
      G.undo = stamp === 'skip' ? { id: c.id, from: c.from === 'mat' ? 'mat' : 'hand' } : null
      const land = () => { c.mode = 'spring'; if (stamp === 'skip') { c.stamp = 'skip'; redraw(c); c.pop.v += 5 } slap(c, 0.5); sync() }
      if (c.pos.distanceTo(new THREE.Vector3(L.pile.x, c.pos.y, L.pile.z)) < 0.25) land()
      else fly(c, 0.9, 0.46, 1, land)
      sync()
    }
    /** 見送りの取り消し: 「済」の一番上の札を、来た所 (手札か場) へ戻す */
    function undoSkip() {
      const u = G.undo
      if (!u || G.reading) { sfx.bump(); return }
      const c = cards[u.id]
      if (c.where !== 'pile' || c.mode !== 'spring') return
      const backToMat = u.from === 'mat' && usedMinutes() + c.data.minutes <= BUDGET
      if (!backToMat && G.hand.length >= HAND_MAX) { say('手札がいっぱいで戻せない。先に 1 枚、場に出す。', 'warn'); sfx.bump(); c.vel.y += 2.4; return }
      G.pile.splice(G.pile.indexOf(c.id), 1)
      G.undo = null
      c.stamp = null
      redraw(c)
      c.pop.v += 6
      if (backToMat) { c.where = 'mat'; c.seq = ++G.seq; fly(c, 0.9, 0.5, 1, () => { c.mode = 'spring'; slap(c, 0.6) }) }
      else { c.where = 'hand'; G.hand.push(c.id); G.sel = -1; fly(c, L.portrait ? 1.1 : 1.3, 0.52, 1, () => { c.mode = 'spring'; c.bendY.v += 2.5 }) }
      say(`「${c.data.title}」の見送りを取り消して、${backToMat ? '場' : '手札'}に戻した。`)
      sfx.confirm()
      buzz(12)
      sync()
    }
    function reject(c: Sim) {
      const over = usedMinutes(c) + c.data.minutes - BUDGET
      G.overT = 1.1
      say(`「${c.data.title}」は ${c.data.minutes} 分。持ち時間を ${over} 分こえる。場の 1 枚を戻すか、見送る。`, 'warn')
      sfx.warn()
      buzz([30, 40, 30])
      root.querySelector('.th-gl')?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: RM ? 1 : 320 })
      if (c.from === 'mat' && G.hand.length >= HAND_MAX) { c.where = 'mat'; fly(c, 0.3, 0.3, 0, () => { c.mode = 'spring' }) }
      else toHand(c, true)
    }
    function placeOnMat(c: Sim) {
      c.where = 'mat'
      c.seq = ++G.seq
      const px = CARD_W * 0.5, pz = CARD_H * 0.5
      c.tx = clamp(c.pos.x, L.mat.x0 + px + 0.04, L.mat.x1 - px - 0.04)
      c.tz = clamp(c.pos.z, L.mat.z0 + pz + 0.04, L.mat.z1 - pz - 0.04)
      c.tyaw = clamp(wrapAngle(c.yaw), -0.17, 0.17)
      c.mode = 'spring'
      const ord = order(false)
      const n = ord.indexOf(c) + 1
      const left = BUDGET - ord.reduce((s, o) => s + o.data.minutes, 0)
      say(`${n} 番目に「${c.data.title}」。残りの持ち時間は ${left} 分。`)
      sync()
    }
    /** 滑り終えた場所で、そのカードの行き先が決まる */
    function settle(c: Sim) {
      const x = c.pos.x, z = c.pos.z
      if (inRect(L.mat, x, z, 0.22)) {
        if (usedMinutes(c) + c.data.minutes > BUDGET) reject(c)
        else placeOnMat(c)
      } else if (Math.hypot(x - L.pile.x, z - L.pile.z) < 1.05) {
        say(`「${c.data.title}」を見送った。いまなら「済」の札${getInputKind() === 'touch' ? 'をたたく' : 'をクリックする'}と取り消せる。`)
        toPile(c, 'skip')
      } else if (c.from === 'mat' && G.hand.length >= HAND_MAX) {
        say('手札がいっぱいなので、場に戻した。', 'warn')
        c.where = 'mat'
        fly(c, 0.4, 0.34, 0, () => { c.mode = 'spring' })
        sync()
      } else {
        if (c.from === 'mat') say(`「${c.data.title}」を手札に戻した。`)
        toHand(c)
      }
    }

    function draw(silent = false) {
      if (G.reading) return
      if (!G.deck.length) { if (!silent) { say('山札はもう残っていない。', 'warn'); sfx.bump() } return }
      const inAir = G.held?.from === 'hand' ? 1 : 0
      if (G.hand.length + inAir >= HAND_MAX) {
        say('手札がいっぱい。場に出すか、見送るかで空きができる。', 'warn')
        sfx.bump()
        const top = cards[G.deck[G.deck.length - 1]]
        top.vel.y += 2.4
        G.hand.forEach((id, i) => { cards[id].vel.addScaledVector(camRight, (i % 2 ? 1 : -1) * 1.4); cards[id].bendX.v += 3 })
        return
      }
      const c = cards[G.deck.pop()!]
      G.undo = null
      c.where = 'hand'
      G.hand.push(c.id)
      fly(c, L.portrait ? 1.2 : 1.6, 0.56, 0, () => { c.mode = 'spring'; c.bendY.v += 2.5 })
      if (!silent) { sfx.move(2); say(`「${c.data.title}」を引いた。${c.data.minutes} 分。`) }
      sync()
    }
    /** クリックやキーで出すとき: 空いている次の場所へ放る */
    function play(id: number) {
      const c = cards[id]
      if (c.where !== 'hand' || G.reading) return
      if (usedMinutes() + c.data.minutes > BUDGET) {
        c.from = 'hand'
        c.vel.addScaledVector(camUp, 2.2)
        c.tiltZ.v += 5
        G.overT = 1.1
        const over = usedMinutes() + c.data.minutes - BUDGET
        say(`「${c.data.title}」は ${c.data.minutes} 分。持ち時間を ${over} 分こえる。場の 1 枚を戻すか、見送る。`, 'warn')
        sfx.warn()
        sync()
        return
      }
      const ord = order(false)
      const along = ord.length ? Math.max(...ord.map(axisOf)) + (L.portrait ? 0.56 : 1.14) : (L.portrait ? L.mat.z0 + 0.8 : L.mat.x0 + 0.78)
      const cross = L.portrait ? (ord.length % 2 ? 0.6 : -0.6) : (L.mat.z0 + L.mat.z1) / 2 + 0.08 + (c.jitter - 0.5) * 0.3
      G.hand.splice(G.hand.indexOf(id), 1)
      G.sel = Math.min(G.sel, G.hand.length - 1)
      c.where = 'air'; c.from = 'hand'
      const tx = L.portrait ? cross : Math.min(along, L.mat.x1 - 0.6), tz = L.portrait ? Math.min(along, L.mat.z1 - 0.74) : cross
      const dir = new THREE.Vector3(tx - c.pos.x, 0, tz - c.pos.z).normalize()
      const p1 = new THREE.Vector3(tx - dir.x * 0.16, 0.2, tz - dir.z * 0.16)
      const yaw = (c.jitter - 0.5) * 0.3
      c.flight = { p0: c.pos.clone(), q0: c.quat.clone(), p1, q1: qFlat(yaw, true), t: 0, dur: RM ? 0.12 : 0.5, arc: RM ? 0 : 1.1, turns: RM ? 0 : 1, done: () => { c.mode = 'phys'; c.landed = false; c.yaw = yaw; c.spin = (c.jitter - 0.5) * 2; c.vel.set(dir.x * 1.9, -1.5, dir.z * 1.9) } }
      c.mode = 'flight'
      sfx.move(4)
      sync()
    }
    function discard(id: number) {
      const c = cards[id]
      if (c.where !== 'hand' || G.reading) return
      c.from = 'hand'
      G.hand.splice(G.hand.indexOf(id), 1)
      G.sel = Math.min(G.sel, G.hand.length - 1)
      say(`「${c.data.title}」を見送った。いまなら「済」の札${getInputKind() === 'touch' ? 'をたたく' : 'をクリックする'}と取り消せる。`)
      toPile(c, 'skip')
    }

    // ---- 読む ----
    function startReading() {
      if (G.reading || G.held) return
      const first = order(false)[0]
      if (!first) { say('まだ場に 1 枚も出ていない。', 'warn'); sfx.bump(); return }
      G.reading = first
      G.undo = null
      first.where = 'read'
      world.panel.setPortrait(L.portrait)
      first.view.group.add(world.panel.group)
      world.panel.group.visible = true
      G.unfold.stiffness = 70; G.unfold.damping = RM ? 17 : 7.4
      G.unfold.snap(0)
      fly(first, 0.25, 0.72, 0, () => { first.mode = 'spring'; G.unfold.target = 1; sfx.open() })
      sfx.confirm()
      sync()
    }
    function fold(then: () => void) {
      G.unfold.stiffness = 240; G.unfold.damping = 28
      G.unfold.target = 0
      after(300, () => { world.panel.group.visible = false; world.panel.group.removeFromParent(); then() })
    }
    function finishReading() {
      const c = G.reading
      if (!c || c.mode !== 'spring' || G.unfold.target === 0) return
      fold(() => {
        c.stamp = 'read'
        redraw(c)
        c.pop.v += 9
        slap(c, 0.9)
        sfx.confirm()
        after(430, () => {
          G.reading = null
          toPile(c, 'read')
          const rest = order(false)
          if (rest.length) { say(`読了。つぎは「${rest[0].data.title}」。`); after(420, startReading) }
          else { say(G.deck.length + G.hand.length ? '今夜の場は読み終えた。手札から、つぎの 20 分を組める。' : '手札も山札も空になった。'); sfx.success() }
          sync()
        })
      })
    }
    function closeReading() {
      const c = G.reading
      if (!c || G.unfold.target === 0) return
      sfx.cancel()
      fold(() => { G.reading = null; c.where = 'mat'; fly(c, 0.3, 0.5, 0, () => { c.mode = 'spring'; slap(c, 0.5) }); say('読むのをやめて、場に戻した。'); sync() })
    }

    function reset() {
      timers.forEach((id) => window.clearTimeout(id)); timers.clear()
      if (G.reading) { world.panel.group.visible = false; world.panel.group.removeFromParent() }
      G.reading = null; G.held = null; G.hand = []; G.pile = []; G.sel = -1; G.hover = -1; G.overT = 0; G.undo = null
      G.deck = cards.map((c) => c.id).reverse()
      cards.forEach((c, i) => { c.where = 'deck'; c.stamp = null; redraw(c); if (c.mode !== 'spring') { c.mode = 'spring'; c.flight = null } c.vel.set((i % 2 ? 1 : -1) * 0.6, 2 + i * 0.25, 0) })
      say(getInputKind() === 'touch' ? '配り直した。上へ投げると今夜読む。横へ払うと見送る。' : '配り直した。手札は 5 枚まで。場に出せるのは、今夜の 20 分ぶん。')
      sync()
      const n = Math.min(4, Math.max(1, cards.length - 2))
      for (let i = 0; i < n; i++) after(520 + i * 150, () => draw(true))
    }

    // ---- 画面の大きさ ----
    function resize() {
      W = root.clientWidth; H = root.clientHeight
      if (!W || !H) return
      aspect = W / H
      renderer.setSize(W, H); cssRenderer.setSize(W, H)
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      const next = makeLayout(aspect)
      const changed = next.portrait !== L.portrait || !G.started
      L = next
      world.setLayout(L)
      const dist = Math.max(L.fit.halfW / (tanH * aspect), L.fit.halfH / tanH * (L.portrait ? 1 : 1.1))
      camTarget.copy(L.camTarget).add(new THREE.Vector3(0, 0, dist * (L.portrait ? 0.0 : 0.135)))
      camBase.copy(L.camDir).multiplyScalar(dist).add(camTarget)
      if (changed) {
        tableBase = drawTableBase(L, tableImg, emblem)
        G.printSig = ''
        // 向きが変わったら、場のカードを新しい場の中へ並べ直す
        order(false).forEach((c, i) => {
          if (L.portrait) { c.tx = i % 2 ? 0.6 : -0.6; c.tz = L.mat.z0 + 0.8 + i * 0.56 } else { c.tx = L.mat.x0 + 0.78 + i * 1.14; c.tz = (L.mat.z0 + L.mat.z1) / 2 + 0.08 }
        })
        if (G.reading) world.panel.setPortrait(L.portrait)
      }
    }
    resize()
    camera.position.copy(camBase)
    camera.lookAt(camTarget)
    G.deck = cards.map((c) => c.id).reverse()
    cards.forEach((c) => { target(c, c.pos, c.quat, 0) })
    G.started = true
    {
      const n = Math.min(4, Math.max(1, cards.length - 2))
      for (let i = 0; i < n; i++) after(700 + i * 170, () => draw(true))
    }
    sync()

    // ---- ポインター ----
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
    const setNdc = (cx: number, cy: number) => { const r = root.getBoundingClientRect(); G.pointer.x = cx - r.left; G.pointer.y = cy - r.top; ndc.set((G.pointer.x / r.width) * 2 - 1, -(G.pointer.y / r.height) * 2 + 1); G.pointer.nx = ndc.x; G.pointer.ny = ndc.y }
    const pickCard = (filter: (c: Sim) => boolean) => {
      ray.setFromCamera(ndc, camera)
      const list = cards.filter(filter)
      const hit = ray.intersectObjects(list.map((c) => c.view.mesh), false)[0]
      return hit ? list.find((c) => c.view.mesh === hit.object) ?? null : null
    }
    const onPlane = (y: number, out: THREE.Vector3) => {
      ray.setFromCamera(ndc, camera)
      const o = ray.ray.origin, d = ray.ray.direction
      const t = d.y < -0.02 ? (y - o.y) / d.y : 40
      out.copy(o).addScaledVector(d, clamp(t, 0, 40))
      out.x = clamp(out.x, L.table.x0 - 1.5, L.table.x1 + 1.5); out.z = clamp(out.z, L.table.z0 - 1, L.table.z1 + 4)
      return out
    }
    const interactive = (c: Sim) => c.mode === 'spring' && (c.where === 'hand' || c.where === 'mat')
    const hp = new THREE.Vector3(), handPt = new THREE.Vector3()
    let pressTimer = 0
    const undoable = (x: Sim) => !!G.undo && G.undo.id === x.id && x.where === 'pile' && x.mode === 'spring'
    const pickable = (x: Sim) => interactive(x) || (x.where === 'deck' && x.id === G.deck[G.deck.length - 1]) || undoable(x)
    function down(e: PointerEvent) {
      if (e.button !== 0 || G.reading || (e.target as Element).closest('.th-ui')) return
      setNdc(e.clientX, e.clientY)
      const c = pickCard(pickable)
      if (!c) return
      G.press = { c, x: e.clientX, y: e.clientY, deck: c.where === 'deck' || c.where === 'pile' }
      // 押したままにすると、動かさなくても持ち上がる
      window.clearTimeout(pressTimer)
      if (c.where !== 'deck' && c.where !== 'pile') pressTimer = window.setTimeout(() => { if (G.press?.c === c && !G.held && interactive(c)) grab(c) }, 150)
      root.setPointerCapture(e.pointerId)
      e.preventDefault()
    }
    function grab(c: Sim) {
      c.from = c.where === 'mat' ? 'mat' : 'hand'
      if (c.where === 'hand') { G.hand.splice(G.hand.indexOf(c.id), 1); G.grab.set(0, 0, 0.3) }
      else { onPlane(c.pos.y, hp); G.grab.set(c.pos.x - hp.x, 0, c.pos.z - hp.z) }
      c.where = 'air'; c.mode = 'held'; c.seq = ++G.seq
      c.yaw = c.from === 'mat' ? c.tyaw : 0
      G.held = c; G.samples = []; G.hover = -1; G.sel = -1
      c.pop.v += 3
      sfx.tick(3)
      sync()
    }
    function move(e: PointerEvent) {
      setNdc(e.clientX, e.clientY)
      const P = G.press
      if (P && !G.held && !P.deck && Math.hypot(e.clientX - P.x, e.clientY - P.y) > 7) grab(P.c)
      if (!P && !G.held && !G.reading && e.pointerType === 'mouse') {
        const c = pickCard(pickable)
        const id = c ? c.id : -1
        const fixed = !!c && (c.where === 'deck' || c.where === 'pile')
        if (id !== G.hover) { G.hover = id; if (id >= 0 && !fixed) sfx.tick(-4); root.style.cursor = id >= 0 ? (fixed ? 'pointer' : 'grab') : '' }
      }
    }
    function up(e: PointerEvent) {
      const P = G.press
      G.press = null
      window.clearTimeout(pressTimer)
      const c = G.held
      if (c) {
        G.held = null
        // 直前 80ms の動きから、放した瞬間の速さを出す
        const now = performance.now(), s = G.samples
        const a = s.find((q) => now - q.t < 90) ?? s[s.length - 1], b = s[s.length - 1]
        let vx = 0, vz = 0
        if (a && b && b.t - a.t > 8) { vx = (b.x - a.x) / ((b.t - a.t) / 1000); vz = (b.z - a.z) / ((b.t - a.t) / 1000) }
        const sp = Math.hypot(vx, vz)
        const lowOnScreen = G.pointer.y > H * (L.portrait ? 0.78 : 0.76)
        if (lowOnScreen && (sp < 3 || vz > 0) || (G.over < 0.2 && sp < 2)) { if (c.from === 'mat' && G.hand.length >= HAND_MAX) { c.where = 'mat'; fly(c, 0.4, 0.34, 0, () => { c.mode = 'spring' }) } else toHand(c) }
        else if (RM) { c.pos.y = restY(matCards().length); c.mode = 'spring'; settle(c) }
        else if (L.portrait && sp > 3.5 && Math.abs(vx) > Math.abs(vz) * 1.25) {
          // 縦持ち: 横へ払うのは「見送る」。済の山は親指から遠いので、払った札は自分で飛んでいく
          c.vel.set(0, 0, 0)
          say(`「${c.data.title}」を見送った。いまなら「済」の札${getInputKind() === 'touch' ? 'をたたく' : 'をクリックする'}と取り消せる。`)
          toPile(c, 'skip')
        } else {
          let v = Math.min(sp, 12)
          if (sp > 2) {
            // 狙いの補助: 場や「済」に向けて投げたなら、その中で止まる強さに少しだけ寄せる
            const dx = vx / sp, dz = vz / sp
            const tAir = Math.sqrt((2 * Math.max(0.05, c.pos.y)) / GRAVITY)
            const reach = v * tAir + (v * v) / (2 * FRICTION)
            const span = (r: { x0: number; x1: number; z0: number; z1: number }) => {
              let a0 = 0, a1 = 60
              for (const [o, d, lo, hi] of [[c.pos.x, dx, r.x0, r.x1], [c.pos.z, dz, r.z0, r.z1]] as const) {
                if (Math.abs(d) < 1e-4) { if (o < lo || o > hi) return null; continue }
                const ta = (lo - o) / d, tb = (hi - o) / d
                a0 = Math.max(a0, Math.min(ta, tb)); a1 = Math.min(a1, Math.max(ta, tb))
              }
              return a1 > a0 ? ([a0, a1] as const) : null
            }
            const m = L.mat
            const zones = [span({ x0: m.x0 + 0.45, x1: m.x1 - 0.45, z0: m.z0 + 0.6, z1: m.z1 - 0.6 }), span({ x0: L.pile.x - 0.5, x1: L.pile.x + 0.5, z0: L.pile.z - 0.6, z1: L.pile.z + 0.6 })]
            const miss = (z: readonly [number, number] | null) => (z ? Math.max(0, z[0] - reach, reach - z[1]) : Infinity)
            const hit = L.portrait ? zones[0] : miss(zones[1]) < miss(zones[0]) ? zones[1] : zones[0]
            if (hit && reach > hit[0] * 0.5) {
              const want = clamp(reach, hit[0] + 0.05, hit[1] - 0.05)
              v = FRICTION * (-tAir + Math.sqrt(tAir * tAir + (2 * want) / FRICTION))
            }
            c.vel.set(dx * v, 0.6, dz * v)
          } else c.vel.set(vx, 0, vz)
          c.mode = 'phys'; c.landed = false
          c.spin = clamp((G.grab.x * vz - G.grab.z * vx) * -1.5 + (c.jitter - 0.5) * v * 0.3, -8, 8)
        }
        sync()
      } else if (P && e.type === 'pointerup') {
        if (P.c.where === 'pile') undoSkip()
        else if (P.deck) draw()
        else if (P.c.where === 'hand') play(P.c.id)
        else if (P.c.where === 'mat') {
          // 場の 1 番はそのまま読める。ほかの札は、順番が来るまで読めない
          if (order(false)[0] === P.c) startReading()
          else { P.c.vel.y += 2.6; P.c.bendX.v += 3; say(`「${P.c.data.title}」は ${order(false).indexOf(P.c) + 1} 番目。滑らせて前に出すと先に読める。`) }
        }
      }
    }
    root.addEventListener('pointerdown', down)
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerup', up)
    root.addEventListener('pointercancel', up)

    api.current = {
      draw: () => draw(), play, discard, read: startReading, finish: finishReading, close: closeReading, reset, undo: undoSkip,
      select: (d) => { if (!G.hand.length || G.reading) return; G.sel = G.sel < 0 ? (d > 0 ? 0 : G.hand.length - 1) : clamp(G.sel + d, 0, G.hand.length - 1); G.hover = -1; sfx.tick(G.sel); sync() },
      selected: () => (G.sel >= 0 ? G.hand[G.sel] ?? null : null),
    }

    // ---- 毎フレーム ----
    const padReader = new PadReader(() => rootRef.current), padRep = new DirRepeater(0.3, 0.16, 0.1)
    let padSeen = false
    const tp = new THREE.Vector3(), tq = new THREE.Quaternion(), qa = new THREE.Quaternion(), ax = new THREE.Vector3()
    const badgeFor: number[] = world.badges.map(() => -1)
    const badgeS = world.badges.map(() => new Spring(0, 0, 260, 15))
    const pts: THREE.Vector3[] = []
    const undoS = new Spring(0, 0, 240, 14)
    let raf = 0, last = performance.now()
    const t0 = last
    let dim = 0

    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000), t = (now - t0) / 1000
      last = now
      G.time = t
      if (root.clientWidth !== W || root.clientHeight !== H) resize()
      if (!W || !H) return

      const p = padReader.poll()
      if (p.connected !== padSeen) { padSeen = p.connected; setPad(p.connected) }
      if (p.connected) {
        const mv = padRep.step(p.dx, 0, dt)
        if (mv) { setInputKind('pad'); api.current?.select(mv.dx) }
        if (p.pressed(PAD.A)) { if (G.reading) finishReading(); else { const id = api.current?.selected(); if (id != null) play(id) } }
        if (p.pressed(PAD.B)) { if (G.reading) closeReading(); else { const id = api.current?.selected(); if (id != null) discard(id) } }
        if (p.pressed(PAD.X)) draw()
        if (p.pressed(PAD.LB)) undoSkip()
        if (p.pressed(PAD.Y)) startReading()
      }

      // カメラ: 卓を見下ろす。マウスでわずかに覗き込む
      const sway = RM ? 0 : 1
      camera.position.set(camBase.x + (G.pointer.nx * 0.16 + Math.sin(t * 0.21) * 0.05) * sway, camBase.y + G.pointer.ny * 0.1 * sway, camBase.z)
      camera.lookAt(camTarget)
      camera.updateMatrixWorld()
      camRight.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1); camFwd.setFromMatrixColumn(camera.matrixWorld, 2).negate()

      // 読んでいる間は卓の灯りを落とし、手元を照らす
      dim += ((G.reading ? 1 : 0) - dim) * Math.min(1, dt * (RM ? 30 : 4))
      world.lamp.intensity = (260 + (RM ? 0 : Math.sin(t * 1.7) * 5)) * (1 - dim * 0.72)
      world.hemi.intensity = 0.75 * (1 - dim * 0.5)
      world.readLight.intensity = dim * 16
      world.readLight.position.copy(camera.position).addScaledVector(camFwd, 0.6).addScaledVector(camUp, 0.5)
      world.handLight.position.copy(camera.position).addScaledVector(camFwd, 3.6).addScaledVector(camUp, -0.6)
      world.handLight.intensity = 44 * (1 - dim)

      // 持っているカード: 指の下へばねで付いてくる。速さで傾き、しなる
      const h = G.held
      if (h) {
        onPlane(HOLD_Y, hp)
        hp.x += G.grab.x; hp.z += G.grab.z
        G.samples.push({ t: now, x: hp.x, z: hp.z })
        if (G.samples.length > 12) G.samples.shift()
        // 画面の下 (手元) では手札の高さで持ち、卓の上へ運ぶにつれて卓の高さへ下ろす。どちらも指の真下
        const u01 = clamp((G.pointer.ny + (L.portrait ? 0.56 : 0.6)) / (L.portrait ? 0.3 : 0.36), 0, 1)
        const over = u01 * u01 * (3 - 2 * u01)
        G.over = over
        handPt.copy(ray.ray.origin).addScaledVector(ray.ray.direction, (L.portrait ? 9.3 : 6.7) - (L.portrait ? 1.7 : 0.8))
        hp.lerpVectors(handPt, hp, over)
        const k = 560, cdamp = 2 * 0.86 * Math.sqrt(k)
        let rest = dt
        while (rest > 0) {
          const s = Math.min(rest, 0.008)
          h.vel.x += ((hp.x - h.pos.x) * k - h.vel.x * cdamp) * s; h.vel.y += ((hp.y - h.pos.y) * k - h.vel.y * cdamp) * s; h.vel.z += ((hp.z - h.pos.z) * k - h.vel.z * cdamp) * s
          h.pos.addScaledVector(h.vel, s)
          rest -= s
        }
        const m = RM ? 0 : 1
        h.tiltX.target = clamp(h.vel.z * 0.055, -0.55, 0.55) * m; h.tiltZ.target = clamp(-h.vel.x * 0.055, -0.55, 0.55) * m
        h.bendX.target = clamp(Math.abs(h.vel.x) * 0.012, 0, 0.16) * m; h.bendY.target = clamp(Math.abs(h.vel.z) * 0.01, 0, 0.12) * m
        h.yaw += (0 - h.yaw) * Math.min(1, dt * 3)
        qFlat(h.yaw, true, tq)
        tq.premultiply(qa.setFromAxisAngle(Xaxis, 0.3))
        tmpQ2.copy(camera.quaternion).multiply(qa.setFromAxisAngle(Xaxis, -0.12))
        tq.slerpQuaternions(tmpQ2, tq, over)
        tq.premultiply(qa.setFromAxisAngle(Xaxis, h.tiltX.x)).premultiply(tmpQ.setFromAxisAngle(Zaxis, h.tiltZ.x))
        h.quat.slerp(tq, Math.min(1, dt * 22))
      }

      for (const c of cards) {
        if (c.mode === 'flight' && c.flight) {
          const f = c.flight
          f.t = Math.min(1, f.t + dt / f.dur)
          const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - Math.pow(-2 * f.t + 2, 3) / 2
          if (c.where !== 'air') target(c, f.p1, f.q1, t) // 行き先 (手札など) が動いても追いかける
          c.pos.lerpVectors(f.p0, f.p1, e)
          c.pos.y += Math.sin(Math.PI * f.t) * f.arc
          c.quat.slerpQuaternions(f.q0, f.q1, e)
          if (f.turns) c.quat.multiply(qa.setFromAxisAngle(Zaxis, e * f.turns * Math.PI * 2))
          c.bendX.target = Math.sin(Math.PI * f.t) * 0.05 * (f.arc > 0 ? 1 : 0)
          if (f.t >= 1) { c.flight = null; c.bendX.target = 0; c.vel.set(0, 0, 0); c.mode = 'spring'; f.done?.() }
        } else if (c.mode === 'phys') {
          const ry = restY(matCards().length)
          if (!c.landed) {
            c.vel.y -= GRAVITY * dt
            c.pos.addScaledVector(c.vel, dt)
            c.yaw += c.spin * dt
            c.tiltX.target = 0; c.tiltZ.target = 0
            qFlat(c.yaw, true, tq)
            tq.premultiply(qa.setFromAxisAngle(Xaxis, c.tiltX.x * 0.6)).premultiply(tmpQ.setFromAxisAngle(Zaxis, c.tiltZ.x * 0.6))
            c.quat.slerp(tq, Math.min(1, dt * 14))
            if (c.pos.y <= ry) {
              c.pos.y = ry; c.landed = true
              slap(c, clamp(Math.abs(c.vel.y) * 0.25, 0.3, 1.2))
              c.vel.y = 0
              // 着地した先に札があれば、少し押しのける
              for (const o of matCards()) {
                const d = Math.hypot(o.tx - c.pos.x, o.tz - c.pos.z)
                if (d < 0.95) { o.vel.y += 0.9; o.tyaw = clamp(o.tyaw + (o.jitter - 0.5) * 0.1, -0.2, 0.2); o.bendX.v += 1.6 }
              }
            }
          } else {
            const sp = Math.hypot(c.vel.x, c.vel.z)
            const dec = FRICTION * dt
            if (sp > dec) { c.vel.x *= (sp - dec) / sp; c.vel.z *= (sp - dec) / sp } else { c.vel.x = 0; c.vel.z = 0 }
            c.spin *= Math.exp(-4.6 * dt)
            c.pos.x += c.vel.x * dt; c.pos.z += c.vel.z * dt
            c.yaw += c.spin * dt
            // 卓の縁では跳ね返る
            if (c.pos.x < L.table.x0 + 0.5) { c.pos.x = L.table.x0 + 0.5; c.vel.x = Math.abs(c.vel.x) * 0.35; c.spin *= -0.5; slap(c, 0.4) }
            if (c.pos.x > L.table.x1 - 0.5) { c.pos.x = L.table.x1 - 0.5; c.vel.x = -Math.abs(c.vel.x) * 0.35; c.spin *= -0.5; slap(c, 0.4) }
            if (c.pos.z < L.table.z0 + 0.7) { c.pos.z = L.table.z0 + 0.7; c.vel.z = Math.abs(c.vel.z) * 0.35; c.spin *= -0.5; slap(c, 0.4) }
            if (c.pos.z > L.table.z1 + 1.6) { c.pos.z = L.table.z1 + 1.6; c.vel.z = 0 }
            c.quat.slerp(qFlat(c.yaw, true, tq), Math.min(1, dt * 18))
            if (sp < 0.08 && Math.abs(c.spin) < 0.25) { c.vel.set(0, 0, 0); settle(c) }
          }
        } else if (c.mode === 'spring') {
          target(c, tp, tq, t)
          const near = c.where === 'hand' || c.where === 'read'
          const k = near ? 190 : 260, zeta = RM ? 1 : near ? 0.62 : 0.8, cd = 2 * zeta * Math.sqrt(k)
          let rest = dt
          while (rest > 0) {
            const s = Math.min(rest, 0.008)
            c.vel.x += ((tp.x - c.pos.x) * k - c.vel.x * cd) * s; c.vel.y += ((tp.y - c.pos.y) * k - c.vel.y * cd) * s; c.vel.z += ((tp.z - c.pos.z) * k - c.vel.z * cd) * s
            c.pos.addScaledVector(c.vel, s)
            rest -= s
          }
          if (c.where !== 'hand' && c.where !== 'read' && c.pos.y < tp.y) { c.pos.y = tp.y; if (c.vel.y < 0) c.vel.y *= -0.25 }
          c.quat.slerp(tq, Math.min(1, dt * (near ? 11 : 14)))
          c.tiltX.target = 0; c.tiltZ.target = 0; c.bendX.target = 0; c.bendY.target = 0
          if (c.where === 'mat') c.yaw = c.tyaw
        }
        if (c !== h) { c.tiltX.step(dt); c.tiltZ.step(dt) } else { c.tiltX.step(dt); c.tiltZ.step(dt) }
        c.view.bend.set(RM ? 0 : c.bendX.step(dt), RM ? 0 : c.bendY.step(dt))
        c.view.group.position.copy(c.pos)
        c.view.group.quaternion.copy(c.quat)
        c.view.group.scale.setScalar(c.pop.step(dt))
      }

      // 読むとき: 紙面が蝶番で開く (行き過ぎて、ぱたんと戻る)
      if (G.reading) {
        const u = G.unfold.step(dt)
        const ang = (1 - u) * Math.PI * 0.999
        if (L.portrait) world.panel.hinge.rotation.set(ang, 0, 0); else world.panel.hinge.rotation.set(0, ang, 0)
        world.panel.el.dataset.open = u > 0.6 ? '1' : '0'
      }

      // 順路の糸と番号
      const ord = order()
      pts.length = 0
      if (ord.length) {
        const f = ord[0]
        pts.push(L.axis === 'x' ? new THREE.Vector3(L.mat.x0 + 0.1, 0, f.pos.z + 0.1) : new THREE.Vector3(f.pos.x, 0, L.mat.z0 + 0.1))
        for (const c of ord) pts.push(new THREE.Vector3(c.pos.x, 0, c.pos.z))
      }
      world.thread.update(pts, dt, !RM)
      world.badges.forEach((b, i) => {
        const c = ord[i]
        if (c && badgeFor[i] !== c.id) { badgeFor[i] = c.id; badgeS[i].snap(0) }
        if (!c) badgeFor[i] = -1
        badgeS[i].target = c ? 1 : 0
        const s = badgeS[i].step(dt)
        b.visible = s > 0.02
        if (c) { ax.set(CARD_W * 0.42, CARD_H * 0.47, 0.05).applyQuaternion(c.quat); b.position.copy(c.pos).add(ax); b.position.y += 0.12 }
        b.scale.setScalar(Math.max(0.001, s * (L.portrait ? 0.3 : 0.34)))
      })

      {
        const u = G.undo ? cards[G.undo.id] : null
        const on = !!u && undoable(u)
        undoS.target = on ? 1 : 0
        const s = undoS.step(dt)
        world.undoBadge.visible = s > 0.02
        if (u && s > 0.02) {
          world.undoBadge.position.copy(u.pos)
          world.undoBadge.position.y += 0.2
          world.undoBadge.position.z += L.portrait ? 0.52 : 0.5
          const k = s * (L.portrait ? 0.62 : 0.7) * (1 + (RM ? 0 : Math.sin(t * 4) * 0.04))
          world.undoBadge.scale.set(k, k * 0.5, 1)
        }
      }

      // 卓に刷る物差しは、中身が変わったときだけ描き直す
      if (G.overT > 0) { G.overT -= dt; if (G.overT <= 0) sync() }
      const sig = ord.map((c) => c.id).join(',')
      if (sig !== G.sig) { G.sig = sig; sync(); if (h && ord.includes(h)) sfx.tick(ord.indexOf(h) * 2) }
      const hv = h && ord.includes(h) ? h.id : -1
      const psig = `${sig}|${hv}|${G.deck.length}|${G.pile.length}|${G.overT > 0}|${L.portrait}|${cards.filter((c) => c.stamp === 'read').length}`
      if (psig !== G.printSig) {
        G.printSig = psig
        const blocks: MeterBlock[] = ord.map((c, i) => ({ minutes: c.data.minutes, n: i + 1, ghost: c.id === hv }))
        const used = blocks.reduce((n, b) => n + b.minutes, 0)
        drawTablePrint(world.tableCanvas, tableBase, L, { deck: G.deck.length, read: G.pile.filter((i) => cards[i].stamp === 'read').length, skipped: G.pile.filter((i) => cards[i].stamp === 'skip').length, budget: BUDGET, blocks, over: G.overT > 0 || used > BUDGET })
        world.tableTex.needsUpdate = true
      }

      renderer.render(world.scene, camera)
      cssRenderer.render(world.scene, camera)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      timers.forEach((id) => window.clearTimeout(id))
      window.clearTimeout(pressTimer)
      mq.removeEventListener('change', onMq)
      root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up)
      api.current = null
      cards.forEach((c) => { c.tex.dispose(); c.view.dispose() })
      backTex.dispose()
      world.dispose()
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); cssRenderer.domElement.remove()
      sfx.dispose()
    }
  }, [say])

  // ---- キーボード ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return
      const a = api.current
      if (!a) return
      const k = e.key
      if (k === 'Escape') { a.close(); return }
      if (ui.reading != null) { if (k === 'Enter') { e.preventDefault(); a.finish() } return }
      if ((e.target as Element | null)?.closest?.('button') && (k === 'Enter' || k === ' ')) return
      if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); a.select(k === 'ArrowLeft' ? -1 : 1) }
      else if (k === 'Enter' || k === 'ArrowUp') { const id = a.selected(); if (id != null) { e.preventDefault(); a.play(id) } }
      else if (k === 'Delete' || k === 'Backspace' || k === 'ArrowDown' || k.toLowerCase() === 'x') { const id = a.selected(); if (id != null) { e.preventDefault(); a.discard(id) } }
      else if (k.toLowerCase() === 'd') { e.preventDefault(); a.draw() }
      else if (k.toLowerCase() === 'z' || k.toLowerCase() === 'u') { e.preventDefault(); a.undo() }
      else if (k === ' ' || k.toLowerCase() === 'r') { e.preventDefault(); a.read() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.reading])

  const first = ui.order.length ? CARDS[ui.order[0]] : null
  const reading = ui.reading != null ? CARDS[ui.reading] : null
  const readIndex = ui.read + 1
  const allDone = ui.deck === 0 && ui.hand.length === 0 && ui.order.length === 0 && ui.reading == null && ui.read + ui.skipped > 0
  const K = ({ children }: { children: React.ReactNode }) => <kbd>{children}</kbd>

  return (
    <div ref={rootRef} className={`claude-tonights-hand ${reading ? 'is-reading' : ''} ${narrow ? 'is-narrow' : ''}`}>
      <div ref={cssHost} className="th-css" />
      <div ref={glHost} className="th-gl" />

      <header className="th-head th-ui">
        <p className="th-mag">月刊 よるの窓<span>あとで読む</span></p>
        <div className="th-tools">
          <button type="button" onClick={() => api.current?.reset()}>配り直す</button>
          <SoundToggle className="th-sound" />
        </div>
      </header>

      <p className={`th-msg th-ui ${msg.tone}`} role="status" key={msg.n}>{msg.text}</p>

      <button type="button" className="th-draw th-btn th-ui" onClick={() => api.current?.draw()} disabled={ui.deck === 0 || reading != null}>
        <b>山札から引く</b><small>手札 {ui.hand.length} / {HAND_MAX} 枚{keys && <> ・ <K>D</K></>}{input === 'pad' && <> ・ <K>X</K></>}</small>
      </button>
      <button type="button" className="th-read th-btn th-ui" onClick={() => api.current?.read()} disabled={!first || reading != null}>
        <b>{first ? '読み始める' : narrow ? '投げて場に出す' : '場に出すと読める'}</b>
        {!(narrow && !first) && <small>{first ? <>1 番「{first.title}」から{keys && !narrow && <> ・ <K>Space</K></>}{input === 'pad' && !narrow && <> ・ <K>Y</K></>}</> : 'カードを卓へ投げる'}</small>}
      </button>

      {!narrow && !reading && input !== 'touch' && (
        <p className="th-keys th-ui" aria-hidden>
          {input === 'pad' ? <><span><K>✚</K>選ぶ</span><span><K>A</K>出す</span><span><K>B</K>見送る</span>{ui.undo && <span className="is-new"><K>LB</K>見送りを取り消す</span>}</> : <><span><K>←</K><K>→</K>選ぶ</span><span><K>Enter</K>出す</span><span><K>Delete</K>見送る</span>{ui.undo && <span className="is-new"><K>Z</K>見送りを取り消す</span>}</>}
        </p>
      )}

      {allDone && (
        <div className="th-end th-ui">
          <p>今夜は {ui.read} 本を読み、{ui.skipped} 本を見送った。</p>
          <button type="button" onClick={() => api.current?.reset()}>もう一度配る</button>
        </div>
      )}

      {pageEl && createPortal(
        reading ? (
          <article className="th-article" key={reading.file}>
            <p className="th-kicker"><span>{reading.category}</span>{reading.minutes} 分で読める ・ 今夜の {readIndex} 本目</p>
            <h2>{reading.title}</h2>
            <p className="th-lead">{reading.summary}</p>
            {reading.body.map((p, i) => <p key={i} className="th-body">{p}</p>)}
            <div className="th-article-actions">
              <button type="button" className="go" onClick={() => api.current?.finish()}>読み終えた{keys && <K>Enter</K>}</button>
              <button type="button" onClick={() => api.current?.close()}>あとにする{keys && <K>Esc</K>}</button>
            </div>
          </article>
        ) : null,
        pageEl,
      )}
    </div>
  )
}
