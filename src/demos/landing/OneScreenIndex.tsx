import { useEffect, useRef, useState, type ReactNode, type MouseEvent as ReactMouseEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useGoogleFonts } from '../_shared/fonts'

/**
 * One-Screen Index:個人サイト全体を1画面に収めるレイアウト。
 * 左に名前・一行の紹介・黒い連絡先カード、右に5行のインデックス。行はホバー/クリック/↑↓キーでその場で開き、
 * 開いた行が flex-grow で残りの高さを全部もらい、背後に巨大な白抜き数字が出る。
 * 最初の操作までは 6 秒ごとに自動で次の行を開く(上端の朱色の線が進捗)。
 * 幅 700px 未満・高さ 420px 未満のコンテナでは、全行を開いた短い縦スクロールのページになる(デモ内でスクロール)。
 */

const DWELL = 6000

type Row = { n: string; title: ReactNode; kind: string }

const ROWS: Row[] = [
  { n: '01', title: <>AI <em>agents</em></>, kind: 'WHAT I DO' },
  { n: '02', title: <>Generative <em>AI apps</em></>, kind: 'WHAT I DO' },
  { n: '03', title: <>AI training <em>for teams</em></>, kind: 'WHAT I DO' },
  { n: '04', title: <>How I <em>work</em></>, kind: 'HOW I WORK' },
  { n: '05', title: <em>About</em>, kind: 'ABOUT' },
]

function RowBody({ i }: { i: number }) {
  switch (i) {
    case 0:
      return (
        <div className="body">
          <p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p>
        </div>
      )
    case 1:
      return (
        <div className="body">
          <p>
            LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or
            local models when your data must stay in-house.
          </p>
        </div>
      )
    case 2:
      return (
        <div className="body">
          <p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p>
        </div>
      )
    case 3:
      return (
        <div className="body how">
          <div>
            <h3>Remote-first</h3>
            <p>Async by default, with a weekly call.</p>
          </div>
          <div>
            <h3>On-site when it matters</h3>
            <p>Kickoffs and workshops in person.</p>
          </div>
          <div>
            <h3>Plain language</h3>
            <p>No jargon. You always know what is being built and why.</p>
          </div>
          <div>
            <h3>Start small</h3>
            <p>A short consultation, then a small PoC before any big commitment.</p>
          </div>
        </div>
      )
    default:
      return (
        <div className="body about">
          <p className="about-lede">Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
          <ul>
            <li>Built two multi-agent LLM apps solo</li>
            <li>Tech lead for a local-LLM desktop app</li>
            <li>LLM-based code analysis for a legacy modernization project</li>
            <li>Earlier: AIOps platform, web and mobile apps</li>
          </ul>
        </div>
      )
  }
}

const prevent = (e: ReactMouseEvent) => e.preventDefault()

/* one-screen mode = container at least 700px wide and 420px tall (the source used a 980×600 viewport media query) */
const ONE = '(min-width:700px) and (min-height:420px)'
const isOne = (w: number, h: number) => w >= 700 && h >= 420

