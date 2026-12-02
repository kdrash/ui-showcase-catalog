import { canTakeWheel, isDemoActive, useDemoActive } from '../_shared/active'
import { useEffect, useRef, useState } from 'react'
import { Spring, clamp, damp, isTyping } from '../_shared/util'
import { DirRepeater, PAD, PadReader } from '../_shared/pad'
import { SoundToggle } from '../_shared/SoundToggle'
import { BAND_MAX, BAND_MIN, STATIONS } from './data'
import { Crt } from './crt'
import { drawScreen, fmt } from './draw'
import type { View } from './draw'
import { Radar } from './radar'
import { RadioAudio } from './audio'
import { clearFaceCache } from './face'
import './style.css'


type Phase = 'search' | 'ring' | 'say' | 'ask'
interface Line { who: 'op' | 'you' | 'sys'; text: string; fx?: () => void }
interface Call { st: number; phase: Exclude<Phase, 'search'>; queue: Line[]; line: Line | null; shown: number; hold: number; t: number }
interface Ui { phase: Phase; st: number; choices: { q: string; asked: boolean }[]; known: number[]; marked: number[]; say: string; spun: boolean; pad: boolean; tx: boolean }
interface Api { choose: (i: number) => void; advance: () => void; tuneTo: (i: number) => void; fine: (dir: number) => void }

const GEAR = 1 // ダイヤル 1 回転 = 1 MHz
/** つながっている間は、この幅までなら回しても切れない (声が遠くなるだけ)。手を離せば戻る */
const HOLD = 0.2
const MOUTH = [0, 1, 2, 1] as const

