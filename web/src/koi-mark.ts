import { reduced, onMotionChange } from './preferences';
import { MARK } from './mark';
import { paintFish, VARIETIES, type Point, type Variety } from './koi';

export type MarkOptions = {
  density?: number;
  dot?: number;
  radius?: number;
  wave?: number;
  src?: 'mark' | null;
  variety?: Variety;
  static?: boolean;
};

type Dot = {
  hx: number;
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  c: string;
  noise?: boolean;
};

const staticGrey = () => 26 + ((Math.random() * 44) | 0);
let markBytes: Uint8Array | undefined;
const markData = () =>
  (markBytes ||= (() => {
    const raw = Uint8Array.from(atob(MARK.gray), (c) => c.charCodeAt(0)),
      out = new Uint8Array(raw.length),
      R = 2;
    for (let y = 0; y < MARK.h; y++)
      for (let x = 0; x < MARK.w; x++) {
        let sum = 0,
          n = 0;
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            const yy = y + dy,
              xx = x + dx;
            if (yy >= 0 && xx >= 0 && yy < MARK.h && xx < MARK.w) {
              sum += raw[yy * MARK.w + xx];
              n++;
            }
          }
        out[y * MARK.w + x] = sum / n;
      }
    return out;
  })());

export class KoiMark {
  c: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  o: Required<Omit<MarkOptions, 'variety' | 'static'>> & MarkOptions;
  mouse: Point | null = null;
  t = 0;
  still: boolean;
  dots: Dot[] = [];
  w = 0;
  h = 0;
  dead = false;
  running = false;
  private events = new AbortController();
  private observer: ResizeObserver;
  private offMotion: () => void;
  private frame = 0;
  private touchAction: string;
  constructor(canvas: HTMLCanvasElement, opts: MarkOptions = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.o = {
      density: 1,
      dot: 1.6,
      radius: 46,
      wave: 1,
      src: 'mark',
      ...opts,
    };
    this.mouse = null;
    this.t = 0;
    this.touchAction = canvas.style.touchAction;
    canvas.style.touchAction = 'none';
    const at = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      this.mouse = [e.clientX - r.left, e.clientY - r.top];
    };
    canvas.addEventListener('pointerdown', at, { signal: this.events.signal });
    canvas.addEventListener('pointermove', at, { signal: this.events.signal });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'])
      canvas.addEventListener(
        t,
        () => {
          this.mouse = null;
        },
        { signal: this.events.signal },
      );
    this.still = reduced();
    this.build();
    this.observer = new ResizeObserver(() => {
      if (!this.dead) {
        this.build();
        if (this.still) this.draw();
      }
    });
    this.observer.observe(canvas);
    this.offMotion = onMotionChange(() => {
      this.still = reduced();
      this.stop();
      this.still ? this.draw() : this.start();
    });
    this.still ? this.draw() : this.start();
  }
  start() {
    if (this.running || this.dead) return;
    this.running = true;
    this.frame = requestAnimationFrame(() => this.loop());
  }
  build() {
    const r = this.c.getBoundingClientRect(),
      dpr = Math.min(2, devicePixelRatio || 1);
    if (!r.width || !r.height) {
      this.w = 0;
      this.dots = [];
      return;
    }
    this.w = r.width;
    this.h = r.height;
    this.c.width = r.width * dpr;
    this.c.height = r.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const off = document.createElement('canvas');
    off.width = this.w;
    off.height = this.h;
    const o = off.getContext('2d', { willReadFrequently: true })!;
    if (this.o.src) return this.sampleMark();
    {
      const len = Math.min(this.w * 0.86, this.h * 2.6);
      paintFish(
        o,
        {
          x: this.w / 2 - len * 0.5,
          y: this.h / 2 + len * 0.04,
          a: Math.PI - 0.12,
          len,
          v: this.o.variety || VARIETIES[0],
          phase: 1.2,
          amp: 1.4,
          turn: -0.5,
        },
        1,
        1,
      );
    }
    const d = o.getImageData(0, 0, this.w, this.h).data,
      dots: Dot[] = [];
    const tries = this.w * this.h * (this.o.src ? 0.3 : 0.16) * this.o.density;
    for (let i = 0; i < tries; i++) {
      const x = Math.random() * this.w,
        y = Math.random() * this.h,
        k = ((y | 0) * this.w + (x | 0)) * 4;
      if (d[k + 3] < 90) continue;
      const lum = (d[k] + d[k + 1] + d[k + 2]) / 765;
      if (this.o.src && lum < 0.12) continue;
      const keep = d[k + 3] < 200 ? 0.35 : 0.55 + lum * 0.45;
      if (Math.random() > keep) continue;
      dots.push({
        hx: x,
        hy: y,
        x,
        y,
        vx: 0,
        vy: 0,
        c: `rgb(${d[k]},${d[k + 1]},${d[k + 2]})`,
      });
    }
    this.dots = dots;
  }
  sampleMark() {
    const g = markData(),
      s = Math.min((this.w * 0.92) / MARK.w, (this.h * 0.92) / MARK.h);
    const ox = (this.w - MARK.w * s) / 2,
      oy = (this.h - MARK.h * s) / 2,
      dots: Dot[] = [],
      statics: Dot[] = [];
    const at = (x: number, y: number) => {
      const bx = Math.floor((x - ox) / s),
        by = Math.floor((y - oy) / s);
      return bx >= 0 && by >= 0 && bx < MARK.w && by < MARK.h
        ? g[by * MARK.w + bx]
        : 0;
    };
    const step = (this.o.dot * 1.15) / Math.sqrt(this.o.density);
    for (let y = 0; y < this.h; y += step)
      for (let x = 0; x < this.w; x += step) {
        const px = x + Math.random() * step,
          py = y + Math.random() * step,
          v = at(px, py);
        if (v / 255 < 0.12) continue;
        const c = Math.min(255, (v * 1.25) | 0);
        dots.push({
          hx: px,
          hy: py,
          x: px,
          y: py,
          vx: 0,
          vy: 0,
          c: `rgb(${c},${c},${c})`,
        });
      }
    if (this.o.static)
      for (let i = 0, n = this.w * this.h * 0.2; i < n; i++) {
        const x = Math.random() * this.w,
          y = Math.random() * this.h;
        if (at(x, y) / 255 >= 0.12) continue;
        const v = staticGrey();
        statics.push({
          hx: x,
          hy: y,
          x,
          y,
          vx: 0,
          vy: 0,
          c: `rgb(${v},${v},${v})`,
          noise: true,
        });
      }
    this.dots = statics.concat(dots);
  }
  loop() {
    if (this.dead || this.still) {
      this.running = false;
      return;
    }
    if (!this.w) this.build();
    if (this.w && document.visibilityState === 'visible') {
      this.t += 1 / 60;
      this.step();
      this.draw();
    }
    this.frame = requestAnimationFrame(() => this.loop());
  }
  stop() {
    cancelAnimationFrame(this.frame);
    this.running = false;
  }
  resize() {
    this.build();
    if (this.still) this.draw();
  }
  destroy() {
    this.dead = true;
    this.stop();
    this.events.abort();
    this.observer.disconnect();
    this.offMotion();
    this.c.style.touchAction = this.touchAction;
  }
  step() {
    const R = this.o.radius,
      m = this.mouse;
    for (const p of this.dots) {
      const wave = p.noise
        ? 0
        : Math.sin(this.t * 1.6 - p.hx / 34) *
          2.2 *
          this.o.wave *
          (p.hx / this.w);
      let ax = (p.hx - p.x) * 0.06,
        ay = (p.hy + wave - p.y) * 0.06;
      if (m) {
        const dx = p.x - m[0],
          dy = p.y - m[1],
          d = Math.hypot(dx, dy);
        if (d < R && d > 0.1) {
          const f = (1 - d / R) ** 2 * 5.5;
          ax += (dx / d) * f;
          ay += (dy / d) * f;
        }
      }
      p.vx = (p.vx + ax) * 0.82;
      p.vy = (p.vy + ay) * 0.82;
      p.x += p.vx;
      p.y += p.vy;
    }
  }
  draw() {
    const { ctx } = this,
      s = this.o.dot;
    ctx.clearRect(0, 0, this.w, this.h);
    for (const p of this.dots) {
      if (p.noise && !this.still && Math.random() < 0.04) {
        const n = staticGrey();
        p.c = `rgb(${n},${n},${n})`;
      }
      ctx.fillStyle = p.c;
      const d = p.noise ? 1 : s;
      ctx.fillRect(p.x, p.y, d, d);
    }
  }
}