const CSS = `
.osi{container:osi/size;--paper:#efebe2;--ink:#111110;--soft:#55524b;--faint:#8d887d;--hair:#cfc9bc;--accent:#ff4b1f;
  --serif:"Instrument Serif",Georgia,"Times New Roman",serif;
  --sans:"Inter Tight",system-ui,-apple-system,"Segoe UI",sans-serif;
  --mono:"JetBrains Mono",ui-monospace,Menlo,monospace;
  --ease:cubic-bezier(.6,0,.2,1);
  background:var(--paper);color:var(--ink);font:400 16px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
.osi *{box-sizing:border-box;margin:0;padding:0}
.osi a{color:inherit}
.osi ::selection{background:var(--accent);color:var(--paper)}
.osi :focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.osi em{font-style:italic}
.osi .scroller{position:absolute;inset:0;overflow-x:hidden;overflow-y:auto;outline:none;
  --pad:clamp(18px,4.2cqh,44px);--gx:clamp(22px,4.4cqw,72px)}

.osi .page{display:grid;gap:40px;padding:22px var(--gx) 40px}

/* ---------- left: who ---------- */
.osi .who{display:flex;flex-direction:column;min-width:0}
.osi .logo{font:400 30px/1 var(--serif);text-decoration:none;display:inline-flex;align-items:baseline;align-self:flex-start}
.osi .logo i{display:inline-block;width:.2em;height:.2em;border-radius:50%;background:var(--accent);margin-left:.06em}
.osi .role{font:500 11.5px/1 var(--mono);letter-spacing:.2em;color:var(--accent);margin-top:clamp(28px,7cqh,72px)}
.osi h1{font:400 clamp(64px,19cqw,120px)/.86 var(--serif);letter-spacing:-.035em;margin-top:.16em}
.osi h1 span{display:block;overflow:hidden;padding-bottom:.12em;margin-bottom:-.12em}
.osi h1 span>b{display:block;font-weight:400}
.osi h1 em{padding-right:.06em}
.osi .lead{font:400 clamp(18px,2.3cqh,21px)/1.45 var(--sans);color:#2b2a26;max-width:30em;margin-top:clamp(18px,3.4cqh,32px)}

.osi .talk{margin-top:36px;background:var(--ink);color:var(--paper);padding:clamp(20px,3.4cqh,30px) clamp(20px,2.2cqw,32px);border-radius:3px}
.osi .talk h2{font:500 10.5px/1 var(--mono);letter-spacing:.22em;color:#8a867c}
.osi .talk .big{font:400 clamp(22px,3.3cqh,29px)/1.14 var(--serif);letter-spacing:-.012em;margin-top:.6em;max-width:17em}
.osi .talk .big em{color:var(--accent)}
.osi .links{margin-top:clamp(12px,2.2cqh,20px);font:400 14.5px/1 var(--mono)}
.osi .links div{display:flex;align-items:baseline;padding:clamp(5px,.95cqh,8px) 0}
.osi .links span{flex:0 0 88px;font:500 10px/1 var(--mono);letter-spacing:.2em;color:#8a867c}
.osi .links a{text-decoration:none;border-bottom:1px solid #4a4943;padding-bottom:2px;transition:border-color .25s,color .25s;word-break:break-word}
.osi .links a:hover{border-color:var(--accent);color:#fff}
.osi .foot{margin-top:12px;font:400 10.5px/1.3 var(--mono);letter-spacing:.16em;color:var(--faint)}

/* ---------- right: index that opens in place ---------- */
.osi .index{display:flex;flex-direction:column;min-width:0;border-bottom:1px solid var(--ink)}
.osi .row{position:relative;border-top:1px solid var(--ink);display:flex;flex-direction:column;min-height:0}
.osi .row>button{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:clamp(40px,4cqw,64px) 1fr auto;align-items:baseline;width:100%;
  padding:clamp(8px,1.7cqh,16px) 0 clamp(7px,1.5cqh,14px);-webkit-tap-highlight-color:transparent}
.osi .row>button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.osi .n{font:500 12px/1 var(--mono);letter-spacing:.1em;color:var(--faint);transition:color .4s}
.osi .t{font:400 var(--tclosed)/1 var(--serif);letter-spacing:-.02em;transition:font-size .6s var(--ease),transform .4s var(--ease);transform-origin:0 100%;white-space:nowrap}
.osi .k{font:500 10px/1 var(--mono);letter-spacing:.2em;color:var(--faint);display:flex;align-items:center;gap:12px}
.osi .k::after{content:"";width:9px;height:9px;border-right:1px solid var(--ink);border-bottom:1px solid var(--ink);transform:rotate(45deg) translate(-2px,-2px);transition:transform .5s var(--ease),border-color .4s}
.osi .row>button:hover .t{transform:translateX(6px)}
.osi .row.open>button:hover .t{transform:none}
.osi .row.open .n{color:var(--accent)}
.osi .row.open .t{font-size:var(--topen)}
.osi .row.open .k::after{transform:rotate(-135deg) translate(-2px,-2px);border-color:var(--accent)}
.osi .index{--tclosed:clamp(22px,3.5cqh,32px);--topen:clamp(32px,min(6.6cqh,4.4cqw),62px)}

.osi .fold{display:grid;grid-template-rows:0fr;transition:grid-template-rows .6s var(--ease)}
.osi .row.open .fold{grid-template-rows:1fr}
.osi .fold>div{overflow:hidden;min-height:0}
.osi .body{padding:0 0 clamp(12px,2.6cqh,26px) clamp(40px,4cqw,64px);opacity:0;transform:translateY(8px);transition:opacity .3s,transform .5s var(--ease)}
.osi .row.open .body{opacity:1;transform:none;transition:opacity .5s .18s,transform .6s .12s var(--ease)}
.osi .body>p{font-size:clamp(15px,2.05cqh,18px);line-height:1.55;color:#2b2a26;max-width:36em}
.osi .how{display:grid;grid-template-columns:1fr 1fr;gap:clamp(10px,2cqh,20px) clamp(20px,3cqw,44px);max-width:46em}
.osi .how h3{font:600 clamp(14px,1.9cqh,16.5px)/1.3 var(--sans)}
.osi .how p{font-size:clamp(13px,1.75cqh,15px);line-height:1.45;color:var(--soft);margin-top:3px}
.osi .body>p.about-lede{font:400 clamp(19px,2.75cqh,24px)/1.2 var(--serif);letter-spacing:-.008em;color:var(--ink);max-width:30em}
.osi .about ul{list-style:none;margin-top:clamp(8px,1.5cqh,14px);max-width:46em;counter-reset:a}
.osi .about li{display:grid;grid-template-columns:30px 1fr;font-size:clamp(13px,1.75cqh,15px);line-height:1.4;padding:clamp(4px,.8cqh,7px) 0;border-top:1px solid var(--hair);color:#2b2a26}
.osi .about li::before{content:counter(a,decimal-leading-zero);counter-increment:a;font:500 10px/1.9 var(--mono);color:var(--accent)}
/* giant outlined numeral that fills the open row's free space */
.osi .g{display:none}
/* progress hairline while the index plays by itself */
.osi .row::after{content:"";position:absolute;left:0;top:-1px;height:2px;width:100%;background:var(--accent);transform:scaleX(0);transform-origin:0 50%}
.osi .auto .row.open::after{animation:osi-run ${DWELL}ms linear forwards}
@keyframes osi-run{to{transform:scaleX(1)}}

/* ---------- one-screen mode: wide and tall enough ---------- */
@container osi ${ONE}{
  .osi .scroller{overflow:hidden}
  .osi .page{height:100cqh;grid-template-columns:minmax(0,5fr) minmax(0,7fr);grid-template-rows:minmax(0,1fr);gap:clamp(30px,5cqw,96px);padding:var(--pad) var(--gx)}
  .osi h1{font-size:min(10.2cqw,19cqh)}
  .osi .role{margin-top:clamp(14px,5.5cqh,72px)}
  .osi .who{min-height:0}
  .osi .talk{margin-top:auto}
  .osi .index{height:100%;min-height:0}
  .osi .row{flex:0 0 auto;transition:flex-grow .6s var(--ease);overflow:hidden;isolation:isolate}
  .osi .row.open{flex:1 1 0}
  .osi .row.open .fold{flex:1}
  .osi .g{display:block;position:absolute;right:-.02em;bottom:-.17em;font:400 min(40cqh,24cqw)/1 var(--serif);letter-spacing:-.05em;color:transparent;-webkit-text-stroke:1px var(--ink);
     opacity:0;transform:translateY(12%);transition:opacity .3s,transform .6s var(--ease);pointer-events:none;z-index:-1;user-select:none}
  .osi .row.open .g{opacity:.16;transform:none;transition:opacity .9s .25s,transform 1s .15s var(--ease)}
}
@container osi ${ONE} and (max-height:740px){
  .osi h1{font-size:min(10.2cqw,17cqh)}
  .osi .foot{display:none}
  .osi .lead{margin-top:14px}
}
/* card-sized heights (about 520–620px): tighten the left column */
@container osi ${ONE} and (max-height:640px){
  .osi h1{font-size:min(10.2cqw,15.5cqh)}
  .osi .role{margin-top:clamp(12px,4cqh,40px)}
  .osi .logo{font-size:26px}
  .osi .lead{font-size:clamp(15px,3cqh,18px);line-height:1.4;margin-top:12px}
  .osi .talk{padding:clamp(14px,3cqh,22px) clamp(18px,2.2cqw,28px)}
  .osi .talk .big{font-size:clamp(19px,3.9cqh,24px);margin-top:.5em}
  .osi .links{margin-top:10px;font-size:13px}
  .osi .links div{padding:4px 0}
  .osi .links span{flex-basis:78px}
}
/* one-screen but not very wide: drop the row kind labels so long titles keep their room */
@container osi ${ONE} and (max-width:899px){
  .osi .k{display:none}
  .osi .row>button{grid-template-columns:clamp(34px,4cqw,64px) 1fr}
  .osi .role-x{display:none}
  .osi .links{font-size:12.5px}
  .osi .links span{flex-basis:68px;letter-spacing:.14em}
}
@container osi ${ONE} and (max-width:799px){
  .osi .talk{padding-left:16px;padding-right:16px}
  .osi .links{font-size:11.5px}
  .osi .links span{flex-basis:62px;letter-spacing:.08em}
  .osi .links a{white-space:nowrap}
}
@container osi not (${ONE}){
  .osi .index{--tclosed:clamp(24px,6.4cqw,30px);--topen:clamp(30px,8.6cqw,40px)}
  /* narrow: a short scroll with everything open, contact last */
  .osi .page{display:flex;flex-direction:column;gap:0}
  .osi .who{display:contents}
  .osi .index{order:2;margin-top:40px}
  .osi .talk{order:3;margin-top:44px}
  .osi .foot{order:4}
  .osi .k{display:none}
  .osi .how{grid-template-columns:1fr}
  .osi .body{padding-left:0;opacity:1!important;transform:none!important}
  .osi .fold{grid-template-rows:1fr!important}
  .osi .row>button{grid-template-columns:38px 1fr;pointer-events:none;padding-top:18px}
  .osi .row .t{font-size:var(--topen);white-space:normal}
  .osi .row .n{color:var(--accent)}
  .osi .row::after{display:none}
}

/* ---------- entrance ---------- */
.osi.js h1 span>b{transform:translateY(105%)}
.osi.js .role,.osi.js .lead,.osi.js .talk,.osi.js .foot,.osi.js .logo{opacity:0;transform:translateY(10px)}
.osi.js .row{opacity:0;transform:translateY(14px)}
.osi.js .index{border-bottom-color:transparent}
.osi.in h1 span>b{transform:none;transition:transform 1s var(--ease)}
.osi.in h1 span:nth-child(2)>b{transition-delay:.09s}
.osi.in .role,.osi.in .lead,.osi.in .talk,.osi.in .foot,.osi.in .logo{opacity:1;transform:none;transition:opacity .7s,transform .8s var(--ease)}
.osi.in .role{transition-delay:.05s}.osi.in .lead{transition-delay:.3s}.osi.in .talk{transition-delay:.45s}.osi.in .foot{transition-delay:.6s}
.osi.in .row{opacity:1;transform:none;transition:opacity .6s,transform .7s var(--ease),flex-grow .6s var(--ease)}
.osi.in .row:nth-child(1){transition-delay:.2s,.2s,0s}.osi.in .row:nth-child(2){transition-delay:.27s,.27s,0s}.osi.in .row:nth-child(3){transition-delay:.34s,.34s,0s}
.osi.in .row:nth-child(4){transition-delay:.41s,.41s,0s}.osi.in .row:nth-child(5){transition-delay:.48s,.48s,0s}
.osi.in .index{border-bottom-color:var(--ink);transition:border-color .8s .5s}
.osi.reduce *,.osi.reduce *::before,.osi.reduce *::after{transition:none!important;animation:none!important}
`

