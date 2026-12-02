import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useGoogleFonts } from '../_shared/fonts'
import { startAnamorphicScene, type AnamorphicWord } from './AnamorphicType.scene'

/**
 * アナモルフィック・タイポグラフィ:3D 空間に散らばった文字の破片が、スクロールでカメラが軌道を回ると
 * 停留点ごとにひとつの視点からだけ揃って単語として読め、また崩れていく。
 * - 破片は整列カメラからの視線に沿って奥行きだけを変えて置く(相似拡大)ので、その視点でだけ投影が一致する
 * - 内側のスクロールコンテナの scrollTop を、各セクション本文の位置から決めた「停留区間」と照らしてカメラ位置 s に変換
 * - 動きを減らす設定・WebGL なしでは、同じ見出しを大きな Bodoni の文字で並べた静的な1カラムのページになる
 */

const NARROW = 640 // これ以下の幅は縦積みのレイアウト(CSS の @container と同じ値)

const WORDS: AnamorphicWord[] = [
  { text: 'Noa Hartwell', font: '800', hud: 'NOA HARTWELL', phoneLines: ['Noa', 'Hartwell'] },
  { text: 'What I do', font: 'italic 600', hud: 'WHAT I DO' },
  { text: 'How I work', font: 'italic 600', hud: 'HOW I WORK' },
  { text: 'About', font: 'italic 600', hud: 'ABOUT' },
  { text: 'Let’s talk.', font: 'italic 600', hud: 'CONTACT', accentLast: true },
]

function canUseGl() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2')
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

