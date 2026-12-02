import { useEffect, useRef, type MouseEvent } from 'react'
import { useGoogleFonts } from '../_shared/fonts'
import { DIGITS, NAME } from './OneLineScroll.data'

/**
 * One Line Scroll:ページ全体を一本のペン線が描く。
 * - 最初に名前を一筆書きで書き(イントロ)、そのまま CTA の下線 → 見出しの罫線 → 手書きの 01/02/03 →
 *   区切り線 → リストの印 → 最後にメールアドレスを丸で囲む、までを一本のパスとしてつなぐ。
 * - パスは DOM 要素の位置から組み立てる (Catmull-Rom → 3次ベジェ)。サイズが変わったら作り直す。
 * - スクロール位置 → 「画面の 62% の高さ」までに届いている線の長さ を求め、stroke-dashoffset をそこへ追従させる。
 *   線の先にはペン先の点が付き、読む速さに少し遅れてついてくる。
 * - window ではなく内側のスクロールコンテナの scrollTop / clientHeight を使う。狭い幅は @container で切り替え。
 */

type Pt = [number, number, number]
type Cubic = [number, number, number, number, number, number, number, number]

const NARROW = 640

const CSS = `
.ols-root{--paper:#f3efe6;--ink:#16171b;--mute:#6f6b63;--line:#2a3dcc;--col:240px;--pad:64px;container-type:size;position:relative;overflow:hidden;width:100%;height:100%;background:var(--paper);color:var(--ink);font:400 19px/1.62 "Newsreader",Georgia,serif;font-optical-sizing:auto;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.ols-root,.ols-root *{box-sizing:border-box;margin:0;padding:0}
.ols-root ::selection{background:var(--line);color:var(--paper)}
.ols-root .ols-scroll{position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;outline:none}
.ols-root .ols-page{position:relative;min-height:100%}
.ols-root a{color:inherit;text-decoration:none}
.ols-root .ink{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:0}
.ols-root .ink svg{position:absolute;left:0;top:0;overflow:visible}
.ols-root .wrap{position:relative;z-index:1;max-width:1180px;margin:0 auto;padding:0 var(--pad)}
.ols-root .caps{font-size:13px;font-weight:500;letter-spacing:.2em;text-transform:uppercase;font-variant-numeric:lining-nums}
.ols-root .hdr{display:flex;justify-content:space-between;align-items:baseline;padding:34px 0}
.ols-root .mark{font:italic 400 22px/1 "Newsreader",Georgia,serif;letter-spacing:.02em}
.ols-root nav a{margin-left:34px;color:var(--mute);transition:color .3s}
.ols-root nav a:hover,.ols-root nav a:focus-visible{color:var(--ink)}
.ols-root .hero{padding:6cqh 0 0;min-height:calc(100cqh - 100px)}
.ols-root .sig{width:min(100%,1060px);aspect-ratio:7.2;margin-left:-4px}
.ols-root .hero-row{display:grid;grid-template-columns:var(--col) 1fr;margin-top:76px;align-items:start}
.ols-root .who h1{font:500 13px/1.5 "Newsreader",Georgia,serif;letter-spacing:.2em;text-transform:uppercase}
.ols-root .who .role{color:var(--mute);margin-top:10px;max-width:15em;line-height:1.7}
.ols-root .lead{font-size:clamp(28px,3.05cqw,40px);line-height:1.2;font-weight:350;letter-spacing:-.012em;max-width:19.5em}
.ols-root .cta{display:flex;gap:44px;margin-top:44px;flex-wrap:wrap}
.ols-root .cta a{font:italic 400 22px/1 "Newsreader",Georgia,serif;padding:10px 0 12px;transition:color .3s}
.ols-root .cta a:hover,.ols-root .cta a:focus-visible{color:var(--line)}
.ols-root section{padding:170px 0 0}
.ols-root .grid{display:grid;grid-template-columns:var(--col) 1fr}
.ols-root .grid>.body{grid-column:2}
.ols-root h2{color:var(--mute);margin:56px 0 64px}
.ols-root .svc .item{display:grid;grid-template-columns:var(--col) 1fr;min-height:120px}
.ols-root .svc .item+.item{margin-top:76px}
.ols-root .svc .item>div{grid-column:2}
.ols-root .num{display:block;color:var(--line);margin-bottom:12px}
.ols-root h3{font-weight:400;letter-spacing:-.01em}
.ols-root .svc h3{font-size:clamp(30px,3cqw,40px);line-height:1.12}
.ols-root .svc p{color:var(--mute);margin-top:14px;max-width:32em}
.ols-root .how{display:grid;grid-template-columns:1fr 1fr;column-gap:120px;row-gap:84px}
.ols-root .how h3{font-size:25px;line-height:1.25;margin-bottom:10px}
.ols-root .how p{color:var(--mute);font-size:18px;max-width:22em}
.ols-root .about p{font-size:clamp(24px,2.3cqw,30px);line-height:1.32;font-weight:350;max-width:24em;letter-spacing:-.008em}
.ols-root .about ul{list-style:none;margin-top:56px}
.ols-root .about li{padding:13px 0;max-width:36em}
.ols-root .contact .big{font-size:clamp(36px,4.6cqw,60px);line-height:1.08;font-weight:350;letter-spacing:-.02em;max-width:13em}
.ols-root .links{margin-top:80px}
.ols-root .links>div{display:grid;grid-template-columns:150px 1fr;align-items:baseline;padding:10px 0}
.ols-root .links span{color:var(--mute)}
.ols-root .links a{justify-self:start;font-size:21px;transition:color .3s}
.ols-root .links a:hover,.ols-root .links a:focus-visible{color:var(--line)}
.ols-root .links .em a{font-size:clamp(26px,2.6cqw,34px);font-style:italic}
.ols-root .links .em{padding:22px 0 34px}
.ols-root .foot{padding:200px 0 56px;color:var(--mute);font-size:15px}
.ols-root a:focus-visible{outline:1.5px solid var(--line);outline-offset:6px;border-radius:2px}
@container (max-width:1000px){
 .ols-root .wrap{--pad:44px;--col:180px}
 .ols-root .how{column-gap:64px}
}
@container (max-width:${NARROW}px){
 .ols-root .wrap{--pad:28px;--col:0px;font-size:18px}
 .ols-root .hdr{padding:24px 0}
 .ols-root nav{display:none}
 .ols-root .hero{padding-top:4cqh;min-height:0}
 .ols-root .sig{width:100%;margin-left:0}
 .ols-root .hero-row{display:block;margin-top:44px}
 .ols-root .who{display:flex;flex-direction:column;margin-bottom:30px}
 .ols-root .lead{font-size:27px}
 .ols-root .cta{gap:34px;margin-top:34px}
 .ols-root section{padding-top:120px}
 .ols-root .grid,.ols-root .svc .item{display:block}
 .ols-root h2{margin:40px 0 44px}
 .ols-root .svc .item{padding-top:58px;min-height:0}
 .ols-root .svc .item+.item{margin-top:56px}
 .ols-root .svc h3{font-size:30px}
 .ols-root .how{display:block}
 .ols-root .how>div+div{margin-top:44px}
 .ols-root .how h3{padding-right:26px}
 .ols-root .how p{padding-right:26px}
 .ols-root .about p{font-size:24px}
 .ols-root .about ul{margin-top:36px}
 .ols-root .about li{padding:11px 0 11px 30px}
 .ols-root .contact .big{font-size:36px}
 .ols-root .links{margin-top:56px}
 .ols-root .links>div{grid-template-columns:1fr;padding:8px 0}
 .ols-root .links .em{padding:14px 0 26px}
 .ols-root .links .em span{margin-bottom:18px}
 .ols-root .links .em a{font-size:25px}
 .ols-root .foot{padding-top:140px}
}
`