export default function FieldRadio() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const caseRef = useRef<HTMLDivElement>(null)
  const glassRef = useRef<HTMLDivElement>(null)
  const wheelRef = useRef<HTMLDivElement>(null)
  const rimRef = useRef<HTMLDivElement>(null)
  const radarRef = useRef<HTMLCanvasElement>(null)
  const memRef = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const [ui, setUi] = useState<Ui>({ phase: 'search', st: -1, choices: [], known: [0], marked: [], say: '', spun: false, pad: false, tx: false })

  useEffect(() => {
    const root = rootRef.current!, box = caseRef.current!, glass = glassRef.current!, wheel = wheelRef.current!, rim = rimRef.current!
    const crt = new Crt(glass), radar = new Radar(radarRef.current!), audio = new RadioAudio()
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    let RM = mq.matches
    const onMq = () => { RM = mq.matches }
    mq.addEventListener('change', onMq)

    const E = {
      f: 40.18, v: 0, auto: null as number | null, grace: 0, keyDir: 0, fineBtn: false, awayT: 0,
      drag: null as null | { id: number; ang: number; touch: boolean; last: number }, dragSpeed: 0,
      near: -1, clarity: 0, lockT: 0, cutT: 0, call: null as Call | null,
      known: new Set<number>([0]), marked: new Set<number>(), greeted: new Set<number>(), asked: STATIONS.map(() => new Set<number>()),
      power: 0, booted: false, roll: new Spring(0, 0, 60, 7), lockFlash: 0, memo: null as null | { st: number; t: number },
      spun: false, lastStep: 4018, atEnd: false,
    }
    const audible = (i: number) => !STATIONS[i].hidden || E.known.has(i) || E.marked.has(i)
    const nearest = () => {
      let bi = -1, bd = 9
      STATIONS.forEach((s, i) => { if (!audible(i)) return; const d = E.f - s.freq; if (Math.abs(d) < Math.abs(bd)) { bd = d; bi = i } })
      return { i: bi, d: bd }
    }
    const vibrate = (ms: number) => { try { if ((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) navigator.vibrate?.(ms) } catch { /* 無くてよい */ } }
    const shake = () => { if (!RM) box.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 260 }) }

    // ---- 交信 ----
    function next() {
      const C = E.call
      if (!C) return
      const l = C.queue.shift()
      if (!l) { C.phase = 'ask'; return }
      C.line = l; C.shown = 0; C.hold = 0; C.phase = 'say'
      l.fx?.()
    }
    function startCall(st: number) {
      const s = STATIONS[st], fresh = !E.known.has(st)
      E.known.add(st); E.marked.delete(st)
      const queue: Line[] = E.greeted.has(st) ? [{ who: 'op', text: s.again }] : s.hello.map((text) => ({ who: 'op' as const, text }))
      if (fresh) queue.push({ who: 'sys', text: `${fmt(s.freq)}「${s.topic}」の窓口を登録した。` })
      E.greeted.add(st)
      E.call = { st, phase: 'ring', queue, line: null, shown: 0, hold: 0, t: 0 }
      if (!E.drag) { E.f = s.freq; E.v = 0 }
      E.lockFlash = 1
      if (!RM) E.roll.x = 0.16
      audio.ring(); vibrate(30)
      if (fresh) {
        E.memo = { st, t: 0 }; audio.memo()
        // 記憶キーの列 (スマホでは横に流れる) を、新しいキーが見える所まで送る。列の中だけを動かす
        window.setTimeout(() => {
          const row = memRef.current, el = row?.querySelector<HTMLElement>(`[data-st="${st}"]`)
          if (row && el && row.scrollWidth > row.clientWidth) row.scrollTo({ left: el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior: RM ? 'auto' : 'smooth' })
        }, 60)
      }
    }
    function cutCall() {
      // 聞き終える前に離れても、教わった周波数は目盛りに残す
      E.call?.queue.forEach((l) => l.fx?.())
      E.call = null; E.lockT = 0; E.cutT = 0.9
      if (!RM) E.roll.x = -0.1
      audio.cut()
    }
    function advance() {
      const C = E.call
      if (!C || C.phase !== 'say' || !C.line) return
      if (C.shown < C.line.text.length) C.shown = C.line.text.length
      else if (C.queue.length) next()
    }
    function choose(i: number) {
      const C = E.call
      if (!C || C.phase === 'ring') return
      const qa = STATIONS[C.st].qa[i]
      if (!qa) return
      E.asked[C.st].add(i)
      C.queue.forEach((l) => l.fx?.()) // 話の途中で次の質問を送っても、教わった周波数は残す
      C.queue = [{ who: 'you', text: qa.q }, ...qa.a.map((text) => ({ who: 'op' as const, text }))]
      const m = qa.mark
      if (m != null && !E.known.has(m) && !E.marked.has(m)) C.queue.push({ who: 'sys', text: `「${STATIONS[m].topic}」は ${fmt(STATIONS[m].freq)}。目盛りに書き込んだ。`, fx: () => { E.marked.add(m); audio.memo() } })
      audio.key()
      next()
    }
    function tuneTo(i: number) {
      audio.key()
      E.drag = null; E.v = RM ? 0 : E.v
      // つながったことのある局へはぴったり戻る。まだの局は「その辺り」まで。最後の合わせ込みは自分の手で
      const f = STATIONS[i].freq, to = E.known.has(i) ? f : f + (E.f < f ? -0.11 : 0.11)
      if (RM) E.f = to; else E.auto = to
      E.grace = 0.4
    }
    function jump(dir: number) {
      const list = [...E.known].map((i) => ({ i, f: STATIONS[i].freq })).sort((a, b) => a.f - b.f)
      const ref = E.auto ?? E.f
      const hit = dir > 0 ? list.find((s) => s.f > ref + 0.005) : [...list].reverse().find((s) => s.f < ref - 0.005)
      if (hit) tuneTo(hit.i); else { audio.bump(); shake() }
    }
    function nudge(df: number, snap: boolean) {
      E.auto = null; E.v = 0; E.grace = 0.7; E.spun = true
      E.f = clamp(snap ? Math.round((E.f + df) * 100) / 100 : E.f + df, BAND_MIN, BAND_MAX)
    }
    api.current = { choose, advance, tuneTo, fine: (dir) => { E.fineBtn = dir !== 0; if (dir) { nudge(dir * 0.01, true); E.keyDir = dir; rep.prime(dir, 0) } else E.keyDir = 0 } }

    // ---- ダイヤルを指で回す ----
    const angleOf = (e: PointerEvent) => { const r = wheel.getBoundingClientRect(); const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); return { a: Math.atan2(dy, dx), r: Math.hypot(dx, dy) } }
    function down(e: PointerEvent) {
      if (e.button !== 0) return
      wheel.setPointerCapture(e.pointerId)
      E.drag = { id: e.pointerId, ang: angleOf(e).a, touch: e.pointerType !== 'mouse', last: performance.now() }
      E.auto = null; E.v = 0; E.dragSpeed = 0
      wheel.classList.add('is-held')
      e.preventDefault()
    }
    function move(e: PointerEvent) {
      const D = E.drag
      if (!D || e.pointerId !== D.id) return
      const p = angleOf(e)
      if (p.r < 16) { D.ang = p.a; return }
      let d = p.a - D.ang
      if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2
      D.ang = p.a
      const df = (d / (Math.PI * 2)) * GEAR
      const now = performance.now(), dtE = Math.max(4, now - D.last) / 1000
      D.last = now
      E.dragSpeed = E.dragSpeed * 0.6 + (df / dtE) * 0.4
      E.f += df
      if (Math.abs(df) > 0.0005) E.spun = true
    }
    function up(e: PointerEvent) {
      const D = E.drag
      if (!D || e.pointerId !== D.id) return
      E.drag = null
      wheel.classList.remove('is-held')
      E.v = RM || performance.now() - D.last > 90 ? 0 : clamp(E.dragSpeed, -5, 5)
    }
    wheel.addEventListener('pointerdown', down); wheel.addEventListener('pointermove', move); wheel.addEventListener('pointerup', up); wheel.addEventListener('pointercancel', up)
    const onWheel = (e: WheelEvent) => { if (!canTakeWheel(rootRef.current)) return; e.preventDefault(); nudge(Math.sign(e.deltaY) * 0.01 * clamp(Math.abs(e.deltaY) / 60, 1, 4), true) }
    root.addEventListener('wheel', onWheel, { passive: false })

    // ---- キーボード ----
    const rep = new DirRepeater(0.3, 0.07, 0.03)
    const onKey = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return
      const k = e.key
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault()
        const dir = k === 'ArrowLeft' ? -1 : 1
        if (!e.repeat) { nudge(dir * (e.shiftKey ? 0.1 : 0.01), true); E.keyDir = dir; rep.prime(dir, 0) }
      } else if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); jump(k === 'ArrowUp' ? 1 : -1) }
      else if (k === '1' || k === '2' || k === '3') choose(Number(k) - 1)
      else if (k === 'Enter' || k === ' ') { if ((e.target as Element | null)?.closest?.('button')) return; e.preventDefault(); advance() }
    }
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') E.keyDir = 0 }
    const onBlur = () => { E.keyDir = 0 }
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur)

    // ---- 毎フレーム ----
    const pad = new PadReader(() => rootRef.current)
    let padSeen = false, lastSig = '', cw = 0, ch = 0, portrait = false, fw = 0, fh = 0
    let raf = 0, last = performance.now()
    const t0 = last
    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = clamp((now - last) / 1000, 0, 0.05), t = Math.max(0, (now - t0) / 1000)
      last = now
      // 枠の大きさから全体の倍率を決める (筐体ごと拡大する)
      const rw = root.clientWidth, rh = root.clientHeight
      if (rw !== fw || rh !== fh) { fw = rw; fh = rh; if (rw && rh) root.style.setProperty('--s', (rw < 640 ? clamp(Math.min(rw / 390, rh / 800), 0.85, 1.3) : clamp(Math.min(rw / 1280, rh / 800), 0.7, 1.8)).toFixed(3)) }
      const w = glass.clientWidth, h = glass.clientHeight
      if (!w || !h) return
      if (w !== cw || h !== ch) {
        cw = w; ch = h
        portrait = root.clientWidth < 640
        crt.resize(w, h, Math.max(1, portrait ? Math.min(w / 284, h / 292) : Math.min(w / 416, h / 300)))
      }
      E.power = RM ? 1 : Math.min(1, E.power + dt / 0.55)
      if (!E.booted && (RM || t > 0.5)) { E.booted = true; if (RM) E.f = STATIONS[0].freq; else E.auto = STATIONS[0].freq }

      const p = pad.poll()
      if (p.connected !== padSeen) padSeen = p.connected
      if (p.connected) {
        if (p.lx) nudge(p.lx * Math.abs(p.lx) * 1.5 * dt, false)
        if (p.pressed(PAD.RB)) jump(1)
        if (p.pressed(PAD.LB)) jump(-1)
        if (p.pressed(PAD.A)) advance()
        if (p.pressed(PAD.X)) choose(0)
        if (p.pressed(PAD.Y)) choose(1)
        if (p.pressed(PAD.B)) choose(2)
      }
      const mv = rep.step(E.keyDir, 0, dt)
      if (mv && mv.repeat > 0) {
        // 画面の「上げる・下げる」は 1 目盛りずつ。局にぴったり合ったら、そこで止まる
        const on = E.fineBtn && STATIONS.some((s, i) => audible(i) && Math.abs(s.freq - E.f) < 0.004)
        if (on) E.keyDir = 0; else nudge(E.keyDir * (E.fineBtn ? 0.01 : mv.repeat > 22 ? 0.05 : mv.repeat > 9 ? 0.02 : 0.01), true)
      }

      // ダイヤルの重さ: 慣性で回り、局の近くでは吸い付いて、行き過ぎて戻る
      const n0 = nearest()
      if (E.drag) {
        E.dragSpeed *= Math.exp(-8 * dt)
        if (n0.i >= 0 && Math.abs(n0.d) < 0.03 && Math.abs(E.dragSpeed) < 0.22) E.f = damp(E.f, STATIONS[n0.i].freq, 12, dt)
      } else if (E.auto != null) {
        let rest = dt
        while (rest > 0) { const s = Math.min(rest, 0.008); E.v = clamp(E.v + (40 * (E.auto - E.f) - 10.5 * E.v) * s, -6, 6); E.f += E.v * s; rest -= s }
        if (Math.abs(E.auto - E.f) < 0.003 && Math.abs(E.v) < 0.05) { E.f = E.auto; E.v = 0; E.auto = null }
      } else {
        E.grace = Math.max(0, E.grace - dt)
        // 吸い付き: 局の近くで手を離すと自分で合う。交信中の局は、もっと遠くからでも戻る
        const inCall = E.call != null && n0.i === E.call.st
        const pull = E.keyDir === 0 && E.grace <= 0 && n0.i >= 0 && Math.abs(n0.d) < (inCall ? HOLD : 0.1) && Math.abs(E.v) < (inCall ? 3 : 1.1)
        let rest = dt
        while (rest > 0) {
          const s = Math.min(rest, 0.008)
          if (pull) E.v += (-170 * (E.f - STATIONS[n0.i].freq) - 15 * E.v) * s
          E.v *= Math.exp(-1.7 * s); E.f += E.v * s; rest -= s
        }
        if (pull && Math.abs(E.f - STATIONS[n0.i].freq) < 0.0012 && Math.abs(E.v) < 0.012) { E.f = STATIONS[n0.i].freq; E.v = 0 }
        else if (!pull && Math.abs(E.v) < 0.004) E.v = 0
      }
      if (E.f <= BAND_MIN || E.f >= BAND_MAX) {
        E.f = clamp(E.f, BAND_MIN, BAND_MAX)
        if (!E.atEnd) { E.atEnd = true; audio.bump(); shake(); vibrate(18) }
        E.v = -E.v * 0.3
        if (E.auto != null) E.auto = null
      } else if (E.f > BAND_MIN + 0.02 && E.f < BAND_MAX - 0.02) E.atEnd = false
      const stepN = Math.round(E.f * 100)
      if (stepN !== E.lastStep) { E.lastStep = stepN; audio.tick(); if (E.drag?.touch && stepN % 5 === 0) vibrate(3) }

      // 受信: いちばん近い局との差で、像の合い具合が決まる
      const n = nearest()
      const held = E.call != null && n.i === E.call.st
      const raw = n.i >= 0 ? Math.exp(-Math.pow(n.d / (held ? 0.13 : 0.06), 2)) : 0
      const near = raw > 0.012 ? n.i : -1
      if (near !== E.near) { E.near = near; E.clarity = Math.min(E.clarity, raw) }
      E.clarity = RM ? raw : damp(E.clarity, raw, raw > E.clarity ? 9 : 14, dt)
      audio.update(E.booted ? E.clarity : 1, n.i >= 0 ? n.d : 9)

      const locked = n.i >= 0 && Math.abs(n.d) < 0.013
      if (!E.call) {
        if (locked && Math.abs(E.v) < 0.15) { E.lockT += dt; if (E.lockT > (RM ? 0.05 : 0.3)) startCall(n.i) } else E.lockT = 0
      } else {
        // 少し回したくらいでは切れない。大きく離れたまま少し経つと切れる
        const far = n.i !== E.call.st || Math.abs(n.d) > HOLD
        E.awayT = far ? E.awayT + dt : 0
        if (far && (E.awayT > 0.3 || n.i !== E.call.st || Math.abs(n.d) > HOLD + 0.1)) { E.awayT = 0; cutCall() }
      }

      const C = E.call
      let talking: 'op' | 'you' | '' = ''
      if (C) {
        C.t += dt
        if (C.phase === 'ring') { if (C.t > (RM ? 0.05 : 0.5)) next() }
        else if (C.phase === 'say' && C.line) {
          const len = C.line.text.length
          if (C.shown < len) {
            const before = Math.floor(C.shown)
            C.shown = RM ? len : Math.min(len, C.shown + dt * 30)
            if (C.line.who !== 'sys') { talking = C.line.who; if (Math.floor(C.shown) !== before && Math.floor(C.shown) % 2 === 0) audio.blip(C.line.who === 'op' ? STATIONS[C.st].pitch : 12) }
          } else if (!C.queue.length) C.phase = 'ask' // 最後の行を言い終えたら、すぐ送信キーが点く
          else { C.hold += dt; if (C.hold > 0.6 + len * 0.055) next() }
        }
      }
      E.cutT = Math.max(0, E.cutT - dt)
      E.lockFlash = Math.max(0, E.lockFlash - dt * 2.6)
      if (E.memo) { E.memo.t += dt; if (E.memo.t > 2) E.memo = null }

      // 画面
      const known = STATIONS.map((_, i) => E.known.has(i)), marked = STATIONS.map((_, i) => E.marked.has(i)), aud = STATIONS.map((_, i) => audible(i))
      const mouth = MOUTH[Math.floor(t * 11) % 4]
      const view: View = {
        t, f: E.f, portrait, rm: RM, near: E.near, clarity: E.clarity, raw,
        status: !E.booted ? '起動' : E.cutT > 0 ? '交信断' : C ? (C.phase === 'ring' ? '着信' : Math.abs(n.d) > 0.05 ? '声が遠い' : '交信中') : raw > 0.4 ? '同調中' : '探索中',
        statusHot: !!C,
        line: C?.line ? { who: C.line.who, text: C.line.text, shown: Math.floor(C.shown), done: C.shown >= C.line.text.length } : null,
        asking: C?.phase === 'ask', inCall: !!C, callName: C ? `${STATIONS[C.st].unit} ${STATIONS[C.st].call}` : '',
        opMouth: talking === 'op' ? mouth : 0, youMouth: talking === 'you' ? mouth : 0,
        opBlink: (t + 1.3) % 3.4 < 0.11, youBlink: t % 4.1 < 0.11,
        known, marked, audible: aud, lockFlash: E.lockFlash, memo: E.memo, spun: E.spun,
      }
      drawScreen(crt.ctx, crt.W, crt.H, view)
      crt.present({ time: t, noise: RM ? 0.04 : 0.07 + (1 - E.clarity) * 0.38, roll: RM ? 0 : E.roll.step(dt), power: E.power, flash: RM ? 0 : E.lockFlash })
      radar.draw(E.f, t, dt, { known, marked, audible: aud, locked: C ? C.st : -1, rm: RM })
      rim.style.transform = `rotate(${(((E.f * 360) / GEAR) % 360).toFixed(2)}deg)`
      root.style.setProperty('--sig', E.clarity.toFixed(3))

      const ui2: Ui = {
        phase: C ? C.phase : 'search', st: C ? C.st : -1,
        choices: C && C.phase !== 'ring' ? STATIONS[C.st].qa.map((q, i) => ({ q: q.q, asked: E.asked[C.st].has(i) })) : [],
        known: [...E.known].sort((a, b) => a - b), marked: [...E.marked].sort((a, b) => a - b),
        say: C?.line ? `${C.line.who === 'op' ? STATIONS[C.st].call : C.line.who === 'you' ? 'あなた' : '機械'}: ${C.line.text}` : E.cutT > 0 ? '交信が切れた。' : '',
        spun: E.spun, pad: padSeen, tx: talking === 'you',
      }
      const sig = JSON.stringify(ui2)
      if (sig !== lastSig) { lastSig = sig; setUi(ui2) }
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      mq.removeEventListener('change', onMq)
      wheel.removeEventListener('pointerdown', down); wheel.removeEventListener('pointermove', move); wheel.removeEventListener('pointerup', up); wheel.removeEventListener('pointercancel', up)
      root.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur)
      api.current = null
      crt.dispose(); audio.dispose(); clearFaceCache()
    }
  }, [])

  const slots = STATIONS.map((s, i) => ({ s, i, known: ui.known.includes(i), marked: ui.marked.includes(i) })).filter((x) => !x.s.hidden || x.known || x.marked)
  const asking = ui.phase === 'ask' || ui.phase === 'say'
  const fineProps = (dir: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); api.current?.fine(dir) },
    onPointerUp: () => api.current?.fine(0), onPointerCancel: () => api.current?.fine(0), onLostPointerCapture: () => api.current?.fine(0),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  return (
    <div ref={rootRef} className={`claude-field-radio ph-${ui.phase} ${ui.tx ? 'is-tx' : ''}`}>
      <div className="fr-stage">
      <div ref={caseRef} className="fr-case">
        <header className="fr-plate">
          <p className="fr-name"><b>つばめ光 サポート窓口</b><span>支援無線 TF-8 ・ 用件の周波数に合わせると、担当につながる</span></p>
          <div className="fr-lamps" aria-hidden>
            <span className="rx"><i />受信</span>
            <span className="tx"><i />送信</span>
            <span className="mem">つながった窓口 <b>{ui.known.length}</b>/{slots.length}</span>
          </div>
          <SoundToggle className="fr-sound" />
        </header>

        <div className="fr-tube" onClick={() => api.current?.advance()}>
          <div ref={glassRef} className="fr-glass" />
          <div className="fr-glare" aria-hidden />
        </div>

        <div className="fr-keys" role="group" aria-label="送信キー">
          <span className="fr-label">質問を送る<small>送信キー</small></span>
          {[0, 1, 2].map((i) => {
            const c = asking ? ui.choices[i] : undefined
            return (
              <button key={`${ui.st}-${asking ? 'a' : 'n'}-${i}`} type="button" className={`fr-key ${c ? 'is-lit' : ''} ${c?.asked ? 'is-asked' : ''}`} style={{ ['--i' as string]: i }} disabled={!c} onClick={() => api.current?.choose(i)}>
                <em>{i + 1}</em>
                <span>{c ? c.q : i === 1 ? '窓口につながると質問が出る' : '― ― ―'}</span>
                {c?.asked && <small>済</small>}
              </button>
            )
          })}
        </div>

        <div className="fr-memory" role="group" aria-label="問い合わせ先">
          <span className="fr-label">問い合わせ先<small>押すと、その辺りまで回る</small></span>
          <div ref={memRef} className="fr-memrow">
            {slots.map(({ s, i, known, marked }) => (
              <button key={`${i}-${known ? 'k' : 'u'}`} type="button" data-st={i} className={`fr-mem ${known ? 'is-known' : ''} ${marked ? 'is-marked' : ''} ${ui.st === i ? 'is-on' : ''}`} onClick={() => api.current?.tuneTo(i)}>
                <span>{s.topic}</span><b>{known || marked ? fmt(s.freq) : `${Math.floor(s.freq)}?.??`}</b>
              </button>
            ))}
          </div>
        </div>

        <div className="fr-wheelbox">
          <button type="button" className="fr-fine dn" aria-label="周波数を少し下げる" {...fineProps(-1)}>◀<small>下げる</small></button>
          <button type="button" className="fr-fine up" aria-label="周波数を少し上げる" {...fineProps(1)}>▶<small>上げる</small></button>
          <i className="fr-index" aria-hidden />
          <div ref={wheelRef} className="fr-wheel" role="slider" aria-label="同調ダイヤル" aria-valuemin={BAND_MIN} aria-valuemax={BAND_MAX} aria-valuenow={ui.st >= 0 ? STATIONS[ui.st].freq : undefined} aria-valuetext={ui.st >= 0 ? `${fmt(STATIONS[ui.st].freq)} ${STATIONS[ui.st].unit}` : '探索中'} tabIndex={0}>
            <div ref={rimRef} className="fr-rim"><i /><i /><i /></div>
            <div className="fr-shade" aria-hidden />
            <div className="fr-hub"><canvas ref={radarRef} /></div>
            {!ui.spun && <p className="fr-hint" aria-hidden><span>↺</span>回して合わせる<span>↻</span></p>}
          </div>
          <p className="fr-guide" aria-hidden>
            {ui.pad
              ? <><kbd>L</kbd>回す<kbd>X</kbd><kbd>Y</kbd><kbd>B</kbd>送信<kbd>A</kbd>次へ<kbd>LB</kbd><kbd>RB</kbd>記憶</>
              : <><kbd>←</kbd><kbd>→</kbd>回す<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd>送信<kbd>Enter</kbd>次へ<kbd>↑</kbd><kbd>↓</kbd>記憶</>}
          </p>
        </div>
      </div>
      </div>
      <p className="fr-sr" role="status" aria-live="polite">{ui.say}</p>
    </div>
  )
}