const css = `
.amt{--paper:#ebe7df;--ink:#141414;--accent:#d9381e;--muted:#5f5b55;--line:#cfc9bf;
  --serif:"Bodoni Moda",Didot,"Bodoni 72",Georgia,serif;--sans:"Instrument Sans",system-ui,sans-serif;
  --mono:"JetBrains Mono",ui-monospace,monospace;--ease:cubic-bezier(.2,.7,.1,1);
  position:relative;overflow:hidden;width:100%;height:100%;container:amt / size;
  background:var(--paper);color:var(--ink);font:400 17px/1.65 var(--sans);-webkit-font-smoothing:antialiased;text-align:left}
.amt *,.amt *::before,.amt *::after{box-sizing:border-box;margin:0;padding:0}
.amt a{color:inherit}
.amt ::selection{background:var(--ink);color:var(--paper)}

.amt .amt-stage{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;z-index:0}
.amt .finder{position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:1;opacity:0}
.amt .finder i{position:absolute;width:14px;height:14px;border:0 solid var(--accent)}
.amt .finder i:nth-child(1){left:-22px;top:-18px;border-left-width:1px;border-top-width:1px}
.amt .finder i:nth-child(2){right:-22px;top:-18px;border-right-width:1px;border-top-width:1px}
.amt .finder i:nth-child(3){left:-22px;bottom:-18px;border-left-width:1px;border-bottom-width:1px}
.amt .finder i:nth-child(4){right:-22px;bottom:-18px;border-right-width:1px;border-bottom-width:1px}

.amt .scroller{position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;z-index:2;outline:none;scrollbar-color:#b9b2a6 transparent}
.amt .scroller:focus-visible{box-shadow:inset 0 0 0 2px var(--accent)}

.amt header{position:absolute;top:0;left:0;right:0;z-index:5;display:flex;justify-content:space-between;align-items:center;padding:26px 4cqw;pointer-events:none}
.amt header a{pointer-events:auto}
.amt .logo{font:800 26px/1 var(--serif);font-variation-settings:'opsz' 12;letter-spacing:-.02em;text-decoration:none;display:flex;align-items:baseline}
.amt .logo i{display:inline-block;width:.2em;height:.2em;border-radius:50%;background:var(--accent);margin-left:.08em}
.amt nav{display:flex;gap:30px}
.amt nav a{font:500 11px var(--mono);letter-spacing:.18em;text-decoration:none;color:var(--muted);padding:8px 0;transition:color .3s}
.amt nav a:hover{color:var(--ink)}
.amt .hud{position:absolute;left:4cqw;bottom:24px;z-index:5;font:400 11px var(--mono);letter-spacing:.16em;color:var(--muted);display:flex;gap:14px;align-items:center;pointer-events:none}
.amt .hud b{font-weight:500;color:var(--ink)}
.amt .hud .bar{width:72px;height:1px;background:var(--line);position:relative;overflow:hidden}
.amt .hud .bar span{position:absolute;inset:0;background:var(--ink);transform-origin:left;transform:scaleX(0)}
.amt:not(.is-gl) .hud,.amt:not(.is-gl) .finder{display:none}

.amt .veil{position:absolute;top:0;bottom:0;right:0;width:52cqw;z-index:1;pointer-events:none;opacity:0;
  background:linear-gradient(to right,rgba(235,231,223,0),rgba(235,231,223,.82) 22%,rgba(235,231,223,.9))}
.amt:not(.is-gl) .veil{display:none}
.amt main{position:relative;z-index:2;display:block}
.amt .station{position:relative}
.amt .hero{min-height:100cqh;display:flex;flex-direction:column;justify-content:flex-end;padding:0 4cqw 9cqh}
.amt .hero-inner{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:24px 6cqw;align-items:end}
.amt .kicker{display:flex;gap:18px;align-items:baseline;flex-wrap:wrap}
.amt h1.name{font:500 12px var(--mono);letter-spacing:.2em;text-transform:uppercase}
.amt .role{font:500 12px var(--mono);letter-spacing:.2em;color:var(--accent)}
.amt .lead{font:400 clamp(26px,2.6cqw,38px)/1.18 var(--serif);letter-spacing:-.01em;margin-top:18px;max-width:20em}
.amt .cta{display:flex;gap:12px;flex-wrap:wrap}
.amt .btn{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;border-radius:999px;font:500 15px var(--sans);text-decoration:none;border:1px solid var(--ink);transition:background .35s var(--ease),color .35s var(--ease)}
.amt .btn.dark{background:var(--ink);color:var(--paper)}
.amt .btn:hover{background:var(--accent);border-color:var(--accent);color:var(--paper)}

.amt .sec{padding-top:125cqh}
.amt .content{margin-left:56cqw;width:min(36cqw,520px);padding:0 0 10cqh;scroll-margin-top:12cqh}
.amt .label{display:flex;gap:14px;align-items:baseline;margin-bottom:34px;padding-bottom:14px;border-bottom:1px solid var(--ink)}
.amt .label .no{font:500 12px var(--mono);color:var(--accent)}
.amt .label h2{font:500 12px var(--mono);letter-spacing:.2em}
.amt .display{display:none}

.amt .svc{list-style:none;display:grid;gap:40px}
.amt .svc li{display:grid;grid-template-columns:44px 1fr;gap:6px 0}
.amt .svc .num{font:500 12px var(--mono);color:var(--accent);padding-top:10px}
.amt .svc h3{font:600 30px/1.15 var(--serif);letter-spacing:-.015em}
.amt .svc p{grid-column:2;color:var(--muted);margin-top:4px}

.amt .how{display:grid;gap:0}
.amt .how div{padding:20px 0;border-bottom:1px solid var(--line)}
.amt .how div:first-child{padding-top:0}
.amt .how h3{font:600 24px/1.2 var(--serif);letter-spacing:-.01em;margin-bottom:4px}
.amt .how p{color:var(--muted);font-size:16px}

.amt .about p.intro{font:400 24px/1.35 var(--serif);letter-spacing:-.005em}
.amt .about ul{list-style:none;margin-top:26px;border-top:1px solid var(--line)}
.amt .about li{padding:13px 0 13px 28px;border-bottom:1px solid var(--line);position:relative;font-size:16px}
.amt .about li::before{content:"";position:absolute;left:0;top:25px;width:14px;height:1px;background:var(--accent)}

.amt .contact .big{font:400 clamp(30px,2.8cqw,40px)/1.15 var(--serif);letter-spacing:-.015em}
.amt .links{margin-top:38px;border-top:1px solid var(--ink)}
.amt .links div{display:flex;justify-content:space-between;align-items:center;gap:16px;border-bottom:1px solid var(--line);min-height:56px}
.amt .links span{font:500 11px var(--mono);letter-spacing:.18em;color:var(--muted)}
.amt .links a{font:400 16px var(--sans);text-decoration:none;padding:12px 0;background:linear-gradient(var(--accent),var(--accent)) left bottom/0 1px no-repeat;transition:background-size .4s var(--ease)}
.amt .links a:hover{background-size:100% 1px}
.amt .lead,.amt .svc h3,.amt .how h3,.amt .about p.intro,.amt .contact .big{font-variation-settings:'opsz' 11}
.amt .lead,.amt .about p.intro,.amt .contact .big{font-weight:500}
.amt footer{margin-left:56cqw;padding:12cqh 0 40px;font:400 11px var(--mono);letter-spacing:.16em;color:var(--muted);position:relative;z-index:2}

.amt.is-gl .reveal{opacity:var(--o,1);transform:translate3d(0,calc((1 - var(--o,1)) * 18px),0)}

@container amt (max-width:${NARROW}px){
  .amt header{padding:18px 18px 26px;background:linear-gradient(to bottom,rgba(235,231,223,.96) 55%,rgba(235,231,223,0))}
  .amt nav{display:none}
  .amt .hud{left:auto;right:18px;top:27px;bottom:auto;gap:10px}
  .amt .hud .bar,.amt .hud .hud-name{display:none}
  .amt .hero{padding:0 18px 12cqh}
  .amt .hero-inner{grid-template-columns:1fr}
  .amt .lead{font-size:27px}
  .amt .sec{padding-top:100cqh}
  .amt .content{margin:0;width:auto;padding:28px 18px 8cqh;
    background:linear-gradient(to bottom,rgba(235,231,223,0),rgba(235,231,223,.94) 48px)}
  .amt .svc h3{font-size:26px}
  .amt .svc li{grid-template-columns:34px 1fr}
  .amt footer{margin:0;padding:6cqh 18px 56px}
}

.amt:not(.is-gl) .sec{padding-top:14cqh}
.amt:not(.is-gl) .hero{min-height:auto;padding-top:22cqh}
.amt:not(.is-gl) .content{margin-left:auto;margin-right:auto;width:min(92cqw,680px);background:none}
.amt:not(.is-gl) footer{margin-left:auto;margin-right:auto;width:min(92cqw,680px)}
.amt:not(.is-gl) .display{display:block;font:italic 600 clamp(56px,11cqw,128px)/.95 var(--serif);letter-spacing:-.03em;margin-bottom:34px;font-variation-settings:'opsz' 30}
.amt:not(.is-gl) .hero .display{font-style:normal;font-weight:800;font-size:clamp(64px,13cqw,190px);margin-bottom:40px;font-variation-settings:'opsz' 30}
.amt:not(.is-gl) .display em{font-style:inherit;color:var(--accent)}
@container amt (max-width:${NARROW}px){.amt:not(.is-gl) .content{width:auto}.amt:not(.is-gl) footer{width:auto}}
`

