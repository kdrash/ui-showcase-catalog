import { canTakeWheel, isDemoActive, useDemoActive } from '../_shared/active'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as RPointerEvent } from 'react'
import { clamp, isTyping } from '../_shared/util'
import { PAD, PadReader } from '../_shared/pad'
import { SoundToggle } from '../_shared/SoundToggle'
import { CRUISE, STATIONS } from './data'
import { createWorld } from './world'
import { drawRadar } from './radar'
import { Music } from './music'
import './style.css'


type Wheel = 'closed' | 'hold' | 'sticky' | 'flash'
interface Ui { st: number; track: number; mode: 'play' | 'pause'; gas: boolean; rev: boolean; seek: '' | 'next' | 'hop' | 'back'; wheel: Wheel; stars: number; slam: number; pop: null | { n: number; st: number; from: number; to: number }; banner: null | { n: number; st: number; km: string }; pad: boolean }
interface Api { toggle: () => void; gas: (on: boolean) => void; rev: (on: boolean) => void; next: () => void; station: (i: number) => void; step: (d: number) => void; wheel: (w: Wheel) => void; rate: (n: number) => void }

const N = STATIONS.length
/** ペダルを 1 回押したときに進む・戻る道のり (m) */
const HOP = 100
const badgeAngle = (i: number) => -90 + (i * 360) / N