export function OneScreenIndex() {
  useGoogleFonts('family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600')
  const rootRef = useRef<HTMLDivElement>(null)
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [cur, setCur] = useState(0)
  const [entered, setEntered] = useState(false)
  const [auto, setAuto] = useState(false)
  const [reduce] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const curRef = useRef(0)
  const lockUntil = useRef(0)
  const autoRef = useRef(false)
  const timer = useRef(0)
  const oneScreen = useRef(false)
  const visible = useRef(true)

  const open = (i: number) => {
    if (i === curRef.current) return
    curRef.current = i
    setCur(i)
    lockUntil.current = performance.now() + 420 // rows slide under the pointer while they resize; ignore hovers until they settle
  }
  const stopAuto = () => {
    if (!autoRef.current) return
    autoRef.current = false
    clearTimeout(timer.current)
    setAuto(false)
  }

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const ro = new ResizeObserver(([e]) => {
      oneScreen.current = isOne(e.contentRect.width, e.contentRect.height)
      if (!oneScreen.current) stopAuto()
    })
    ro.observe(root)
    const r = root.getBoundingClientRect()
    oneScreen.current = isOne(r.width, r.height)
    const io = new IntersectionObserver(([e]) => (visible.current = e.isIntersecting))
    io.observe(root)

    let startT = 0
    const startAuto = () => {
      if (reduce || !oneScreen.current) return
      autoRef.current = true
      setAuto(true)
      const next = () => {
        if (!autoRef.current) return
        // paused while the demo is off screen or the tab is hidden
        if (!document.hidden && visible.current) open((curRef.current + 1) % ROWS.length)
        timer.current = window.setTimeout(next, DWELL)
      }
      timer.current = window.setTimeout(next, DWELL)
    }
    let r2 = 0
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => {
        setEntered(true)
        startT = window.setTimeout(startAuto, 1400)
      })
    })
    return () => {
      cancelAnimationFrame(r1)
      cancelAnimationFrame(r2)
      clearTimeout(startT)
      clearTimeout(timer.current)
      autoRef.current = false
      ro.disconnect()
      io.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce])

  const onKey = (i: number) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!d) return
    e.preventDefault()
    stopAuto()
    const j = (i + d + ROWS.length) % ROWS.length
    open(j)
    btnRefs.current[j]?.focus()
  }

  return (
    <div
      ref={rootRef}
      className={`osi js${entered ? ' in' : ''}${reduce ? ' reduce' : ''} relative h-full w-full overflow-hidden`}
    >
      <style>{CSS}</style>
      <div className="scroller thin-scroll">
        <main className="page">
          <section className="who" aria-label="Noa Hartwell">
            <a className="logo" href="#" aria-label="Noa Hartwell" onClick={prevent}>
              NH<i></i>
            </a>
            <p className="role">AI CONSULTANT &amp; ENGINEER<span className="role-x"> · REMOTE</span></p>
            <h1>
              <span>
                <b>Noa</b>
              </span>
              <span>
                <b>
                  <em>Hartwell</em>
                </b>
              </span>
            </h1>
            <p className="lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>

            <div className="talk">
              <h2>CONTACT</h2>
              <p className="big">
                Have an idea, or not sure where AI fits in your business? <em>Let's talk.</em>
              </p>
              <div className="links">
                <div>
                  <span>EMAIL</span>
                  <a href="mailto:hello@example.com" onClick={prevent}>
                    hello@example.com
                  </a>
                </div>
                <div>
                  <span>LINKEDIN</span>
                  <a href="#" onClick={prevent}>
                    linkedin.com/in/example
                  </a>
                </div>
                <div>
                  <span>GITHUB</span>
                  <a href="#" onClick={prevent}>
                    github.com/example
                  </a>
                </div>
              </div>
            </div>
            <p className="foot">© 2026 Noa Hartwell</p>
          </section>

          <section className={`index${auto ? ' auto' : ''}`} aria-label="What I do, how I work, about" onPointerDown={stopAuto}>
            {ROWS.map((row, i) => (
              <div key={row.n} className={`row${cur === i ? ' open' : ''}`}>
                <button
                  ref={(el) => {
                    btnRefs.current[i] = el
                  }}
                  type="button"
                  aria-expanded={cur === i}
                  aria-controls={`osi-b${i + 1}`}
                  onClick={() => {
                    stopAuto()
                    open(i)
                  }}
                  onPointerMove={(e) => {
                    // a real mouse movement over a title opens it (pointermove, so a row sliding under a still cursor does nothing)
                    if (e.pointerType !== 'mouse' || !oneScreen.current) return
                    stopAuto()
                    if (performance.now() > lockUntil.current) open(i)
                  }}
                  onKeyDown={onKey(i)}
                >
                  <span className="n">{row.n}</span>
                  <span className="t">{row.title}</span>
                  <span className="k">{row.kind}</span>
                </button>
                <span className="g" aria-hidden="true">
                  {row.n}
                </span>
                <div className="fold" id={`osi-b${i + 1}`}>
                  <div>
                    <RowBody i={i} />
                  </div>
                </div>
              </div>
            ))}
          </section>
        </main>
      </div>
    </div>
  )
}
