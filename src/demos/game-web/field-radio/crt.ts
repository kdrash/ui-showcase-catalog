// ブラウン管。中身は低解像度の 2D キャンバスに「赤 = 琥珀の蛍光体、緑 = 緑の蛍光体」として描き、
// WebGL の 1 パスで、湾曲・走査線・にじみ・砂嵐・縦流れ・電源投入をかけて表示する。

const VERT = `attribute vec2 p; varying vec2 vUv; void main(){ vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`
const FRAG = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform float uTime, uNoise, uRoll, uPower, uScan, uFlash;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 samp(vec2 uv){ return texture2D(uTex, uv).rg; }
void main(){
  vec2 uv = vUv * 2. - 1.;
  uv *= 1. + vec2(uv.y * uv.y, uv.x * uv.x) * vec2(.030, .042);
  uv = uv * .5 + .5;
  float edge = smoothstep(0., .012, uv.x) * smoothstep(0., .012, 1. - uv.x) * smoothstep(0., .016, uv.y) * smoothstep(0., .016, 1. - uv.y);
  vec2 q = vec2(uv.x, 1. - uv.y);
  // 電源投入: 横一本の線から縦に開く
  float open = max(uPower, .006);
  q.y = (q.y - .5) / open + .5;
  float inside = step(0., q.y) * step(q.y, 1.);
  q.y = fract(q.y + uRoll);
  float row = floor(q.y * uRes.y);
  q.x += (hash(vec2(row, floor(uTime * 50.))) - .5) * uNoise * .003;
  vec2 px = 1. / uRes;
  vec2 c = samp(q);
  vec2 gl = samp(q + vec2(px.x * 1.5, 0.)) + samp(q - vec2(px.x * 1.5, 0.)) + samp(q + vec2(0., px.y * 1.5)) + samp(q - vec2(0., px.y * 1.5));
  gl += samp(q + px * vec2(3.5, 0.)) + samp(q - px * vec2(3.5, 0.)) + samp(q + px * vec2(2.2, 2.2)) + samp(q - px * vec2(2.2, 2.2)) + samp(q + px * vec2(2.2, -2.2)) + samp(q - px * vec2(2.2, -2.2));
  gl /= 10.;
  vec2 v = c * .92 + gl * .62;
  float scan = .74 + .26 * sin(uv.y * uScan * 6.28318);
  v *= scan;
  float n = hash(q * uRes + fract(uTime) * 91.7);
  v.g += step(1. - uNoise * .07, n) * .55 + n * uNoise * .05;
  vec3 green = vec3(.26, 1., .46), amber = vec3(1., .66, .14);
  vec3 col = amber * v.r + green * v.g;
  col += vec3(.5, .5, .4) * smoothstep(.95, 1.5, max(v.r, v.g));
  col += vec3(.006, .03, .016);
  col *= 1. + uFlash * .8;
  col *= mix(4., 1., smoothstep(0., .6, uPower));
  col *= inside * edge;
  col *= 1. - .42 * pow(length(vUv - .5) * 1.42, 2.6);
  col *= 1. - .025 * sin(uTime * 113.);
  gl_FragColor = vec4(col, 1.);
}`

export interface CrtUniforms { time: number; noise: number; roll: number; power: number; flash: number }

export class Crt {
  /** 中身を描く低解像度のキャンバス */
  src = document.createElement('canvas')
  ctx = this.src.getContext('2d')!
  W = 1; H = 1
  private out = document.createElement('canvas')
  private gl: WebGLRenderingContext | null
  private prog: WebGLProgram | null = null
  private tex: WebGLTexture | null = null
  private buf: WebGLBuffer | null = null
  private loc: Record<string, WebGLUniformLocation | null> = {}
  private scan = 200

  constructor(host: HTMLElement) {
    this.out.style.cssText = 'display:block;width:100%;height:100%'
    host.appendChild(this.out)
    const gl = this.out.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
    this.gl = gl
    if (!gl) { // WebGL が無ければ素の絵を出す
      this.out.remove()
      this.src.style.cssText = 'display:block;width:100%;height:100%;image-rendering:pixelated'
      host.appendChild(this.src)
      return
    }
    const sh = (type: number, text: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); return s }
    const prog = gl.createProgram()!
    const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG)
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error('field-radio: shader', gl.getShaderInfoLog(fs), gl.getProgramInfoLog(prog))
    gl.deleteShader(vs); gl.deleteShader(fs)
    gl.useProgram(prog)
    this.prog = prog
    this.buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    for (const n of ['uTex', 'uRes', 'uTime', 'uNoise', 'uRoll', 'uPower', 'uScan', 'uFlash']) this.loc[n] = gl.getUniformLocation(prog, n)
  }

  /** cssW×cssH の枠に、1 画素 = ps CSS ピクセルの粗さで合わせる */
  resize(cssW: number, cssH: number, ps: number) {
    this.W = Math.max(8, Math.round(cssW / ps)); this.H = Math.max(8, Math.round(cssH / ps))
    this.src.width = this.W; this.src.height = this.H
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.out.width = Math.round(cssW * dpr); this.out.height = Math.round(cssH * dpr)
    // 走査線は 3 画素より細かくしない (細かすぎると縞が消えるか、もやになる)
    this.scan = this.out.height / Math.max(3, Math.round(ps * dpr))
    this.gl?.viewport(0, 0, this.out.width, this.out.height)
  }

  present(u: CrtUniforms) {
    const gl = this.gl
    if (!gl || !this.prog) return
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.src)
    gl.uniform1i(this.loc.uTex, 0)
    gl.uniform2f(this.loc.uRes, this.W, this.H)
    gl.uniform1f(this.loc.uTime, u.time % 600)
    gl.uniform1f(this.loc.uNoise, u.noise)
    gl.uniform1f(this.loc.uRoll, u.roll)
    gl.uniform1f(this.loc.uPower, u.power)
    gl.uniform1f(this.loc.uScan, this.scan)
    gl.uniform1f(this.loc.uFlash, u.flash)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  dispose() {
    const gl = this.gl
    if (gl) {
      gl.deleteTexture(this.tex); gl.deleteBuffer(this.buf); gl.deleteProgram(this.prog)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    this.out.remove(); this.src.remove()
  }
}