export default function CruiseFm() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const glRef = useRef<HTMLDivElement>(null)
  const radarRef = useRef<HTMLCanvasElement>(null)
  const nextRef = useRef<HTMLElement>(null)
  const odoRef = useRef<HTMLSpanElement>(null)
  const speedRef = useRef<HTMLElement>(null)
  const api = useRef<Api | null>(null)
  const hold = useRef<{ id: number; x: number; y: number; moved: boolean; t: number } | null>(null)
  const [ui, setUi] = useState<Ui>({ st: 0, track: 0, mode: 'play', gas: false, rev: false, seek: '', wheel: 'closed', stars: 0, slam: 0, pop: null, banner: null, pad: false })

  useEffect(() => {
    const root = rootRef.current!, radar = radarRef.current!
    const world = createWorld(glRef.current!), music = new Music()
    const rc = radar.getContext('2d')!
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    let RM = mq.matches
    const onMq = () => { RM = mq.matches }
    mq.addEventListener('change', onMq)

    const G = {
      s: 60, v: 0, mode: 'play' as 'play' | 'pause', gas: false, rev: false, seek: null as number | null, seekKind: 'next' as 'next' | 'hop', back: null as number | null, gasT: 0, revT: 0,
      st: 0, prog: STATIONS.map(() => ({ track: 0, pos: 0 })), stats: STATIONS.map((_, i) => 24 + ((i * 17) % 30)), stars: {} as Record<string, number>,
      wheel: 'closed' as Wheel, flashT: 0, hiss: 0, slam: 0, km: 0, lapKm: 0,
      pop: null as null | { n: number; st: number; from: number; to: number; t: number }, banner: null as null | { n: number; st: number; km: string; t: number },
      n: 0, stepKey: '',
    }
    const len = (st: number, tr: number) => STATIONS[st].tracks[tr].len
    const starKey = () => `${G.st}:${G.prog[G.st].track}`

    function trackEnd() {
      const P = G.prog[G.st], st = STATIONS[G.st]
      const from = G.stats[G.st]
      G.stats[G.st] = Math.min(100, from + 9)
      G.pop = { n: ++G.n, st: G.st, from, to: G.stats[G.st], t: 0 }
      P.track = (P.track + 1) % st.tracks.length
      world.hop(RM ? 0 : 2.4, RM ? 0 : -1.4)
      if (P.track === 0) { G.pop = null; G.banner = { n: ++G.n, st: G.st, km: (G.lapKm / 1000).toFixed(1), t: 0 }; G.lapKm = 0; music.fanfare(st.root) } else music.cut()
    }
    /** 道のりを ds だけ進める (負なら戻る)。実際に進めた分を返す */
    function advance(ds: number) {
      const P = G.prog[G.st]
      P.pos += ds
      if (ds >= 0) { while (P.pos >= len(G.st, P.track)) { P.pos -= len(G.st, P.track); trackEnd() } return ds }
      while (P.pos < 0) {
        if (P.track === 0) { const over = P.pos; P.pos = 0; G.v = 0; G.rev = false; music.bump(); return ds - over }
        P.track--; P.pos += len(G.st, P.track)
      }
      return ds
    }
    const remain = () => len(G.st, G.prog[G.st].track) - G.prog[G.st].pos
    const setStation = (i: number) => {
      i = ((i % N) + N) % N
      if (i === G.st) return
      G.st = i; G.hiss = 1; G.slam++; G.seek = null; G.back = null
      world.hop(RM ? 0 : 1.2)
    }
    api.current = {
      toggle: () => { G.mode = G.mode === 'play' ? 'pause' : 'play'; G.seek = null; G.back = null; if (G.mode === 'pause') music.brake() },
      // ペダルは、押し続ければ早送り・巻き戻し。ぽんと 1 回押しただけなら、100 m ぶん一気に進む・戻る
      gas: (on) => {
        const now = performance.now()
        if (on) { if (!G.gas) { G.gasT = now; G.seek = null; G.back = null } G.gas = true }
        else { if (G.gas && now - G.gasT < 280) { G.seek = G.s + HOP; G.seekKind = 'hop' } G.gas = false }
      },
      rev: (on) => {
        const now = performance.now()
        if (on) { if (!G.rev) { G.revT = now; G.seek = null; G.back = null } G.rev = true }
        else { if (G.rev && now - G.revT < 280) G.back = G.s - HOP; G.rev = false }
      },
      next: () => { G.seek = G.s + remain() + 0.5; G.seekKind = 'next'; G.back = null; G.mode = 'play' },
      station: setStation,
      step: (d) => { setStation(G.st + d); G.wheel = G.wheel === 'closed' || G.wheel === 'flash' ? 'flash' : G.wheel; G.flashT = 1.1 },
      wheel: (w) => { G.wheel = w },
      rate: (n) => { const k = starKey(); G.stars[k] = G.stars[k] === n ? 0 : n; music.star(n) },
    }

    const onKey = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return
      const k = e.key, a = api.current!
      if (k === 'ArrowUp' || k === 'w') { e.preventDefault(); a.gas(true) }
      else if (k === 'ArrowDown' || k === 's') { e.preventDefault(); a.rev(true) }
      else if (e.repeat) return
      else if (k === ' ') { if ((e.target as Element | null)?.closest?.('button')) return; e.preventDefault(); a.toggle() }
      else if (k === 'ArrowLeft' || k === 'q') { e.preventDefault(); a.step(-1) }
      else if (k === 'ArrowRight' || k === 'e') { e.preventDefault(); a.step(1) }
      else if (k === 'n') a.next()
      else if (k === 'Enter') { if ((e.target as Element | null)?.closest?.('button')) return; a.next() }
      else if (k === 'Escape') a.wheel('closed')
      else if (k >= '1' && k <= '5') a.rate(Number(k))
    }
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'ArrowUp' || e.key === 'w') api.current?.gas(false); if (e.key === 'ArrowDown' || e.key === 's') api.current?.rev(false) }
    const onBlur = () => { G.gas = false; G.rev = false }
    let wheelT = 0
    const onWheel = (e: WheelEvent) => { if (!canTakeWheel(rootRef.current)) return; e.preventDefault(); const now = performance.now(); if (now - wheelT < 260) return; wheelT = now; api.current?.step(e.deltaY > 0 ? 1 : -1) }
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur)
    root.addEventListener('wheel', onWheel, { passive: false })

    const pad = new PadReader(() => rootRef.current)
    let padSeen = false, lastSig = '', raf = 0, last = performance.now(), W = 0, H = 0, lastNext = '', lastOdo = '', lastSpeed = '', radarSize = 0
    const t0 = last
    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      const dt = clamp((now - last) / 1000, 0.001, 0.05), t = Math.max(0, (now - t0) / 1000)
      last = now
      if (root.clientWidth !== W || root.clientHeight !== H) { W = root.clientWidth; H = root.clientHeight; if (W && H) { world.setSize(W, H); root.style.setProperty('--s', (W < 640 ? clamp(Math.min(W / 390, H / 800), 0.85, 1.3) : clamp(Math.min(W / 1280, H / 800), 0.8, 1.8)).toFixed(3)) } }
      if (!W || !H) return

      const p = pad.poll()
      padSeen = p.connected
      let padGas = false, padRev = false
      if (p.connected) {
        padGas = p.held(PAD.RT); padRev = p.held(PAD.LT)
        if (p.pressed(PAD.A)) api.current?.toggle()
        if (p.pressed(PAD.Y)) api.current?.next()
        if (p.pressed(PAD.RB) || p.pressed(PAD.RIGHT)) api.current?.step(1)
        if (p.pressed(PAD.LB) || p.pressed(PAD.LEFT)) api.current?.step(-1)
      }
      const gas = G.gas || padGas, rev = G.rev || padRev

      // 速さ: 流す / 止まる / 踏む / 下がる / 次の印まで踏み込む
      const target = G.seek != null ? CRUISE * 5.2 : G.back != null ? -CRUISE * 4.2 : rev ? -CRUISE * 2.2 : gas ? CRUISE * 2.8 : G.mode === 'pause' ? 0 : CRUISE
      const rate = RM ? 400 : G.back != null ? 70 : target > G.v ? (G.seek != null ? 70 : 17) : 32
      const pv = G.v
      G.v += clamp(target - G.v, -rate * dt, rate * dt)
      let ds = G.v * dt
      if (G.seek != null && G.s + ds >= G.seek) { ds = G.seek - G.s; G.seek = null }
      if (G.back != null && (G.s + ds <= G.back || G.s + ds < world.route.base + 30)) { ds = Math.min(0, G.back - G.s); G.back = null; G.v = 0 }
      if (ds < 0 && G.s + ds < world.route.base + 30) { ds = 0; G.v = 0 }
      const want = ds
      ds = advance(ds)
      if (ds !== want) G.back = null // 曲の頭まで戻りきった
      G.s += ds
      if (ds > 0) { G.km += ds; G.lapKm += ds }

      // 音: 拍は道のりで進む
      const st = STATIONS[G.st], P = G.prog[G.st]
      const stepLen = CRUISE / ((st.bpm / 60) * 4), idx = Math.floor(P.pos / stepLen)
      const key = `${G.st}:${P.track}:${idx}`
      if (key !== G.stepKey) {
        G.stepKey = key
        if (Math.abs(G.v) > 1) {
          music.step(st, P.track, idx, G.seek != null ? 0.5 : 1)
          if (!RM && st.kick[((idx % 16) + 16) % 16] === 'x' && Math.abs(G.v) < 30) world.hop(0.42)
        }
      }
      G.hiss = Math.max(0, G.hiss - dt * 2.6)
      music.update(G.v, G.hiss)

      if (G.wheel === 'flash') { G.flashT -= dt; if (G.flashT <= 0) G.wheel = 'closed' }
      if (G.pop) { G.pop.t += dt; if (G.pop.t > 3.4) G.pop = null }
      if (G.banner) { G.banner.t += dt; if (G.banner.t > 4.6) G.banner = null }

      // 次の印 3 つ
      const marks: number[] = []
      let m = G.s + remain(), tr = P.track
      for (let i = 0; i < 3; i++) { marks.push(m); tr = (tr + 1) % st.tracks.length; m += len(G.st, tr) }
      world.update(dt, t, { s: G.s, speed: G.v, accel: (G.v - pv) / dt, pal: st.pal, accent: st.color, marks, braking: target < G.v - 0.5 || (G.mode === 'pause' && !gas && !rev), rm: RM, orbit: G.banner && !RM ? 0.5 : 0 })

      const rs = radar.clientWidth
      if (rs) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2), px = Math.round(rs * dpr)
        if (px !== radarSize) { radarSize = px; radar.width = radar.height = px }
        drawRadar(rc, px, { route: world.route, s: G.s, x: world.pose.x, z: world.pose.z, yaw: world.pose.yaw, marks, color: st.color, t, frac: P.pos / len(G.st, P.track), rm: RM })
      }
      const nx = `${Math.max(0, Math.round(remain() / 10) * 10)}`
      if (nx !== lastNext && nextRef.current) { lastNext = nx; nextRef.current.textContent = nx }
      const od = (G.km / 1000).toFixed(2).padStart(6, '0')
      if (od !== lastOdo && odoRef.current) { lastOdo = od; odoRef.current.textContent = od }
      const sp = `${G.v < -0.5 ? '−' : ''}${(Math.abs(G.v) / CRUISE).toFixed(1)}`
      if (sp !== lastSpeed && speedRef.current) { lastSpeed = sp; speedRef.current.textContent = sp }

      const u: Ui = {
        st: G.st, track: P.track, mode: G.mode, gas, rev, seek: G.seek != null ? G.seekKind : G.back != null ? 'back' : '', wheel: G.wheel, stars: G.stars[starKey()] ?? 0, slam: G.slam,
        pop: G.pop && { n: G.pop.n, st: G.pop.st, from: G.pop.from, to: G.pop.to }, banner: G.banner && { n: G.banner.n, st: G.banner.st, km: G.banner.km }, pad: padSeen,
      }
      const sig = JSON.stringify(u)
      if (sig !== lastSig) { lastSig = sig; setUi(u) }
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      mq.removeEventListener('change', onMq)
      window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur)
      root.removeEventListener('wheel', onWheel)
      api.current = null
      world.dispose(); music.dispose()
    }
  }, [])

  // ---- ラジオの輪: 押したまま方向へ滑らせて離す。押すだけなら開いたままになる ----
  const radioDown = (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    hold.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, t: performance.now() }
    api.current?.wheel('hold')
  }
  const radioMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const h = hold.current
    if (!h || h.id !== e.pointerId) return
    const dx = e.clientX - h.x, dy = e.clientY - h.y
    if (Math.hypot(dx, dy) < 30) return
    h.moved = true
    const a = (Math.atan2(dy, dx) * 180) / Math.PI
    api.current?.station(Math.round((a + 90) / (360 / N)))
  }
  const radioUp = (e: RPointerEvent<HTMLButtonElement>) => {
    const h = hold.current
    if (!h || h.id !== e.pointerId) return
    hold.current = null
    if (e.pointerType === 'mouse') e.currentTarget.blur() // マウスで使ったあと、Space がこのボタンに取られないように
    api.current?.wheel(h.moved || performance.now() - h.t > 450 ? 'closed' : 'sticky')
  }
  const holdProps = (fn: (on: boolean) => void) => ({
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); fn(true) },
    onPointerUp: (e: RPointerEvent<HTMLButtonElement>) => { fn(false); if (e.pointerType === 'mouse') e.currentTarget.blur() }, onPointerCancel: () => fn(false), onLostPointerCapture: () => fn(false),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(true) } },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') fn(false) },
    onBlur: () => fn(false), onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  const st = STATIONS[ui.st], tr = st.tracks[ui.track]
  const open = ui.wheel !== 'closed'
  const popSt = ui.pop ? STATIONS[ui.pop.st] : null
  const state = ui.seek === 'next' ? { k: 'ff', label: '次の曲へ とばし中' } : ui.seek === 'hop' ? { k: 'ff', label: `${HOP} m 先へ` } : ui.seek === 'back' ? { k: 'rw', label: `${HOP} m 戻る` } : ui.rev ? { k: 'rw', label: '巻き戻し中' } : ui.gas ? { k: 'ff', label: '早送り中' } : ui.mode === 'pause' ? { k: 'pause', label: '一時停止' } : { k: 'play', label: '再生中' }

  return (
    <div ref={rootRef} className={`claude-cruise-fm is-${ui.mode} ${open ? 'is-wheel' : ''} ${ui.gas || ui.seek === 'next' || ui.seek === 'hop' ? 'is-fast' : ''} ${ui.rev || ui.seek === 'back' ? 'is-rev' : ''}`} style={{ ['--acc' as string]: st.color, ['--ink' as string]: st.ink } as CSSProperties}>
      <div ref={glRef} className="cf-gl" />
      <div className="cf-haze" aria-hidden />
      {st.rain && <div className="cf-rain" aria-hidden />}

      <div className="cf-hud">
      <header className="cf-now">
        <p className="cf-chip"><i>{st.glyph}</i><span>{st.name}</span><em>{ui.track + 1}/{st.tracks.length}</em></p>
        <p className={`cf-state s-${state.k}`}><i aria-hidden><b /><b /><b /><b /></i>{state.label}<em>×<b ref={speedRef}>0.0</b></em></p>
        <h2 className="cf-ol" key={`${ui.st}-${ui.track}`}>{tr.title}</h2>
        <p className="cf-artist cf-ol">{tr.artist}</p>
        <p className="cf-next cf-ol">次の曲まで <b ref={nextRef}>0</b> m</p>
      </header>

      <div className="cf-top">
        <div className="cf-stars" role="group" aria-label="この曲の評価">
          {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={n <= ui.stars ? 'on' : ''} aria-label={`星 ${n}`} aria-pressed={n <= ui.stars} onClick={() => api.current?.rate(n)}>★</button>)}
        </div>
        <SoundToggle className="cf-sound" />
        <p className="cf-odo cf-ol"><span ref={odoRef}>000.00</span><small>km 聴いた</small></p>
      </div>

      {ui.pop && popSt && (
        <div className="cf-stat" key={`pop-${ui.pop.n}`} style={{ ['--from' as string]: `${ui.pop.from}%`, ['--to' as string]: `${ui.pop.to}%`, ['--c' as string]: popSt.color } as CSSProperties}>
          <b className="cf-ol">{popSt.stat}</b><span><i /></span><em className="cf-ol">＋</em>
        </div>
      )}

      {ui.slam > 0 && <p className="cf-slam cf-ol" key={`slam-${ui.slam}`} aria-hidden>{st.name}<small>{st.tag}</small></p>}

      <button type="button" className="cf-radar" aria-label="次の曲まで飛ばす" onClick={() => api.current?.next()}>
        <canvas ref={radarRef} />
        <span className="cf-ol">▶| 次の曲へ</span>
      </button>

      <div className={`cf-wheel ${open ? 'is-open' : ''} ${ui.wheel === 'sticky' ? 'is-sticky' : ''}`} onClick={() => api.current?.wheel('closed')} aria-hidden={!open}>
        <div className="cf-ring">
          {STATIONS.map((s, i) => (
            <button key={s.id} type="button" tabIndex={open ? 0 : -1} className={`cf-badge ${i === ui.st ? 'is-on' : ''}`} style={{ ['--a' as string]: `${badgeAngle(i)}deg`, ['--i' as string]: i, ['--c' as string]: s.color, ['--k' as string]: s.ink } as CSSProperties}
              onClick={(e) => { e.stopPropagation(); api.current?.station(i); api.current?.wheel('closed') }} aria-label={s.name}>
              <i>{s.glyph}</i><span>{s.name}</span>
            </button>
          ))}
          <p className="cf-hub cf-ol">{st.name}<small>{st.tag}</small></p>
        </div>
      </div>

      <nav className="cf-pedals" aria-label="再生の操作">
        <button type="button" className="cf-pedal rev" aria-label="巻き戻し (押している間バックする)" {...holdProps((on) => api.current?.rev(on))}><b>◀◀</b><span>バック</span><small>巻き戻し</small><i>押す −{HOP} m<u> ・ 長押しで続く</u></i></button>
        <button type="button" className="cf-pedal brake" onClick={(e) => { api.current?.toggle(); if (e.detail > 0) e.currentTarget.blur() }}><b>{ui.mode === 'pause' ? '▶' : '❚❚'}</b><span>{ui.mode === 'pause' ? '発進' : 'ブレーキ'}</span><small>{ui.mode === 'pause' ? '再生' : '一時停止'}</small></button>
        <button type="button" className="cf-pedal radio" aria-label="局を変える" onPointerDown={radioDown} onPointerMove={radioMove} onPointerUp={radioUp} onPointerCancel={radioUp} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.current?.wheel(open ? 'closed' : 'sticky') } }} onContextMenu={(e) => e.preventDefault()}><b>{st.glyph}</b><span>ラジオ</span><small>局を変える</small></button>
        <button type="button" className="cf-pedal gas" aria-label="早送り (押している間踏み込む)" {...holdProps((on) => api.current?.gas(on))}><b>▶▶</b><span>アクセル</span><small>早送り</small><i>押す ＋{HOP} m<u> ・ 長押しで続く</u></i></button>
      </nav>

      <p className="cf-keys" aria-hidden>
        {ui.pad
          ? <><kbd>RT</kbd>早送り<kbd>LT</kbd>巻き戻し<kbd>A</kbd>再生 / 停止<kbd>LB</kbd><kbd>RB</kbd>局<kbd>Y</kbd>次の曲</>
          : <><kbd>↑</kbd>早送り<kbd>↓</kbd>巻き戻し<kbd>Space</kbd>再生 / 停止<kbd>←</kbd><kbd>→</kbd>局<kbd>N</kbd>次の曲<kbd>1</kbd>–<kbd>5</kbd>星</>}
      </p>

      {ui.banner && (
        <div className="cf-banner" key={`banner-${ui.banner.n}`} role="status">
          <p className="cf-ol big">一周 完走！</p>
          <p className="cf-ol sub">{STATIONS[ui.banner.st].name} を {ui.banner.km} km</p>
          <p className="cf-ol gain">{STATIONS[ui.banner.st].stat} ＋</p>
        </div>
      )}
 </div>
      <p className="cf-sr" role="status" aria-live="polite">{st.name}、{tr.title}、{tr.artist}。{ui.mode === 'pause' ? '停車中' : '走行中'}</p>
    </div>
  )
}