/** 署名のフォント単位の点列。狭いときは2行組 */
function nameUnits(m: boolean): Pt[] {
  const p = NAME.a.slice()
  if (!m) return p.concat(NAME.conn, NAME.b.map((q) => [q[0] + NAME.bx, q[1], q[2]] as Pt))
  return p.concat(
    NAME.mconn,
    NAME.b.slice(2).map((q, i) => [q[0] + NAME.mh, q[1] + NAME.mv, i === 0 ? 1 : q[2]] as Pt),
  )
}

/** centripetal Catmull-Rom → 3次ベジェ [x0,y0,c1x,c1y,c2x,c2y,x1,y1] */
function toCubics(P: Pt[]): Cubic[] {
  const out: Cubic[] = []
  const n = P.length
  for (let i = 0; i < n - 1; i++) {
    const p1 = P[i], p2 = P[i + 1]
    const p0 = i > 0 && !p1[2] ? P[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]]
    const p3 = i < n - 2 && !p2[2] ? P[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]]
    const d1 = Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) || 1e-3
    const d2 = Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1])) || 1e-3
    const d3 = Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1])) || 1e-3
    const m1x = d2 * ((p1[0] - p0[0]) / d1 - (p2[0] - p0[0]) / (d1 + d2)) + (p2[0] - p1[0])
    const m1y = d2 * ((p1[1] - p0[1]) / d1 - (p2[1] - p0[1]) / (d1 + d2)) + (p2[1] - p1[1])
    const m2x = d2 * ((p3[0] - p2[0]) / d3 - (p3[0] - p1[0]) / (d2 + d3)) + (p2[0] - p1[0])
    const m2y = d2 * ((p3[1] - p2[1]) / d3 - (p3[1] - p1[1]) / (d2 + d3)) + (p2[1] - p1[1])
    out.push([p1[0], p1[1], p1[0] + m1x / 3, p1[1] + m1y / 3, p2[0] - m2x / 3, p2[1] - m2y / 3, p2[0], p2[1]])
  }
  return out
}
const f1 = (v: number) => Math.round(v * 10) / 10
function dOf(C: Cubic[], a: number, b: number) {
  let d = 'M' + f1(C[a][0]) + ' ' + f1(C[a][1])
  for (let i = a; i < b; i++) {
    const c = C[i]
    d += 'C' + f1(c[2]) + ' ' + f1(c[3]) + ' ' + f1(c[4]) + ' ' + f1(c[5]) + ' ' + f1(c[6]) + ' ' + f1(c[7])
  }
  return d
}
const ss = (a: number, b: number, x: number) => {
  x = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

const stop = (e: MouseEvent) => e.preventDefault()

export function OneLineScroll() {
  useGoogleFonts('family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..500')
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)

  const jump = (id: string) => (e: MouseEvent) => {
    e.preventDefault()
    const sc = scrollRef.current, page = pageRef.current
    const el = page?.querySelector<HTMLElement>('.s-' + id)
    if (!sc || !page || !el) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    sc.scrollTo({ top: el.getBoundingClientRect().top - page.getBoundingClientRect().top - 24, behavior: smooth ? 'smooth' : 'auto' })
  }

  useEffect(() => {
    const root = rootRef.current, sc = scrollRef.current, page = pageRef.current
    if (!root || !sc || !page) return
    const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = page) => r.querySelector(s) as T
    const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = page) => Array.from(r.querySelectorAll<T>(s))
    const svg = $<SVGSVGElement>('.ink svg'), box = $('.ink')
    const pn = $$<SVGPathElement>('.pn', svg), pr = $<SVGPathElement>('.pr', svg)
    const pen = $<SVGCircleElement>('.pen', svg), halo = $<SVGCircleElement>('.halo', svg)
    const RM = window.matchMedia('(prefers-reduced-motion: reduce)')

    let SX = new Float32Array(1), SY = new Float32Array(1), SL = new Float32Array(1), MY = new Float32Array(1)
    let knotL = new Float32Array(2)
    let Ln = 0, Lt = 0, L = 0, mob = false
    let introT0 = -1, introE = 0, introDur = 3800
    let running = false, last = 0, built = false, raf = 0, visible = true, disposed = false

    const rect = (el: Element) => {
      const r = el.getBoundingClientRect(), p = page.getBoundingClientRect()
      const x = r.left - p.left, y = r.top - p.top
      return { x, y, w: r.width, h: r.height, r: x + r.width, b: y + r.height, cx: x + r.width / 2, cy: y + r.height / 2 }
    }

    function build() {
      const vw = page!.clientWidth
      mob = vw <= NARROW
      const P: Pt[] = []
      const add = (x: number, y: number, c?: boolean | number) => P.push([x, y, c ? 1 : 0])
      const lastP = () => P[P.length - 1]
      const wob = (x: number, y1: number) => {
        const y0 = lastP()[1]
        const n = Math.floor((y1 - y0) / 170)
        for (let i = 1; i <= n; i++) {
          const y = y0 + ((y1 - y0) * i) / (n + 1)
          add(x + Math.sin(y * 0.011) * 1.6, y)
        }
      }
      const hdr = rect($('.hdr')), cl = hdr.x, cr = hdr.r
      const M = mob ? 11 : Math.max(10, cl - 46), R = mob ? vw - 11 : Math.min(vw - 12, cr + 34)
      const rule = (xa: number, xb: number, y: number) => {
        const n = 6
        for (let i = 0; i <= n; i++) {
          const x = xa + ((xb - xa) * i) / n
          add(x, y + Math.sin(i * 1.7 + y) * 0.7 + (i === n / 2 ? 1 : 0))
        }
      }

      /* 1 — the name */
      const U = nameUnits(mob)
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
      for (const q of U) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]) }
      const sigEl = $('.sig')
      sigEl.style.aspectRatio = ((x1 - x0) / (y1 - y0)).toFixed(4)
      const sg = rect(sigEl), s = sg.w / (x1 - x0)
      for (const q of U) add(sg.x + (q[0] - x0) * s, sg.y + (y1 - q[1]) * s, q[2])
      const nameEnd = P.length

      /* 2 — paraph: swing back under the name */
      const E = lastP(), k = s, py = sg.b + (mob ? 16 : 24)
      add(E[0] + 40 * k, E[1] - 48 * k); add(E[0] + 92 * k, E[1] - 30 * k); add(E[0] + 70 * k, E[1] + 110 * k)
      add(E[0] - 260 * k, py - 4); add(sg.x + sg.w * 0.5, py + 2); add(sg.x + sg.w * 0.18, py + 1)
      add(sg.x + 40 * k, py + 10); add(M + (sg.x - M) * 0.25, py + 60); add(M, py + 130)

      /* 3 — underline the two calls to action, then cross to the right margin */
      const c1 = rect($('.c1')), c2 = rect($('.c2')), u = c1.b - 3
      wob(M, u - 70); add(M + 4, u - 36); add(c1.x - 12, u + 1); add(c1.cx, u + 2.5); add(c1.r + 3, u)
      add((c1.r + c2.x) / 2, u + 8); add(c2.x + 2, u + 1); add(c2.r + 6, u - 0.5)
      add(Math.min(c2.r + 60, R - 20), u - 6); add(Math.min(c2.r + 120, R - 8), u + 10)

      /* 4 — WHAT I DO: rule (right→left), handwritten numerals */
      const sv = $('.s-services'), h2a = rect($('h2', sv)), ra = h2a.y - 34
      add(R - 30, u + 90); wob(R, ra - 70); add(R - 2, ra - 34); add(cr - 24, ra); rule(cr - 24, cl, ra); add(M + 14, ra + 24); add(M, ra + 80)
      $$('.item', sv).forEach((it, i) => {
        const ir = rect(it), h = mob ? 40 : 84, sd = h / 700, nx = mob ? cl : cl + 30, ny = mob ? ir.y + 6 : ir.y + 8, nb = ny + h
        const D = (q: Pt, o: number): Pt => [nx + (q[0] + o) * sd, ny + (668 - q[1]) * sd, q[2]]
        wob(M, ny - 30); add(M + 6, ny - 14); add(nx + 160 * sd, ny - 6)
        DIGITS['0'].slice(0, 17).forEach((q, j) => { const p = D(q, 0); add(p[0], p[1], j === 0) })
        const off = i === 0 ? 470 : 600
        DIGITS[String(i + 1)].forEach((q) => { const p = D(q, off); add(p[0], p[1], q[2]) })
        const L2 = lastP()
        if (i < 2) {
          if (i === 1) add(L2[0] + 10 * sd * 10, L2[1] - 6 * sd * 10)
          add(L2[0] - 4, nb + 14); add(nx - 6, nb + 17); add(M + 10, nb + 44); add(M, nb + 90)
        } else { add(nx - 10, nb + 6); add(M + 6, nb + 40); add(M, nb + 90) }
      })

      /* 5 — HOW I WORK: rule (left→right), then a divider down the middle of the grid */
      const hw = $('.s-how'), h2b = rect($('h2', hw)), rb = h2b.y - 34, hows = $$('.how>div', hw)
      wob(M, rb - 80); add(M + 1, rb - 42); add(M + 20, rb - 4); add(cl, rb); rule(cl, cr - 24, rb)
      const ab = $('.s-about'), h2c = rect($('h2', ab)), rc = h2c.y - 34
      if (!mob) {
        const a = rect(hows[0]), b = rect(hows[1]), c = rect(hows[2]), g = rect($('.how', hw))
        const xm = (a.r + b.x) / 2, gt = g.y - 26, gm = (Math.max(a.b, b.b) + Math.min(c.y, rect(hows[3]).y)) / 2, gb = g.b + 24
        add(cr + 14, rb + 26); add(cr - 60, gt - 46); add(xm + 40, gt - 30); add(xm, gt + 6)
        add(xm + 1, (gt + gm) / 2); add(xm, gm - 18); add(xm + 9, gm - 4); add(xm + 1, gm + 7); add(xm - 9, gm - 3); add(xm - 1, gm - 12)
        add(xm + 1, gm + 40); add(xm, (gm + gb) / 2); add(xm - 1, gb); add(xm + 30, gb + 52); add(cr - 120, rc - 70); add(R, rc - 30)
      } else {
        add(cr + 6, rb + 20); add(R, rb + 60)
        hows.forEach((d) => {
          const hh = rect($('h3', d)), yy = hh.y + 17
          wob(R, yy - 26); add(R, yy - 14); add(R - 9, yy - 4); add(R - 17, yy + 1); add(R - 8, yy + 5); add(R + 1, yy + 14)
        })
      }

      /* 6 — ABOUT: rule (right→left), a small mark beside every line of the list */
      if (mob) { wob(R, rc - 70); add(R - 2, rc - 34) }
      add(cr - 24, rc); rule(cr - 24, cl, rc)
      const lis = $$('li', ab), cs = getComputedStyle(lis[0]), pT = parseFloat(cs.paddingTop), lh = parseFloat(cs.lineHeight) || 28
      const l0 = rect(lis[0]), tx = l0.x + parseFloat(cs.paddingLeft), xb = mob ? M : tx - 46, tip = tx - (mob ? 12 : 16)
      if (mob) add(M + 12, rc + 40)
      else { add(cl - 16, rc + 8); add(cl - 10, rc + 30); add(cl + 30, rc + 40) }
      add(xb, rc + 110)
      lis.forEach((li) => {
        const r = rect(li), yy = r.y + pT + lh * 0.52
        wob(xb, yy - 30); add(xb, yy - 15); add(xb + (tip - xb) * 0.55, yy - 3.5); add(tip, yy + 0.5); add(xb + (tip - xb) * 0.5, yy + 4.5); add(xb + 1, yy + 16)
      })

      /* 7 — CONTACT: rule (left→right), then circle the email */
      const ct = $('.s-contact'), h2d = rect($('h2', ct)), rd = h2d.y - 34, em = rect($('.email'))
      wob(xb, rd - 70); add(xb + 4, rd - 28); add(xb + 40, rd); rule(xb + 40, cr - 24, rd)
      add(cr + 10, rd + 24); add(R, rd + 80); wob(R, em.cy - 70); add(R - 8, em.cy - 26)
      const ex = mob ? 14 : 30, ey = mob ? 13 : 18, rx = em.w / 2 + ex, ry2 = em.h / 2 + ey, cx = em.cx + 2, cy = em.cy + 2, tilt = -0.04
      add(cx + rx + 38, em.cy - 4)
      const T = Math.PI * 2 + 0.7
      for (let a = 0; a <= T; a += 0.3) {
        const g = 1 + (0.045 * a) / (Math.PI * 2), ox = Math.cos(-a) * rx * g, oy = Math.sin(a) * ry2 * (g * 0.98)
        add(cx + ox * Math.cos(tilt) - oy * Math.sin(tilt), cy + ox * Math.sin(tilt) + oy * Math.cos(tilt))
      }
      const z = lastP(); add(z[0] + 30, z[1] + 12)

      /* geometry: sample the curve, cumulative length, running max y */
      const C = toCubics(P), nameSeg = nameEnd - 1
      const xs: number[] = [], ys: number[] = [], ls: number[] = []
      let acc = 0, px = C[0][0], py0 = C[0][1]
      xs.push(px); ys.push(py0); ls.push(0)
      knotL = new Float32Array(nameEnd)
      for (let i = 0; i < C.length; i++) {
        const c = C[i]
        const est = Math.hypot(c[2] - c[0], c[3] - c[1]) + Math.hypot(c[4] - c[2], c[5] - c[3]) + Math.hypot(c[6] - c[4], c[7] - c[5])
        const n = Math.max(3, Math.ceil(est / 5))
        for (let j = 1; j <= n; j++) {
          const t = j / n, mt = 1 - t, a = mt * mt * mt, b = 3 * mt * mt * t, cc = 3 * mt * t * t, d = t * t * t
          const x = a * c[0] + b * c[2] + cc * c[4] + d * c[6], y = a * c[1] + b * c[3] + cc * c[5] + d * c[7]
          acc += Math.hypot(x - px, y - py0); px = x; py0 = y
          xs.push(x); ys.push(y); ls.push(acc)
        }
        if (i + 1 < nameEnd) knotL[i + 1] = acc
        if (i + 1 === nameSeg) Ln = acc
      }
      Lt = acc
      SX = Float32Array.from(xs); SY = Float32Array.from(ys); SL = Float32Array.from(ls)
      MY = new Float32Array(SY.length)
      let m = -1e9
      for (let i = 0; i < SY.length; i++) { m = Math.max(m, SY[i]); MY[i] = m }

      const W = box.clientWidth, Hh = box.clientHeight
      svg.setAttribute('width', String(W)); svg.setAttribute('height', String(Hh)); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh)
      const dn = dOf(C, 0, nameSeg), dr = dOf(C, nameSeg, C.length), Lr = Lt - Ln
      const nib = mob ? [0.75, -0.62] : [1.25, -1.02], sw = mob ? 1.25 : 1.5
      pn.forEach((p, i) => {
        p.setAttribute('d', dn); p.setAttribute('pathLength', Ln.toFixed(2)); p.setAttribute('stroke-width', String(sw))
        p.setAttribute('transform', 'translate(' + (nib[0] * i) / 2 + ' ' + (nib[1] * i) / 2 + ')')
        p.style.strokeDasharray = Ln + ' ' + (Ln + 2)
      })
      pr.setAttribute('d', dr); pr.setAttribute('pathLength', Lr.toFixed(2)); pr.setAttribute('stroke-width', mob ? '1.05' : '1.2')
      pr.style.strokeDasharray = Lr + ' ' + (Lr + 2)
      built = true
    }

    /** スクロール位置 → そこまでに描かれているべき線の長さ */
    function target() {
      const vh = sc!.clientHeight, max = sc!.scrollHeight - vh, y = sc!.scrollTop
      if (y >= max - 2) return Lt
      const p = max > 0 ? y / max : 1, yT = y + vh * (0.62 + 0.38 * ss(0.84, 1, p))
      let lo = 0, hi = MY.length - 1
      if (MY[0] > yT) return Ln
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (MY[mid] <= yT) lo = mid
        else hi = mid - 1
      }
      return Math.max(Ln, SL[lo])
    }
    function introL(now: number, dt: number) {
      if (now < introT0) return 0
      introE += dt * 1000 * (sc!.scrollTop > sc!.clientHeight * 0.25 ? 4 : 1) // 先に読み進めたら急ぐ
      const t = introE / introDur
      if (t >= 1) { introT0 = -1; return Ln }
      const u = 0.5 - 0.5 * Math.cos(Math.PI * t), n = knotL.length - 1, f = u * n, i = Math.min(n - 1, Math.floor(f)), r = f - i
      const lk = knotL[i] + (knotL[i + 1] - knotL[i]) * r
      return 0.62 * lk + 0.38 * u * Ln
    }
    function draw() {
      const ln = Math.min(L, Ln), lr = Math.max(0, L - Ln)
      for (const p of pn) p.style.strokeDashoffset = String(Ln - ln)
      pr.style.strokeDashoffset = String(Lt - Ln - lr)
      let lo = 0, hi = SL.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (SL[mid] < L) lo = mid + 1
        else hi = mid
      }
      const j = Math.max(1, lo), a = SL[j - 1], b = SL[j], r = b > a ? (L - a) / (b - a) : 1
      const x = SX[j - 1] + (SX[j] - SX[j - 1]) * r, y = SY[j - 1] + (SY[j] - SY[j - 1]) * r
      pen.setAttribute('cx', x.toFixed(1)); pen.setAttribute('cy', y.toFixed(1))
      halo.setAttribute('cx', x.toFixed(1)); halo.setAttribute('cy', y.toFixed(1))
      const on = L < Lt - 1 && !RM.matches
      pen.style.opacity = on ? '1' : '0'
      halo.style.opacity = on ? '.13' : '0'
    }
    function tick(now: number) {
      if (disposed) return
      if (!visible) { running = false; last = 0; return }
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
      last = now
      let more = false
      if (introT0 >= 0) { L = introL(now, dt); more = true }
      else {
        const T = target(), d = T - L
        if (Math.abs(d) > 0.4) {
          let st = d * (1 - Math.exp(-dt / 0.22))
          const mn = 340 * dt
          if (Math.abs(st) < mn) st = Math.sign(d) * Math.min(Math.abs(d), mn)
          L += st; more = true
        } else L = T
      }
      draw()
      if (more) raf = requestAnimationFrame(tick)
      else { running = false; last = 0 }
    }
    function kick() {
      if (!built || running || !visible || disposed) return
      // 動きを減らす設定: 線は最初から最後まで描いたまま、スクロールに追従させない
      if (RM.matches) { if (L !== Lt) { L = Lt; draw() } return }
      running = true; last = 0
      raf = requestAnimationFrame(tick)
    }

    let rt = 0
    function rebuild() {
      if (disposed || !page!.isConnected) return
      const wasName = L <= Ln + 0.5
      build()
      if (RM.matches) { introT0 = -1; L = Lt; draw(); return }
      if (introT0 < 0) L = wasName ? Math.max(Math.min(L, Ln), target()) : target()
      draw(); kick()
    }
    const schedule = () => { clearTimeout(rt); rt = window.setTimeout(rebuild, 140) }
    function start() {
      if (disposed) return
      build()
      if (RM.matches) { L = Lt; draw(); return }
      if (sc!.scrollTop > sc!.clientHeight * 0.5) { L = target(); draw(); return }
      L = 0; draw(); introDur = mob ? 3400 : 4200
      introE = 0; introT0 = performance.now() + 450; kick()
    }

    sc.addEventListener('scroll', kick, { passive: true })
    // 幅の変化 (レイアウト全体) と ページの高さの変化 (フォント読み込みなど) で作り直す
    let w0 = 0, h0 = 0
    const ro = new ResizeObserver(() => {
      const w = sc.clientWidth, h = box.clientHeight
      const changed = Math.abs(w - w0) > 1 || Math.abs(h - h0) > 2
      w0 = w; h0 = h
      if (built && changed) schedule()
    })
    ro.observe(sc); ro.observe(page)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && !document.hidden
      if (visible) kick()
    })
    io.observe(root)
    const onVis = () => { visible = !document.hidden; if (visible) kick() }
    document.addEventListener('visibilitychange', onVis)
    RM.addEventListener('change', rebuild)
    const fonts = document.fonts
    const onFonts = () => { if (built) schedule() }
    fonts.addEventListener('loadingdone', onFonts)
    let startT = 0
    fonts.ready.then(() => { if (!disposed) startT = window.setTimeout(start, 60) })

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      clearTimeout(rt); clearTimeout(startT)
      sc.removeEventListener('scroll', kick)
      ro.disconnect(); io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      RM.removeEventListener('change', rebuild)
      fonts.removeEventListener('loadingdone', onFonts)
    }
  }, [])

  return (
    <div ref={rootRef} className="ols-root">
      <style>{CSS}</style>
      <div ref={scrollRef} className="ols-scroll thin-scroll" tabIndex={0}>
        <div ref={pageRef} className="ols-page">
          <div className="ink" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0">
              <g fill="none" stroke="var(--line)" strokeLinecap="round" strokeLinejoin="round">
                <path className="pn" strokeWidth="1.5" />
                <path className="pn" strokeWidth="1.5" />
                <path className="pn" strokeWidth="1.5" />
                <path className="pr" strokeWidth="1.25" />
              </g>
              <circle className="halo" r="9" fill="var(--line)" opacity="0" />
              <circle className="pen" r="2.6" fill="var(--line)" opacity="0" />
            </svg>
          </div>
          <div className="wrap">
            <header className="hdr">
              <a className="mark" href="#" onClick={stop}>NH.</a>
              <nav className="caps">
                <a href="#" onClick={jump('services')}>SERVICES</a>
                <a href="#" onClick={jump('about')}>ABOUT</a>
                <a href="#" onClick={jump('contact')}>CONTACT</a>
              </nav>
            </header>

            <div className="hero">
              <div className="sig" />
              <div className="hero-row">
                <div className="who">
                  <h1>Noa Hartwell</h1>
                  <div className="role caps">AI CONSULTANT &amp; ENGINEER · REMOTE</div>
                </div>
                <div>
                  <p className="lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>
                  <div className="cta">
                    <a className="c1" href="mailto:hello@example.com" onClick={stop}>Email me</a>
                    <a className="c2" href="#" onClick={stop}>LinkedIn</a>
                  </div>
                </div>
              </div>
            </div>

            <section className="svc s-services">
              <div className="grid"><h2 className="caps body">WHAT I DO</h2></div>
              <div className="item"><div><span className="num caps">01</span><h3>AI agents</h3><p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p></div></div>
              <div className="item"><div><span className="num caps">02</span><h3>Generative AI apps</h3><p>LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local models when your data must stay in-house.</p></div></div>
              <div className="item"><div><span className="num caps">03</span><h3>AI training for teams</h3><p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p></div></div>
            </section>

            <section className="s-how">
              <div className="grid"><div className="body">
                <h2 className="caps">HOW I WORK</h2>
                <div className="how">
                  <div><h3>Remote-first</h3><p>Async by default, with a weekly call.</p></div>
                  <div><h3>On-site when it matters</h3><p>Kickoffs and workshops in person.</p></div>
                  <div><h3>Plain language</h3><p>No jargon. You always know what is being built and why.</p></div>
                  <div><h3>Start small</h3><p>A short consultation, then a small PoC before any big commitment.</p></div>
                </div>
              </div></div>
            </section>

            <section className="about s-about">
              <div className="grid"><div className="body">
                <h2 className="caps">ABOUT</h2>
                <p>Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
                <ul>
                  <li>Built two multi-agent LLM apps solo</li>
                  <li>Tech lead for a local-LLM desktop app</li>
                  <li>LLM-based code analysis for a legacy modernization project</li>
                  <li>Earlier: AIOps platform, web and mobile apps</li>
                </ul>
              </div></div>
            </section>

            <section className="contact s-contact">
              <div className="grid"><div className="body">
                <h2 className="caps">CONTACT</h2>
                <p className="big">Have an idea, or not sure where AI fits in your business? Let&apos;s talk.</p>
                <div className="links">
                  <div className="em"><span className="caps">EMAIL</span><a className="email" href="mailto:hello@example.com" onClick={stop}>hello@example.com</a></div>
                  <div><span className="caps">LINKEDIN</span><a href="#" onClick={stop}>linkedin.com/in/example</a></div>
                  <div><span className="caps">GITHUB</span><a href="#" onClick={stop}>github.com/example</a></div>
                </div>
              </div></div>
            </section>
            <footer className="foot">© 2026 Noa Hartwell</footer>
          </div>
        </div>
      </div>
    </div>
  )
}