const prevent = (e: MouseEvent) => e.preventDefault()

export function AnamorphicType() {
  useGoogleFonts('family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..900;1,6..96,400..900&family=Instrument+Sans:wght@400;500;600')
  const [gl, setGl] = useState(canUseGl)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const finderRef = useRef<HTMLDivElement>(null)
  const veilRef = useRef<HTMLDivElement>(null)
  const hudNoRef = useRef<HTMLElement>(null)
  const hudNameRef = useRef<HTMLSpanElement>(null)
  const hudBarRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!gl) return
    const root = rootRef.current
    const canvasHost = stageRef.current
    const scroller = scrollerRef.current
    const finder = finderRef.current
    const veil = veilRef.current
    const hudNo = hudNoRef.current
    const hudName = hudNameRef.current
    const hudBar = hudBarRef.current
    if (!root || !canvasHost || !scroller || !finder || !veil || !hudNo || !hudName || !hudBar) return
    const contents = Array.from(root.querySelectorAll<HTMLElement>('[data-c]'))
    return startAnamorphicScene({
      root,
      canvasHost,
      scroller,
      contents,
      finder,
      veil,
      hudNo,
      hudName,
      hudBar,
      words: WORDS,
      isPhone: (w) => w <= NARROW,
      onError: (err) => {
        console.error(err)
        canvasHost.replaceChildren()
        setGl(false)
      },
    })
  }, [gl])

  // ナビはページの # を変えず、内側のスクロールコンテナだけを動かす
  const jump = (id: string) => (e: MouseEvent) => {
    e.preventDefault()
    const sc = scrollerRef.current
    if (!sc) return
    if (id === 'top') {
      sc.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const el = sc.querySelector<HTMLElement>(`[data-id="${id}"]`)
    if (!el) return
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - sc.clientHeight * 0.12
    sc.scrollTo({ top, behavior: 'smooth' })
  }

  return (
    <div ref={rootRef} className={`amt${gl ? ' is-gl' : ''}`}>
      <style>{css}</style>
      <div ref={stageRef} aria-hidden="true" />
      <div ref={veilRef} className="veil" aria-hidden="true" />
      <div ref={finderRef} className="finder" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <div ref={scrollerRef} className="scroller thin-scroll" tabIndex={0} aria-label="Noa Hartwell, portfolio">
        <main>
          <section className="station hero">
            <p className="display" aria-hidden="true">
              Noa Hartwell
            </p>
            <div className="hero-inner reveal" data-c="0">
              <div>
                <div className="kicker">
                  <h1 className="name">Noa Hartwell</h1>
                  <div className="role">AI CONSULTANT &amp; ENGINEER · REMOTE</div>
                </div>
                <p className="lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>
              </div>
              <div className="cta">
                <a className="btn dark" href="mailto:hello@example.com" onClick={prevent}>
                  Email me
                </a>
                <a className="btn" href="#" onClick={prevent}>
                  LinkedIn
                </a>
              </div>
            </div>
          </section>

          <section className="station sec">
            <div className="content reveal" data-id="services" data-c="1">
              <p className="display" aria-hidden="true">
                What I do
              </p>
              <div className="label">
                <span className="no">02</span>
                <h2>WHAT I DO</h2>
              </div>
              <ul className="svc">
                <li>
                  <span className="num">01</span>
                  <h3>AI agents</h3>
                  <p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p>
                </li>
                <li>
                  <span className="num">02</span>
                  <h3>Generative AI apps</h3>
                  <p>
                    LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local models
                    when your data must stay in-house.
                  </p>
                </li>
                <li>
                  <span className="num">03</span>
                  <h3>AI training for teams</h3>
                  <p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p>
                </li>
              </ul>
            </div>
          </section>

          <section className="station sec">
            <div className="content reveal" data-id="how" data-c="2">
              <p className="display" aria-hidden="true">
                How I work
              </p>
              <div className="label">
                <span className="no">03</span>
                <h2>HOW I WORK</h2>
              </div>
              <div className="how">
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
            </div>
          </section>

          <section className="station sec about">
            <div className="content reveal" data-id="about" data-c="3">
              <p className="display" aria-hidden="true">
                About
              </p>
              <div className="label">
                <span className="no">04</span>
                <h2>ABOUT</h2>
              </div>
              <p className="intro">Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
              <ul>
                <li>Built two multi-agent LLM apps solo</li>
                <li>Tech lead for a local-LLM desktop app</li>
                <li>LLM-based code analysis for a legacy modernization project</li>
                <li>Earlier: AIOps platform, web and mobile apps</li>
              </ul>
            </div>
          </section>

          <section className="station sec contact">
            <div className="content reveal" data-id="contact" data-c="4">
              <p className="display" aria-hidden="true">
                Let’s talk<em>.</em>
              </p>
              <div className="label">
                <span className="no">05</span>
                <h2>CONTACT</h2>
              </div>
              <p className="big">Have an idea, or not sure where AI fits in your business? Let's talk.</p>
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
          </section>
        </main>
        <footer>© 2026 Noa Hartwell</footer>
      </div>

      <header>
        <a className="logo" href="#" onClick={jump('top')} aria-label="Noa Hartwell, home">
          NH
          <i />
        </a>
        <nav aria-label="Main">
          <a href="#" onClick={jump('services')}>
            SERVICES
          </a>
          <a href="#" onClick={jump('about')}>
            ABOUT
          </a>
          <a href="#" onClick={jump('contact')}>
            CONTACT
          </a>
        </nav>
      </header>

      <div className="hud" aria-hidden="true">
        <b ref={hudNoRef}>01</b>
        <span>/ 05</span>
        <span className="bar">
          <span ref={hudBarRef} />
        </span>
        <span ref={hudNameRef} className="hud-name">
          NOA HARTWELL
        </span>
      </div>
    </div>
  )
}
