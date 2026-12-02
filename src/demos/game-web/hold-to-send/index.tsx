import { isDemoActive, useDemoActive } from '../_shared/active'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buzz, clamp, useInputKind } from '../_shared/util'
import { PAD, PadReader } from '../_shared/pad'
import { sfx } from '../_shared/sfx'
import { SoundToggle } from '../_shared/SoundToggle'
import './style.css'


const PEOPLE = [
  { id: 'mikami', label: '三上 (営業)', count: 1, ext: false },
  { id: 'kishimoto', label: '岸本 @ 外部', count: 1, ext: true },
  { id: 'design', label: 'デザイン部 12 名', count: 12, ext: false },
  { id: 'all', label: '全社 214 名', count: 214, ext: false },
]
const FILE = '見積書_10月_v3.pdf'
const BODY0 = '岸本さま\n\nお世話になっております。しおみ印刷の汐見です。\n10 月分の見積書を添付いたします。ご確認のうえ、金曜までにお返事をいただけますと幸いです。\n\n汐見'

type SegKey = 'to' | 'subject' | 'file' | 'body'
interface Seg { key: SegKey; name: string; dur: number; start: number; /** 実際に押す秒数 (ゆっくり読む分と、壁を割る分を含む) */ need: number; detail: string; warn?: string; wall?: { kind: 'soft' | 'hard'; text: string } }
type Phase = 'idle' | 'holding' | 'draining' | 'sent' | 'discarded'
interface Ui { phase: Phase; action: 'send' | 'discard' | null; seg: number; done: number; wall: 'none' | 'hit' | 'cracked' | 'blocked' }

const WALL_AT = 0.45 // 区間のこの位置に壁が立つ
const EXT_SPEED = 0.62, WALL_SEC = 1.25
const SEG_REF: Record<SegKey, number> = { to: 0, subject: 1, file: 2, body: 3 }

