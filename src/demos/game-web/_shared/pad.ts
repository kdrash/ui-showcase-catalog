import { isDemoActive } from './active'
// ゲームパッド (標準配置) を毎フレーム読むための小さな部品。
// 0:A 1:B 2:X 3:Y 4:LB 5:RB 6:LT 7:RT 8:Back 9:Start 12-15: 十字 (上 下 左 右)

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const

export interface PadFrame {
  connected: boolean
  /** 左スティック (-1..1、遊びを除いた値) */
  lx: number; ly: number
  /** 右スティック */
  rx: number; ry: number
  /** 十字キーか左スティックを 4 方向に丸めたもの */
  dx: -1 | 0 | 1; dy: -1 | 0 | 1
  held: (b: number) => boolean
  pressed: (b: number) => boolean
  released: (b: number) => boolean
}

const dead = (v: number, d = 0.22) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d))

export class PadReader {
  private prev: boolean[] = []
  /** root を渡すと、そのデモが触られている間だけ読む (カタログに並んだ他のデモと同時に動かないように) */
  constructor(private root?: () => Element | null) {}
  poll(): PadFrame {
    const live = !this.root || isDemoActive(this.root())
    const pads = live && typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []
    let gp: Gamepad | null = null
    for (const p of pads) if (p && p.connected) { gp = p; break }
    const now: boolean[] = gp ? gp.buttons.map((b) => b.pressed || b.value > 0.5) : []
    const prev = this.prev
    this.prev = now
    const lx = gp ? dead(gp.axes[0] ?? 0) : 0, ly = gp ? dead(gp.axes[1] ?? 0) : 0
    const rx = gp ? dead(gp.axes[2] ?? 0) : 0, ry = gp ? dead(gp.axes[3] ?? 0) : 0
    let dx = 0, dy = 0
    if (now[PAD.LEFT]) dx = -1; else if (now[PAD.RIGHT]) dx = 1
    if (now[PAD.UP]) dy = -1; else if (now[PAD.DOWN]) dy = 1
    if (!dx && !dy && (Math.abs(lx) > 0.5 || Math.abs(ly) > 0.5)) {
      if (Math.abs(lx) > Math.abs(ly)) dx = Math.sign(lx); else dy = Math.sign(ly)
    }
    return {
      connected: !!gp, lx, ly, rx, ry, dx: dx as -1 | 0 | 1, dy: dy as -1 | 0 | 1,
      held: (b) => !!now[b],
      pressed: (b) => !!now[b] && !prev[b],
      released: (b) => !now[b] && !!prev[b],
    }
  }
  /** 振動 (対応しているパッドだけ) */
  rumble(ms = 60, strong = 0.4, weak = 0.6) {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []
    for (const p of pads) {
      const act = (p as unknown as { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } } | null)?.vibrationActuator
      if (act?.playEffect) act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {})
    }
  }
}

/** 方向の押しっぱなしを「最初の一歩 → 少し待つ → だんだん速く連続」に変える */
export class DirRepeater {
  private key = ''
  private timer = 0
  private count = 0
  constructor(private delay = 0.3, private interval = 0.12, private minInterval = 0.06) {}
  /** 最初の一歩を呼び出し側で済ませたときに使う (ここからは連続分だけを返す) */
  prime(dx: number, dy: number) { this.key = `${dx},${dy}`; this.timer = this.delay; this.count = 0 }
  /** 今フレームで動かすべきなら方向を返す */
  step(dx: number, dy: number, dt: number): { dx: number; dy: number; repeat: number } | null {
    const k = `${dx},${dy}`
    if (!dx && !dy) { this.key = ''; return null }
    if (k !== this.key) { this.key = k; this.timer = this.delay; this.count = 0; return { dx, dy, repeat: 0 } }
    this.timer -= dt
    if (this.timer <= 0) {
      this.count++
      this.timer = Math.max(this.minInterval, this.interval - this.count * 0.008)
      return { dx, dy, repeat: this.count }
    }
    return null
  }
}
