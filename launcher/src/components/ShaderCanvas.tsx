import React, { useEffect, useRef } from 'react'
import type { HeroShaderMode } from '../types'

const VS = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`

const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2  u_res;
uniform float u_time;
uniform vec2  u_mouse;
uniform float u_mode;
uniform float u_energy;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.03;
    a *= 0.5;
  }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float aspect = u_res.x / max(1.0, u_res.y);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  float t = u_time * (0.10 + u_energy * 0.16);
  vec2 mShift = (u_mouse - 0.5) * 0.16;
  vec2 q = vec2(
    fbm(p * 1.40 + vec2(t * 0.65, -t * 0.35) + mShift),
    fbm(p * 1.40 + vec2(-t * 0.45, t * 0.55) + vec2(2.8, 1.4))
  );
  float f = fbm(p * 1.75 + 1.15 * q + vec2(t * 0.32, 0.0));
  vec3 colCanvas  = vec3(0.035, 0.043, 0.047);
  vec3 colMist    = vec3(0.075, 0.098, 0.108);
  vec3 colSlate   = vec3(0.118, 0.153, 0.168);
  vec3 colEmerald = vec3(0.063, 0.725, 0.506);
  float rightMask = smoothstep(0.06, 0.88, uv.x);
  vec3 col = mix(colCanvas, colMist, smoothstep(0.16, 0.78, f));
  col = mix(col, colSlate, smoothstep(0.46, 0.88, q.x) * rightMask * 0.85);
  if (u_mode < 0.5) {
    float ridge = pow(1.0 - abs(f * 2.0 - 1.0), 4.4);
    float halo  = exp(-length((uv - vec2(0.76 + mShift.x * 0.45, 0.52 - mShift.y * 0.35)) * vec2(1.45, 2.3)) * 2.2);
    col += colEmerald * ridge * rightMask * (0.21 + u_energy * 0.16);
    col += colEmerald * halo * (0.14 + u_energy * 0.12);
  } else if (u_mode < 1.5) {
    float elev = f * 9.5 + q.y * 2.0;
    float line = abs(fract(elev - 0.5) - 0.5) / 0.07;
    float contour = 1.0 - smoothstep(0.0, 1.0, line);
    vec2 gUv = fract(p * 14.0);
    float gLine = clamp(step(0.978, gUv.x) + step(0.978, gUv.y), 0.0, 1.0);
    col += colEmerald * contour * rightMask * (0.27 + u_energy * 0.15);
    col += vec3(0.16, 0.21, 0.24) * gLine * rightMask * 0.24;
  } else {
    vec2 cell = p * 22.0;
    vec2 cid  = floor(cell);
    vec2 cf   = fract(cell) - 0.5;
    float wave = sin(cid.x * 0.28 - t * 6.0) * cos(cid.y * 0.34 + t * 3.5);
    float field = smoothstep(-0.3, 0.9, wave * 0.65 + (f - 0.45));
    float sq = step(max(abs(cf.x), abs(cf.y)), 0.18 + field * 0.12);
    col += colEmerald * sq * field * rightMask * (0.34 + u_energy * 0.18);
    col += vec3(0.14, 0.18, 0.20) * sq * (1.0 - field) * rightMask * 0.35;
  }
  float grain = (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) * 0.020;
  col += grain;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

interface GlBundle {
  gl: WebGLRenderingContext
  prog: WebGLProgram
  buf: WebGLBuffer | null
  uRes: WebGLUniformLocation | null
  uTime: WebGLUniformLocation | null
  uMouse: WebGLUniformLocation | null
  uMode: WebGLUniformLocation | null
  uEnergy: WebGLUniformLocation | null
}

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)
  if (!s) return null
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s)
    return null
  }
  return s
}

function setup(canvas: HTMLCanvasElement): GlBundle | null {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    preserveDrawingBuffer: false,
  })
  if (!gl) return null
  const vs = compile(gl, gl.VERTEX_SHADER, VS)
  const fs = compile(gl, gl.FRAGMENT_SHADER, FS)
  if (!vs || !fs) return null
  const prog = gl.createProgram()
  if (!prog) return null
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
  gl.useProgram(prog)
  const loc = gl.getAttribLocation(prog, 'a_pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  return {
    gl,
    prog,
    buf,
    uRes: gl.getUniformLocation(prog, 'u_res'),
    uTime: gl.getUniformLocation(prog, 'u_time'),
    uMouse: gl.getUniformLocation(prog, 'u_mouse'),
    uMode: gl.getUniformLocation(prog, 'u_mode'),
    uEnergy: gl.getUniformLocation(prog, 'u_energy'),
  }
}

export const ShaderCanvas: React.FC<{ mode: HeroShaderMode; active?: boolean }> = ({ mode, active = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const propsRef = useRef({ mode, active })
  propsRef.current = { mode, active }

  useEffect(() => {
    if (mode === 'off') return
    const canvas = canvasRef.current
    if (!canvas) return
    const parent = canvas.parentElement
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const start = performance.now()
    const bundle = setup(canvas)
    if (!bundle) return
    let raf = 0
    let energy = 0
    let disposed = false
    const mouse = { x: 0.74, y: 0.44, tx: 0.74, ty: 0.44 }

    const resize = () => {
      const rect = (parent ?? canvas).getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      const w = Math.max(2, Math.floor(rect.width * dpr))
      const h = Math.max(2, Math.floor(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
    }

    const draw = (now: number) => {
      if (disposed || bundle.gl.isContextLost()) return
      resize()
      bundle.gl.viewport(0, 0, canvas.width, canvas.height)
      const cur = propsRef.current
      energy += ((cur.active ? 1 : 0) - energy) * 0.05
      mouse.x += (mouse.tx - mouse.x) * 0.07
      mouse.y += (mouse.ty - mouse.y) * 0.07
      const modeVal = cur.mode === 'topo' ? 1 : cur.mode === 'grid' ? 2 : 0
      bundle.gl.uniform2f(bundle.uRes, canvas.width, canvas.height)
      bundle.gl.uniform1f(bundle.uTime, (now - start) * 0.001)
      bundle.gl.uniform2f(bundle.uMouse, mouse.x, mouse.y)
      bundle.gl.uniform1f(bundle.uMode, modeVal)
      bundle.gl.uniform1f(bundle.uEnergy, energy)
      bundle.gl.drawArrays(bundle.gl.TRIANGLES, 0, 6)
      if (!reduced) raf = requestAnimationFrame(draw)
    }

    const onMove = (e: MouseEvent) => {
      if (!parent) return
      const r = parent.getBoundingClientRect()
      mouse.tx = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)))
      mouse.ty = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / Math.max(1, r.height)))
    }

    parent?.addEventListener('mousemove', onMove)
    if (reduced) draw(start + 1200)
    else raf = requestAnimationFrame(draw)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      parent?.removeEventListener('mousemove', onMove)
    }
  }, [mode])

  if (mode === 'off') return null
  return <canvas ref={canvasRef} id="heroShader" aria-hidden="true" />
}