export default function HoldToSend() {
  const rootRef = useRef<HTMLDivElement>(null)
  useDemoActive(rootRef)
  const sendRef = useRef<HTMLButtonElement>(null)
  const trashRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const fingerRef = useRef<HTMLDivElement>(null)
  const input = useInputKind()
  const [finger, setFinger] = useState<{ x: number; y: number; n: number } | null>(null)

  const [to, setTo] = useState<string[]>(['mikami', 'kishimoto'])
  const [subject, setSubject] = useState('10 月分の見積書をお送りします')
  const [file, setFile] = useState(false)
  const [body, setBody] = useState(BODY0)
  const [ui, setUi] = useState<Ui>({ phase: 'idle', action: null, seg: -1, done: 0, wall: 'none' })
  const [undo, setUndo] = useState(0)
  const [saved, setSaved] = useState(0)
  const [burst, setBurst] = useState(0)

  // --- 重さ (押す時間) は中身から決まる ---
  const timeline = useMemo(() => {
    const picked = PEOPLE.filter((p) => to.includes(p.id))
    const heads = picked.reduce((n, p) => n + p.count, 0)
    const ext = picked.filter((p) => p.ext)
    const mentions = /添付|同封/.test(body)
    const segs: Omit<Seg, 'start' | 'need'>[] = [
      {
        key: 'to', name: '宛先', dur: 0.3 + 0.27 * Math.log2(1 + heads) + ext.length * 0.7,
        detail: heads === 0 ? '宛先がありません' : `${heads} 名${ext.length ? ` (うち社外 ${ext.length})` : ''}`,
        warn: ext.length ? '社外の宛先が入っています。ゆっくり読み返します。' : heads > 100 ? `${heads} 名に届きます。` : undefined,
        wall: heads === 0 ? { kind: 'hard', text: '宛先がありません。送信できません。' } : undefined,
      },
      { key: 'subject', name: '件名', dur: 0.32, detail: subject.trim() ? `「${subject.trim()}」` : '空です', wall: subject.trim() ? undefined : { kind: 'hard', text: '件名が空です。送信できません。' } },
      {
        key: 'file', name: '添付', dur: 0.34, detail: file ? `${FILE} (240 KB)` : 'なし',
        wall: !file && mentions ? { kind: 'soft', text: '本文に「添付」とありますが、ファイルがありません。押し続けると、このまま送ります。' } : undefined,
      },
      { key: 'body', name: '本文', dur: 0.3 + Math.min(0.7, body.length / 420), detail: `${body.replace(/\s/g, '').length} 字` },
    ]
    let t = 0, need = 0
    const out: Seg[] = segs.map((s) => {
      // 社外の宛先はゆっくり読む。添付忘れの壁は、割るまで押し続ける時間がかかる
      const n = s.dur / (s.key === 'to' && ext.length ? EXT_SPEED : 1) + (s.wall?.kind === 'soft' ? WALL_SEC : 0)
      const r = { ...s, start: t, need: n }
      t += s.dur; need += n
      return r
    })
    return { segs: out, total: t, need, blocked: out.some((s) => s.wall?.kind === 'hard'), heads, ext: ext.length }
  }, [to, subject, file, body])
  const weight = clamp(Math.round((timeline.need - 1.0) / 0.85), 1, 5)

  const live = useRef({ timeline, action: null as 'send' | 'discard' | null, holding: false, p: 0, wallHp: 1, blockT: 0, phase: 'idle' as Phase, source: '' })
  live.current.timeline = timeline

  const start = useCallback((action: 'send' | 'discard', source: string) => {
    const L = live.current
    if (L.phase === 'sent' || L.phase === 'discarded') return
    if (L.holding) return
    if (L.action && L.action !== action && L.p > 0) return
    L.action = action; L.holding = true; L.source = source; L.blockT = 0
    L.phase = 'holding'
    sfx.open()
  }, [])
  const release = useCallback((source?: string) => {
    const L = live.current
    if (!L.holding) return
    if (source && L.source !== source) return
    L.holding = false
    if (L.phase === 'holding') { L.phase = 'draining'; sfx.cancel() }
  }, [])
  const reset = useCallback(() => {
    const L = live.current
    L.action = null; L.holding = false; L.p = 0; L.wallHp = 1; L.phase = 'idle'
    setUi({ phase: 'idle', action: null, seg: -1, done: 0, wall: 'none' })
    setUndo(0)
  }, [])

  // --- 毎フレーム: ゲージを進める / 巻き戻す ---
  useEffect(() => {
    const root = rootRef.current!
    const padReader = new PadReader(() => rootRef.current)
    let raf = 0, last = performance.now(), lastUi = '', lastDone = 0, rumbleT = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const L = live.current
      const { segs, total } = L.timeline

      const p = padReader.poll()
      if (p.connected) {
        if (p.pressed(PAD.A)) start('send', 'pad')
        if (p.released(PAD.A)) release('pad')
        if (p.pressed(PAD.Y)) start('discard', 'pad')
        if (p.released(PAD.Y)) release('pad')
      }

      let wall: Ui['wall'] = 'none'
      let segIdx = -1
      const T = L.action === 'discard' ? 1.9 : total
      if (L.phase === 'holding' || L.phase === 'draining') {
        if (L.action === 'send') {
          segIdx = segs.findIndex((s) => L.p < s.start + s.dur)
          if (segIdx < 0) segIdx = segs.length - 1
          const seg = segs[segIdx]
          if (L.holding) {
            const wallPos = seg.start + seg.dur * WALL_AT
            const speed = seg.key === 'to' && L.timeline.ext ? EXT_SPEED : 1
            const next = L.p + dt * speed
            if (seg.wall && L.wallHp > 0 && next >= wallPos) {
              L.p = wallPos
              if (seg.wall.kind === 'hard') {
                wall = 'blocked'
                if (L.blockT === 0) { sfx.warn(); buzz([40, 50, 40]) }
                L.blockT += dt
                if (L.blockT > 0.85) { L.holding = false; L.phase = 'draining'; sfx.bump() }
              } else {
                wall = 'hit'
                if (L.wallHp === 1) { sfx.warn(); buzz(45) }
                L.wallHp = Math.max(0, L.wallHp - dt / WALL_SEC)
                if (L.wallHp === 0) { sfx.bump(); buzz([20, 30, 60]) }
              }
            } else {
              L.p = Math.min(total, next)
              if (seg.wall?.kind === 'soft' && L.wallHp === 0) wall = 'cracked'
            }
          } else {
            L.p = Math.max(0, L.p - dt * 2.7)
            L.wallHp = Math.min(1, L.wallHp + dt * 1.5)
          }
        } else if (L.action === 'discard') {
          if (L.holding) L.p = Math.min(T, L.p + dt * (1 - 0.55 * Math.pow(L.p / T, 2)))
          else L.p = Math.max(0, L.p - dt * 3.2)
        }

        if (L.p >= T && L.holding) {
          L.holding = false
          L.phase = L.action === 'send' ? 'sent' : 'discarded'
          sfx.success()
          buzz([30, 40, 90])
          padReader.rumble(180, 0.9, 0.9)
          setBurst((b) => b + 1)
          setUndo(L.action === 'send' ? 5 : 0)
          root.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-7px, 5px)' }, { transform: 'translate(6px, -4px)' }, { transform: 'translate(-3px, 2px)' }, { transform: 'translate(0,0)' }], { duration: 320 })
        } else if (L.p <= 0 && !L.holding && L.phase === 'draining') {
          L.phase = 'idle'; L.action = null; L.wallHp = 1
        }
      }

      // 見た目に渡す値
      const frac = T > 0 ? L.p / T : 0
      root.style.setProperty('--p', frac.toFixed(4))
      root.style.setProperty('--wall', L.wallHp.toFixed(3))
      let done = 0
      segs.forEach((s, i) => {
        const g = L.action === 'send' ? clamp((L.p - s.start) / s.dur, 0, 1) : 0
        root.style.setProperty(`--g${i}`, g.toFixed(4))
        root.style.setProperty(`--w${i}`, (s.dur / total).toFixed(4))
        if (g >= 1) done = i + 1
      })
      if (L.action === 'send' && L.phase !== 'sent') {
        if (done > lastDone) { sfx.tick(done * 2); buzz(14) }
        lastDone = done
      } else if (L.phase === 'idle') lastDone = 0

      // 押している間、ボタンは力がこもって震える
      const btn = L.action === 'discard' ? trashRef.current : sendRef.current
      const other = L.action === 'discard' ? sendRef.current : trashRef.current
      if (other) other.style.transform = ''
      if (btn) {
        const amp = L.holding ? (wall === 'hit' || wall === 'blocked' ? 5 : 0.6 + frac * (L.action === 'discard' ? 4.5 : 2.4)) : 0
        btn.style.transform = amp ? `translate(${((Math.random() - 0.5) * amp).toFixed(1)}px, ${((Math.random() - 0.5) * amp + 3).toFixed(1)}px) scale(${(0.985 - frac * 0.015).toFixed(3)})` : ''
      }
      if (cardRef.current) {
        const amp = L.action === 'discard' && L.holding ? frac * 5 : 0
        cardRef.current.style.transform = amp ? `translate(${((Math.random() - 0.5) * amp).toFixed(1)}px, ${((Math.random() - 0.5) * amp).toFixed(1)}px) rotate(${((Math.random() - 0.5) * amp * 0.12).toFixed(2)}deg)` : ''
      }
      if (L.holding && p.connected) { rumbleT -= dt; if (rumbleT <= 0) { rumbleT = 0.09; padReader.rumble(90, frac * 0.5, 0.15 + frac * 0.5) } }

      const next: Ui = { phase: L.phase, action: L.action, seg: L.phase === 'holding' || L.phase === 'draining' ? segIdx : -1, done, wall }
      const sig = JSON.stringify(next)
      if (sig !== lastUi) { lastUi = sig; setUi(next) }
    }
    raf = requestAnimationFrame(loop)

    // Ctrl + Enter を押し続けても送信できる
    const down = (e: KeyboardEvent) => { if (!isDemoActive(rootRef.current)) return; if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!e.repeat) start('send', 'chord') } }
    const up = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === 'Control' || e.key === 'Meta') release('chord') }
    const blur = () => release()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); sfx.dispose() }
  }, [release, start])

  // 送信後 5 秒は取り消せる
  useEffect(() => {
    if (ui.phase !== 'sent' || undo <= 0) return
    const id = window.setTimeout(() => setUndo((u) => u - 1), 1000)
    return () => window.clearTimeout(id)
  }, [ui.phase, undo])

  const holdProps = (action: 'send' | 'discard') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      if (e.pointerType !== 'mouse') {
        // 指で隠れるので、進み具合は指のまわりの輪に出す
        const r = rootRef.current!.getBoundingClientRect()
        setFinger((f) => ({ x: e.clientX - r.left, y: e.clientY - r.top, n: (f?.n ?? 0) + 1 }))
        buzz(8)
      }
      start(action, 'pointer')
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      const el = fingerRef.current
      if (!el || e.pointerType === 'mouse') return
      const r = rootRef.current!.getBoundingClientRect()
      el.style.left = `${e.clientX - r.left}px`
      el.style.top = `${e.clientY - r.top}px`
    },
    onPointerUp: () => { release('pointer'); setFinger(null) },
    onPointerCancel: () => { release('pointer'); setFinger(null) },
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) start(action, 'key') } },
    onKeyUp: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') release('key') },
    onBlur: () => release('key'),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })

  const { segs } = timeline
  const sending = ui.action === 'send' && (ui.phase === 'holding' || ui.phase === 'draining')
  const cur = sending && ui.seg >= 0 ? segs[ui.seg] : null
  const locked = ui.phase !== 'idle'
  let message = '送信は長押し。押している間に、宛先から順に読み返します。'
  let tone = ''
  if (ui.phase === 'draining') { message = ui.wall === 'blocked' || (cur?.wall?.kind === 'hard') ? (cur?.wall?.text ?? '送信できません。') : '離したので取り消しました。'; tone = cur?.wall?.kind === 'hard' ? 'is-bad' : '' }
  else if (ui.action === 'discard' && ui.phase === 'holding') { message = '下書きを破棄します。元に戻せない操作なので、長く押します。'; tone = 'is-bad' }
  else if (ui.wall === 'blocked') { message = cur?.wall?.text ?? ''; tone = 'is-bad' }
  else if (ui.wall === 'hit') { message = cur?.wall?.text ?? ''; tone = 'is-warn' }
  else if (cur) { message = `${cur.name}を読み返しています — ${cur.detail}`; if (cur.warn) { message = `${cur.name}: ${cur.warn}`; tone = 'is-warn' } }

  const segState = (i: number) => {
    const s = segs[i]
    if (!sending && ui.phase !== 'sent') return s.wall ? (s.wall.kind === 'hard' ? 'bad' : 'warn') : s.warn ? 'warn' : 'wait'
    if (ui.phase === 'sent' || ui.done > i) return 'ok'
    if (ui.seg === i) return ui.wall === 'blocked' ? 'bad' : ui.wall === 'hit' ? 'hit' : 'now'
    return 'wait'
  }
  const rowClass = (k: SegKey) => `hs-row s-${segState(SEG_REF[k])} ${segs[SEG_REF[k]].wall ? `has-wall wk-${segs[SEG_REF[k]].wall!.kind}` : ''} ${ui.wall === 'cracked' && ui.seg === SEG_REF[k] ? 'is-cracked' : ''}`
  const wallEl = (k: SegKey) => (segs[SEG_REF[k]].wall ? <span className="hs-wall" aria-hidden><i /><i /><i /><i /><i /><i /></span> : null)
  const gv = (k: SegKey) => ({ ['--g' as string]: `var(--g${SEG_REF[k]})` })

  return (
    <div ref={rootRef} className={`claude-hold-to-send phase-${ui.phase} act-${ui.action ?? 'none'} wall-${ui.wall}`}>
      <div className="hs-danger" />
      <aside className="hs-rail">
        <b className="hs-brand">しおみメール</b>
        <ul>
          <li>受信トレイ<span>12</span></li>
          <li className="is-on">下書き<span>3</span></li>
          <li>送信済み</li>
          <li>ゴミ箱</li>
        </ul>
        <div className="hs-legend">
          <p>押す長さのきまり</p>
          <dl>
            <dt><i style={{ width: '14%' }} /></dt><dd>下書き保存 — 押すだけ</dd>
            <dt><i style={{ width: '48%' }} /></dt><dd>送信 — 宛先が多いほど長い</dd>
            <dt><i className="red" style={{ width: '82%' }} /></dt><dd>破棄 — いちばん長く、重い</dd>
          </dl>
        </div>
      </aside>

      <main className="hs-main">
        <div ref={cardRef} className="hs-card">
          <header className="hs-head"><h2>新しいメッセージ</h2><SoundToggle className="hs-sound" /></header>

          <div className={rowClass('to')} style={gv('to')}>
            <span className="hs-mark" /><label>宛先</label>
            <div className="hs-chips">
              {PEOPLE.map((p) => (
                <button key={p.id} type="button" disabled={locked} className={`${to.includes(p.id) ? 'is-on' : ''} ${p.ext ? 'is-ext' : ''}`} aria-pressed={to.includes(p.id)}
                  onClick={() => { setTo((t) => (t.includes(p.id) ? t.filter((x) => x !== p.id) : [...t, p.id])); sfx.tick(p.count > 10 ? -4 : 3) }}>
                  {p.label}
                </button>
              ))}
            </div>
            {wallEl('to')}
          </div>
          <div className={rowClass('subject')} style={gv('subject')}>
            <span className="hs-mark" /><label htmlFor="hs-subject">件名</label>
            <input id="hs-subject" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={locked} placeholder="件名を入れる" />
            {wallEl('subject')}
          </div>
          <div className={rowClass('file')} style={gv('file')}>
            <span className="hs-mark" /><label>添付</label>
            <div className="hs-chips">
              <button type="button" disabled={locked} className={`hs-file ${file ? 'is-on' : ''}`} aria-pressed={file} onClick={() => { setFile((f) => !f); sfx.tick(5) }}>
                {file ? `${FILE} ・ 240 KB` : `＋ ${FILE} を付ける`}
              </button>
            </div>
            {wallEl('file')}
          </div>
          <div className={`${rowClass('body')} hs-bodyrow`} style={gv('body')}>
            <span className="hs-mark" /><label htmlFor="hs-body">本文</label>
            <textarea id="hs-body" value={body} onChange={(e) => setBody(e.target.value)} disabled={locked} />
          </div>

          <footer className="hs-foot">
            {/* 狭い画面: 読み返しの物差しは、指に隠れないようボタンの外に出す */}
            <div className="hs-strip" aria-hidden>
              {segs.map((s, i) => <i key={s.key} className={`seg st-${segState(i)} ${s.wall ? `has-wall wk-${s.wall.kind}` : ''}`} style={{ flexGrow: s.need, ['--g' as string]: `var(--g${i})` }}><b /><span>{s.name}</span></i>)}
            </div>
            <p className={`hs-msg ${tone}`} role="status">{input === 'touch' && ui.phase === 'idle' ? '送信は、親指で押したまま。押している間に、宛先から順に読み返します。' : message}</p>
            <div className="hs-actions">
              <button ref={trashRef} type="button" className="hs-btn hs-trash" disabled={ui.phase === 'sent' || ui.phase === 'discarded'} {...holdProps('discard')}>
                <i className="fill" /><span>破棄<small>長押し 1.9 秒</small></span>
              </button>
              <button type="button" className="hs-btn hs-save" disabled={locked} onClick={() => { setSaved((s) => s + 1); sfx.tick(7) }}>
                <span key={saved} className={saved ? 'pop' : ''}>{saved ? '保存しました' : '下書き保存'}<small>押すだけ</small></span>
              </button>
              <button ref={sendRef} type="button" className="hs-btn hs-send" disabled={ui.phase === 'sent' || ui.phase === 'discarded'} {...holdProps('send')}>
                <span className="hs-gauge" aria-hidden>
                  {segs.map((s, i) => <i key={s.key} className={`seg st-${segState(i)} ${s.wall ? `has-wall wk-${s.wall.kind}` : ''}`} style={{ flexGrow: s.need, ['--g' as string]: `var(--g${i})` }}><b /></i>)}
                </span>
                <span className="hs-send-label">送信<small>{timeline.blocked ? 'このままでは送れません' : `長押し ${timeline.need.toFixed(1)} 秒`}</small></span>
                <span className="hs-weight" aria-label={`重さ ${weight}`}>{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= weight ? 'on' : ''} />)}</span>
              </button>
            </div>
          </footer>
        </div>

        {(ui.phase === 'sent' || ui.phase === 'discarded') && (
          <div className="hs-result" key={ui.phase}>
            <div className="hs-stamp">{ui.phase === 'sent' ? '送信' : '破棄'}</div>
            <p>{ui.phase === 'sent' ? `${timeline.heads} 名に送信しました。` : '下書きを破棄しました。'}</p>
            {ui.phase === 'sent' && undo > 0
              ? <button type="button" onClick={() => { sfx.cancel(); reset() }}>取り消す ({undo})</button>
              : <button type="button" onClick={() => { sfx.tick(); reset() }}>もう一度ためす</button>}
          </div>
        )}
        {burst > 0 && (ui.phase === 'sent' || ui.phase === 'discarded') && (
          <div className="hs-burst" key={burst} aria-hidden>
            {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 20 + (i % 3) * 7}deg`, ['--d' as string]: `${90 + ((i * 53) % 110)}px`, ['--s' as string]: 0.6 + ((i * 37) % 10) / 10 }} />)}
          </div>
        )}
      </main>

      {finger && (ui.phase === 'holding' || ui.phase === 'draining') && (
        <div ref={fingerRef} key={finger.n} className={`hs-finger ${ui.action === 'discard' ? 'is-discard' : ''} ${ui.wall !== 'none' ? `w-${ui.wall}` : ''}`} style={{ left: finger.x, top: finger.y }} aria-hidden>
          <div className="ring"><svg viewBox="-60 -60 120 120"><g transform="rotate(-90)"><circle r="50" className="bg" /><circle r="50" className="fg" pathLength={1} /></g></svg></div>
          <b>{ui.action === 'discard' ? '破棄' : cur ? cur.name : ''}</b>
        </div>
      )}

      <aside className="hs-hud">
        <p className="hs-hud-title">読み返し</p>
        <ol>
          {segs.map((s, i) => (
            <li key={s.key} className={`st-${segState(i)}`} style={{ ['--g' as string]: `var(--g${i})` }}>
              <span className="dot" />
              <b>{s.name}<small>{s.wall?.kind === 'hard' ? '止まる' : `${s.need.toFixed(1)} 秒`}</small></b>
              <span className="detail">{s.detail}</span>
              {(s.wall || s.warn) && <em>{s.wall ? s.wall.text : s.warn}</em>}
              <i className="bar" />
            </li>
          ))}
        </ol>
        <div className="hs-total">
          <span>押す長さ</span><b>{timeline.blocked ? '—' : timeline.need.toFixed(1)}<small>秒</small></b>
          <p>宛先 {timeline.heads} 名。{timeline.ext ? '社外を含むので、宛先はゆっくり読みます。' : '人数が増えるほど長くなります。'}</p>
        </div>
      </aside>
    </div>
  )
}
