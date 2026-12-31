// The city: every day is a tower, every application is a floor. When a company answers, its floor lights up.
// This week stands at the water. Each week before it is one street further back.
import { app, h, look, STAGE, fmt, day, pl, $ } from './ui.js';
import { mul, perspective, ortho, lookAt, project, invert, program } from './gl.js';
import * as S from './shaders.js';
import { weekStart } from './moves.js';
import { CELL, KIND, plan } from './plan.js';
import { openApp } from './sheet.js';

const FOOT = 2.05;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const isDay = () => document.documentElement.dataset.theme === 'light';

class City {
  constructor() {
    this.canvas = h('canvas', { 'aria-hidden': 'true' });
    this.marks = h('div', { class: 'city-marks', 'aria-hidden': 'true' });
    this.el = h('div', { class: 'city3d' }, this.canvas, this.marks);
    const gl = this.canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('No WebGL');
    this.gl = gl;
    this.hdr =
      !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.cam = { yaw: -0.46, pitch: 0.215, zoom: 1, back: 0 };
    this.want = { ...this.cam };
    this.time = 0;
    this.day = Number(isDay());
    this.hover = -1;
    this.only = -1;
    this.born = new Map();
    this.slow = 0;
    this.scale = 1;
    this.setup();
    this.listen();
  }
  setup() {
    const gl = this.gl,
      buf = (data, type = gl.ARRAY_BUFFER) => {
        const b = gl.createBuffer();
        gl.bindBuffer(type, b);
        gl.bufferData(type, data, gl.STATIC_DRAW);
        return b;
      };
    this.pBox = program(gl, S.BOX_VS, S.BOX_FS);
    this.pDepth = program(gl, S.BOX_VS, S.DEPTH_FS);
    this.pGround = program(gl, S.GROUND_VS, S.GROUND_FS);
    this.pCar = program(gl, S.CAR_VS, S.CAR_FS);
    this.pBeam = program(gl, S.BEAM_VS, S.BEAM_FS);
    this.pSky = program(gl, S.FULL_VS, S.SKY_FS);
    this.pDown = program(gl, S.FULL_VS, S.DOWN_FS);
    this.pFinal = program(gl, S.FULL_VS, S.FINAL_FS);
    // One cube, drawn once for every floor.
    const v = [];
    for (const [n, a, b] of [
      [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
      ],
      [
        [-1, 0, 0],
        [0, 0, 1],
        [0, 1, 0],
      ],
      [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
      ],
      [
        [0, 0, -1],
        [-1, 0, 0],
        [0, 1, 0],
      ],
      [
        [0, 1, 0],
        [1, 0, 0],
        [0, 0, -1],
      ],
    ])
      for (const [s, t] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, -1],
        [1, 1],
        [-1, 1],
      ])
        v.push(...n.map((c, i) => (c + a[i] * s + b[i] * t) / 2 + (i === 1 ? 0.5 : 0)), ...n);
    this.vaoBox = gl.createVertexArray();
    gl.bindVertexArray(this.vaoBox);
    buf(new Float32Array(v));
    for (const [i, o] of [
      [0, 0],
      [1, 12],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, o);
    }
    this.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    for (const [i, n, o] of [
      [2, 3, 0],
      [3, 3, 12],
      [4, 4, 24],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, o);
      gl.vertexAttribDivisor(i, 1);
    }
    this.vaoQuad = gl.createVertexArray();
    gl.bindVertexArray(this.vaoQuad);
    buf(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]));
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vaoCar = gl.createVertexArray();
    gl.bindVertexArray(this.vaoCar);
    this.carBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.carBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);

    this.shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.DEPTH_COMPONENT24,
      2048,
      2048,
      0,
      gl.DEPTH_COMPONENT,
      gl.UNSIGNED_INT,
      null,
    );
    for (const [k, x] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, x);
    this.fboShadow = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboShadow);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0);
    gl.drawBuffers([gl.NONE]);
  }
  target(w, hh, depth) {
    const gl = this.gl,
      t = { w, h: hh, tex: gl.createTexture(), fbo: gl.createFramebuffer() };
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, hh, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, hh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    if (depth) {
      t.rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, hh);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rb);
    }
    return t;
  }
  resize() {
    const gl = this.gl,
      dpr = Math.min(devicePixelRatio || 1, 2) * this.scale,
      w = Math.round(this.canvas.clientWidth * dpr),
      hh = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !hh) return false;
    if (this.w === w && this.h === hh) return true;
    for (const t of this.targets ?? []) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fbo);
      if (t.rb) gl.deleteRenderbuffer(t.rb);
    }
    for (const r of this.msRb ?? []) gl.deleteRenderbuffer(r);
    if (this.ms) gl.deleteFramebuffer(this.ms);
    Object.assign(this, { w, h: hh });
    this.canvas.width = w;
    this.canvas.height = hh;
    this.main = this.target(w, hh);
    this.mirror = this.target(w >> 1, hh >> 1, true);
    this.blur = [2, 4, 8, 16].map((d) =>
      this.target(Math.max(2, Math.floor(w / d)), Math.max(2, Math.floor(hh / d))),
    );
    this.targets = [this.main, this.mirror, ...this.blur];
    this.ms = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ms);
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    this.msRb = [
      [this.hdr ? gl.RGBA16F : gl.RGBA8, gl.COLOR_ATTACHMENT0],
      [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
    ].map(([f, at]) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, w, hh);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
      return r;
    });
    return true;
  }

  // New data. Floors already standing stay put, a new one comes down from above.
  update(applications, today, example = false) {
    const first = !this.floors || (this.example && !example);
    if (first) this.born.clear();
    this.example = example;
    const p = plan(applications, today);
    Object.assign(this, { floors: p.floors, weeks: p.weeks, tall: p.tall, today });
    this.apps = new Map(applications.map((a) => [a.num, a]));
    const n = p.floors.length;
    p.floors.forEach((f, i) => {
      if (!this.born.has(f.num))
        this.born.set(f.num, calm.matches ? -9 : first ? 0.25 + (i / n) * 1.9 : this.time + 0.15);
    });
    const data = [];
    for (const f of p.floors)
      data.push(f.x, f.y, f.z, FOOT, f.tall * 0.9, FOOT, f.kind, f.num, rand(f.num, 3), this.born.get(f.num));
    // Each tower stands on a low base, so an empty day is still a place in the city.
    for (let w = 0; w < p.weeks; w++)
      for (let d = 0; d < 7; d++)
        data.push((d - 3) * CELL[0], 0, -w * CELL[1], 2.5, 0.1, 2.5, 3, -5, 0.5, -9);
    // Scenery on both sides and behind. It is not data, so it stays dark and pale.
    for (let w = 0; w < p.weeks + 14; w++)
      for (let c = -16; c <= 16; c++) {
        if (Math.abs(c) <= 3 && w < p.weeks) continue;
        const r = rand(c, w);
        if (r < 0.13) continue;
        const edge = Math.abs(c) <= 3 ? w - p.weeks : Math.abs(c) - 4;
        const up = (0.5 + rand(w, c) ** 2.2 * 5.5) * Math.min(1, 0.35 + edge * 0.22),
          a = 1.5 + rand(c + 9, w) * 1.2,
          b = 1.5 + rand(c, w + 9) * 1.5;
        data.push(c * CELL[0], 0, -w * CELL[1], a, up, b, 3, -5, r, -9);
        if (r > 0.6)
          data.push(c * CELL[0], up, -w * CELL[1], a * 0.62, up * 0.35, b * 0.62, 3, -5, r + 1, -9);
      }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    this.count = data.length / 10;
    this.beams = p.floors.filter((f) => this.apps.get(f.num).stage === 'offer').slice(-3);
    this.cars = Array.from({ length: 90 }, (_, i) => ({
      across: rand(i, 1) < 0.5,
      lane: Math.floor(rand(i, 2) * 12),
      at: rand(i, 3),
      speed: (0.5 + rand(i, 4)) * (rand(i, 5) < 0.5 ? 1 : -1),
    }));
    this.pins();
    this.dirty = true;
  }
  pins() {
    this.tags = this.rows = [];
    this.marks.replaceChildren();
    if (this.example) return;
    const S = app.S,
      next = new Map(S.interviews.filter((i) => i.on_date >= S.today).map((i) => [i.num, i]));
    const top = [...this.floors].reverse();
    const picks = [
      ...top
        .filter((f) => this.apps.get(f.num).stage === 'offer')
        .slice(0, 2)
        .map((f) => [f, 'Offer']),
      ...top
        .filter((f) => next.has(f.num) && this.apps.get(f.num).stage !== 'offer')
        .slice(0, 3)
        .map((f) => [f, `Interview ${fmt(next.get(f.num).on_date)}`]),
    ];
    this.tags = picks.map(([f, t]) => ({
      f,
      el: h(
        'div',
        { class: 'pin' },
        h(
          'span',
          { class: 'pin-in' },
          h('b', { class: 'pv' }, this.apps.get(f.num).company),
          h('span', null, t),
        ),
      ),
    }));
    const monday = weekStart(S.today);
    this.rows = Array.from({ length: Math.min(this.weeks, 60) }, (_, w) => {
      const d = day(monday);
      d.setDate(d.getDate() - w * 7);
      return {
        w,
        el: h('span', { class: 'street' }, w ? `Week of ${fmt(d.toLocaleDateString('en-CA'))}` : 'This week'),
      };
    });
    this.marks.replaceChildren(...this.rows.map((r) => r.el), ...this.tags.map((t) => t.el));
  }

  camera() {
    const c = this.cam,
      narrow = this.canvas.clientWidth < 860,
      aspect = this.w / this.h,
      peak = Math.max(0, ...this.floors.map((f) => f.y)),
      dist = (narrow ? 58 : clamp(42 + peak * 0.5, 44, 53) + (aspect < 1.5 ? 6 : 0)) / c.zoom,
      at = [0, narrow ? 3.4 : 3.1, -c.back * CELL[1] - Math.min(this.weeks - 1, 4) * 1.35],
      eye = [
        at[0] + Math.sin(c.yaw) * Math.cos(c.pitch) * dist,
        at[1] + Math.sin(c.pitch) * dist,
        at[2] + Math.cos(c.yaw) * Math.cos(c.pitch) * dist,
      ],
      proj = perspective(0.52, aspect, 1, 240, narrow ? 0 : 0.42, narrow ? -0.3 : -0.02),
      view = lookAt(eye, at);
    return { eye, vp: mul(proj, view), at, right: [view[0], view[4], view[8]] };
  }
  ray(e) {
    if (this.example) return null;
    const b = this.canvas.getBoundingClientRect(),
      x = ((e.clientX - b.left) / b.width) * 2 - 1,
      y = 1 - ((e.clientY - b.top) / b.height) * 2,
      { eye, vp } = this.camera(),
      m = invert(vp),
      p = [0, 1, 2, 3].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] + m[12 + r]),
      d = [0, 1, 2].map((i) => p[i] / p[3] - eye[i]);
    let best = null,
      near = Infinity;
    for (const f of this.floors) {
      const lo = [f.x - FOOT / 2, f.y, f.z - FOOT / 2],
        hi = [f.x + FOOT / 2, f.y + f.tall, f.z + FOOT / 2];
      let a = 0,
        z = Infinity;
      for (let i = 0; i < 3; i++) {
        const s = (lo[i] - eye[i]) / d[i],
          t = (hi[i] - eye[i]) / d[i];
        a = Math.max(a, Math.min(s, t));
        z = Math.min(z, Math.max(s, t));
      }
      if (a <= z && a < near) {
        near = a;
        best = f;
      }
    }
    return best;
  }
  listen() {
    const c = this.canvas,
      tip = $('#tip');
    let grab = null;
    const point = (e) => {
      const f = this.ray(e);
      this.hover = f?.num ?? -1;
      c.style.cursor = f ? 'pointer' : 'grab';
      this.dirty = true;
      if (!f) return void (tip.hidden = true);
      const a = this.apps.get(f.num);
      tip.replaceChildren(
        h('div', { class: 'strong pv' }, a.company),
        h('div', null, a.role),
        h('div', { class: `tip-stage ${look(a.stage)}` }, `${STAGE[a.stage]}, sent ${fmt(a.date)}`),
      );
      tip.hidden = false;
      tip.style.left = `${Math.min(e.clientX + 16, innerWidth - 290)}px`;
      tip.style.top = `${Math.min(e.clientY + 18, innerHeight - 100)}px`;
    };
    c.addEventListener('pointerdown', (e) => {
      grab = { x: e.clientX, y: e.clientY, yaw: this.want.yaw, pitch: this.want.pitch, moved: false };
      this.touched = true;
    });
    addEventListener('pointermove', (e) => {
      if (grab) {
        const dx = e.clientX - grab.x,
          dy = e.clientY - grab.y;
        if (Math.hypot(dx, dy) > 5 && !grab.moved) {
          grab.moved = true;
          tip.hidden = true;
          this.hover = -1;
          c.style.cursor = 'grabbing';
        }
        if (grab.moved) {
          this.want.yaw = clamp(grab.yaw - dx * 0.0045, -1.35, 1.35);
          if (e.pointerType !== 'touch') this.want.pitch = clamp(grab.pitch + dy * 0.003, 0.09, 1.1);
          this.dirty = true;
        }
      } else if (e.target === c && e.pointerType !== 'touch') point(e);
    });
    addEventListener('pointerup', (e) => {
      if (grab && !grab.moved && e.target === c) {
        const f = this.ray(e);
        if (f) openApp(f.num);
      }
      grab = null;
    });
    addEventListener('pointercancel', () => {
      grab = null;
    });
    c.addEventListener('pointerleave', () => {
      tip.hidden = true;
      this.hover = -1;
      this.dirty = true;
    });
    // Pinching, or the wheel with Ctrl, moves closer. A plain wheel still scrolls the page.
    c.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.zoom(Math.exp(-e.deltaY * 0.01));
      },
      { passive: false },
    );
    new IntersectionObserver(([e]) => {
      this.seen = e.isIntersecting;
      this.wake();
    }).observe(this.el);
    document.addEventListener('visibilitychange', () => this.wake());
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    c.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this.w = 0;
      this.targets = this.msRb = this.ms = null;
      this.setup();
      this.update([...this.apps.values()], this.today);
      this.wake();
    });
  }
  zoom(by) {
    this.want.zoom = clamp(this.want.zoom * by, 0.7, 2.6);
    this.dirty = true;
  }
  // Walks to an earlier or later week.
  walk(by) {
    this.want.back = clamp(Math.round(this.want.back) + by, 0, Math.max(0, this.weeks - 1));
    this.dirty = true;
    return this.want.back;
  }
  filter(kind) {
    this.only = kind === null ? -1 : KIND[kind];
    this.dirty = true;
  }
  // Points at one application, for example while the mouse is over it in a list.
  show(num) {
    const f = this.floors.find((x) => x.num === num);
    this.hover = f ? num : -1;
    this.dirty = true;
  }
  wake() {
    if (this.on || this.lost) return;
    if (this.seen && !document.hidden && this.el.isConnected) {
      this.on = true;
      this.last = 0;
      requestAnimationFrame((t) => this.frame(t));
    }
  }
  frame(t) {
    if (!this.seen || document.hidden || this.lost || !this.el.isConnected) {
      this.on = false;
      return;
    }
    requestAnimationFrame((x) => this.frame(x));
    const dt = this.last ? Math.min(0.1, (t - this.last) / 1000) : 0.016;
    this.last = t;
    this.time += dt;
    // A slow computer gets fewer pixels before it gets fewer frames.
    if (dt > 0.034 && this.time > 1) {
      if (++this.slow > 24 && this.scale > 0.5) {
        this.scale -= 0.2;
        this.slow = 0;
      }
    } else this.slow = Math.max(0, this.slow - 0.5);
    const day = Number(isDay()),
      c = this.cam,
      w = this.want,
      ease = calm.matches ? 1 : 1 - Math.exp(-dt * 5);
    if (!calm.matches && !this.touched) w.yaw = -0.46 + Math.sin(this.time * 0.09) * 0.2;
    let moving = Math.abs(day - this.day) > 0.002;
    this.day = moving ? this.day + (day - this.day) * (calm.matches ? 1 : 1 - Math.exp(-dt * 3.2)) : day;
    for (const k of Object.keys(c)) {
      if (Math.abs(w[k] - c[k]) > 1e-4) moving = true;
      c[k] += (w[k] - c[k]) * ease;
    }
    if (
      calm.matches &&
      !moving &&
      !this.dirty &&
      this.w === Math.round(this.canvas.clientWidth * Math.min(devicePixelRatio || 1, 2) * this.scale)
    )
      return;
    this.dirty = false;
    if (this.resize()) this.draw();
  }
  use({ p, at }, set) {
    const gl = this.gl;
    gl.useProgram(p);
    let unit = 0;
    for (const [k, v] of Object.entries(set)) {
      if (!at[k]) continue;
      if (v instanceof WebGLTexture) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v);
        gl.uniform1i(at[k], unit++);
      } else if (typeof v === 'number') gl.uniform1f(at[k], v);
      else if (v.length === 16) gl.uniformMatrix4fv(at[k], false, v);
      else gl[`uniform${v.length}fv`](at[k], v);
    }
  }
  draw() {
    const gl = this.gl,
      { eye, vp, at, right } = this.camera(),
      n = Math.hypot(0.62, 0.95, 0.6),
      uSun = [-0.62 / n, 0.95 / n, 0.6 / n],
      look = [at[0], 0, at[2] - 6],
      uLight = mul(
        ortho(36, 1, 150),
        lookAt(
          look.map((v, i) => v + uSun[i] * 70),
          look,
        ),
      ),
      all = {
        uTime: this.time,
        uDay: this.day,
        uEye: eye,
        uSun,
        uLight,
        uHover: this.hover,
        uOnly: this.only,
        uShadow: this.shadow,
      };
    const boxes = (prog, more) => {
      this.use(prog, { ...all, uVP: vp, uMirror: 0, ...more });
      gl.bindVertexArray(this.vaoBox);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, this.count);
    };
    const quad = (prog, set) => {
      this.use(prog, { ...all, ...set });
      gl.bindVertexArray(this.vaoQuad);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    const into = (fbo, w, hh) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, hh);
    };
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    into(this.fboShadow, 2048, 2048);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    boxes(this.pDepth, { uVP: uLight, uHover: -1 });

    const sky = { uInv: invert(vp) };
    into(this.mirror.fbo, this.mirror.w, this.mirror.h);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    const flip = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    quad(this.pSky, { uInv: mul(flip, sky.uInv), uEye: [eye[0], -eye[1], eye[2]] });
    gl.cullFace(gl.FRONT);
    boxes(this.pBox, { uMirror: 1 });
    gl.cullFace(gl.BACK);
    this.lights(vp, 1, this.mirror.h);

    into(this.ms, this.w, this.h);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    quad(this.pSky, sky);
    boxes(this.pBox);
    gl.disable(gl.CULL_FACE);
    quad(this.pGround, {
      uVP: vp,
      uReflect: this.mirror.tex,
      uRes: [this.w, this.h],
      uCell: CELL,
      uQuay: CELL[1] * 0.72,
    });
    this.lights(vp, 0, this.h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (const f of this.beams)
      if (this.time > this.born.get(f.num) + 0.6)
        quad(this.pBeam, {
          uVP: vp,
          uAt: [f.x, f.y, f.z],
          uRight: right,
          uTall: 26 * clamp((this.time - this.born.get(f.num) - 0.6) / 1.2, 0, 1),
        });
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.main.fbo);
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    let from = this.main;
    this.blur.forEach((b, i) => {
      into(b.fbo, b.w, b.h);
      quad(this.pDown, { uTex: from.tex, uPx: [1.5 / from.w, 1.5 / from.h], uFirst: Number(!i) });
      from = b;
    });
    into(null, this.w, this.h);
    const [uB0, uB1, uB2, uB3] = this.blur.map((b) => b.tex);
    quad(this.pFinal, { uTex: this.main.tex, uB0, uB1, uB2, uB3 });
    this.place(vp);
  }
  // Cars, one light each. They only run at night.
  lights(vp, uMirror, hh) {
    if (this.day > 0.98) return;
    const gl = this.gl,
      out = [],
      deep = (Math.min(this.weeks, 14) + 5) * CELL[1];
    for (const c of this.cars) {
      const go = (((c.at + this.time * c.speed * 0.022) % 1) + 1) % 1,
        side = c.speed > 0 ? 0.2 : -0.2;
      const x = c.across ? (go - 0.5) * 100 : (c.lane - 6) * CELL[0] + CELL[0] / 2 + side,
        z = c.across ? -(c.lane - 0.5) * CELL[1] + side : 2 - go * deep;
      for (let i = 0; i < 4; i++) {
        const back = i * 0.16 * Math.sign(c.speed);
        out.push(c.across ? x - back : x, 0.13, c.across ? z : z + back, c.speed > 0 ? 0 : 1);
      }
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    this.use(this.pCar, { uVP: vp, uMirror, uDay: this.day, uScale: hh * 0.52 });
    gl.bindVertexArray(this.vaoCar);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.carBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.POINTS, 0, out.length / 4);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  // Words that belong to a place in the city follow it as the city turns.
  place(vp) {
    const W = this.canvas.clientWidth,
      H = this.canvas.clientHeight,
      put = (el, p, seen, room = 0) => {
        const [x, y, w] = project(vp, p),
          on = seen && w > 0 && ((x + 1) / 2) * W < W - room && x > -1.02 && Math.abs(y) < 1.05;
        el.style.opacity = on ? '' : '0';
        if (on)
          el.style.transform = `translate(${(((x + 1) / 2) * W).toFixed(1)}px,${(((1 - y) / 2) * H).toFixed(1)}px)`;
      };
    const side = this.cam.yaw < 0 ? 1 : -1;
    for (const { w, el } of this.rows) {
      const away = Math.abs(w - this.cam.back);
      put(el, [side * CELL[0] * 4.15, 0.1, -w * CELL[1] + 1.2], w >= this.cam.back - 0.6 && away < 5.5, 108);
    }
    // A tag that would cover another one stands higher. From right to left, so that no line crosses a tag.
    const taken = [];
    const spots = this.tags.map(({ f, el }) => {
      const at = [f.x, f.y + f.tall / 2, f.z],
        [x, y] = project(vp, at);
      return { f, el, at, y, px: (x * W) / 2 };
    });
    for (const { f, el, at, y, px } of spots.sort((a, b) => b.px - a.px)) {
      let top = (-y * H) / 2 - 30;
      for (const t of [...taken].sort((a, b) => b.top - a.top))
        if (Math.abs(t.px - px) < 150 && Math.abs(t.top - top) < 54) top = t.top - 56;
      taken.push({ px, top });
      el.style.setProperty('--lift', `${Math.round((-y * H) / 2 - top)}px`);
      put(el, at, this.time > this.born.get(f.num) + 0.8);
    }
  }
}

// Shown before the first application: what a month of applying looks like.
function invented(today) {
  const out = [];
  for (let back = 34; back >= 0; back--) {
    const d = day(today);
    d.setDate(d.getDate() - back);
    const weekend = d.getDay() % 6 === 0,
      n = Math.round(rand(back, 7) * (weekend ? 3 : 10)) + (weekend ? 0 : 2);
    for (let i = 0; i < n; i++) {
      const r = rand(back, i + 20);
      out.push({
        num: 1e5 + out.length,
        date: d.toLocaleDateString('en-CA'),
        stage: r < 0.07 ? 'moving' : r < 0.25 ? 'rejected' : 'submitted',
      });
    }
  }
  return out;
}

let one, failed;
// The same city is kept between pages, so it does not start over. Null when this browser cannot draw it.
export function city(example = false) {
  if (failed) return null;
  try {
    one ??= new City();
    one.update(example ? invented(app.S.today) : app.S.applications, app.S.today, example);
    setTimeout(() => one.wake());
    return one;
  } catch (e) {
    failed = true;
    console.warn('The 3D city is off:', e.message);
    return null;
  }
}
export const cityLabel = () =>
  `City of ${pl(app.S.applications.length, 'application')}, one tower for each day`;
