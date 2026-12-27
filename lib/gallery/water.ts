import { clamp, mix, surface, type Frame } from "./layout";
import type { Plate } from "./light";
// The wave travels through the whole field. Only the surrounding light refracts.
export function water(ctx: CanvasRenderingContext2D, { w, h, unit }: Frame) {
  const cell = Math.max(2.5, 3 * unit);
  const nx = Math.ceil(w / cell) + 4,
    ny = Math.ceil(h / cell) + 4;
  let pa = new Float32Array(nx * ny),
    pb = pa.slice(),
    pc = pa.slice(),
    life = 0;
  const frame = ctx.createImageData(w, h),
    output = new Uint32Array(frame.data.buffer);
  let release: () => void = () => {};
  function ripple(X: number, Y: number, strength = 0.86, sigma = 4.1) {
    const x = (X * unit) / cell + 1,
      y = (Y * unit) / cell + 1,
      span = Math.ceil(sigma * 3.5);
    for (let j = Math.max(1, (y | 0) - span); j < Math.min(ny - 1, y + span); j++)
      for (let i = Math.max(1, (x | 0) - span); i < Math.min(nx - 1, x + span); i++) {
        const r = ((j - y) ** 2 + (i - x) ** 2) / (sigma * sigma);
        pa[j * nx + i] += strength * (1 - 0.5 * r) * Math.exp(-0.5 * r);
      }
    life = 228;
  }
  // Check continuity on every event, but measure travel from the last deposit.
  const spacing = 6;
  type Sample = { x: number; y: number; time: number };
  let last: { event: Sample; anchor: Sample } | undefined;
  function trace(x: number, y: number, time: number) {
    const event = { x, y, time };
    if (!last || time - last.event.time > 100 || Math.hypot(x - last.event.x, y - last.event.y) > 260) {
      last = { event, anchor: event };
      return;
    }
    last.event = event;
    const from = last.anchor;
    const distance = Math.hypot(x - from.x, y - from.y);
    const speed = clamp(distance / Math.max(1, time - from.time) / 1.6);
    for (let d = spacing; d <= distance; d += spacing) {
      const t = d / distance;
      last.anchor = { x: mix(from.x, x, t), y: mix(from.y, y, t), time: mix(from.time, time, t) };
      ripple(last.anchor.x, last.anchor.y, 0.036 + speed * 0.048, 3.3 + speed * 0.8);
    }
  }
  function bend(x: number, y: number, vertical: boolean) {
    const u = x / cell + 1, v = y / cell + 1;
    const i = Math.floor(u), j = Math.floor(v), n = j * nx + i;
    const stride = vertical ? 1 : nx;
    const slope = (k: number) => pa[k + stride] - pa[k - stride] + pa[k] * 0.13;
    const delta = mix(mix(slope(n), slope(n + 1), u - i),
      mix(slope(n + nx), slope(n + nx + 1), u - i), v - j);
    return -unit * 3 * Math.tanh(delta * 2.1);
  }
  function reset() {
    last = undefined;
    life = 0;
    pa.fill(0);
    pb.fill(0);
    pc.fill(0);
  }
  function wave() {
    const dying = life < 52 ? 1 - 0.121 * ((52 - life) / 52) ** 2 : 1;
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1, n = j * nx + 1; i < nx - 1; i++, n++) {
        const f = pa[n],
          lap = pa[n - 1] + pa[n + 1] + pa[n + nx] + pa[n - nx] - 4 * f,
          t = Math.min(1, Math.min(i, nx - i, j, ny - j) / 14);
        pc[n] = (f + (f - pb[n]) * (0.855 + 0.132 * t) + 0.414 * lap) * (0.998 + 0.002 * t) * dying;
      }
    if (dying < 1) for (let k = 0; k < pa.length; k++) pa[k] *= dying;
    const tmp = pb;
    pb = pa;
    pa = pc;
    pc = tmp;
    life--;
    // Start the next ripple with zero displacement and zero velocity.
    if (life === 0) reset();
  }
  function gpuSetup() {
    try {
      const gl = surface(1, 1).getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        failIfMajorPerformanceCaveat: true,
      });
      if (!gl) return null;
      const program = gl.createProgram()!;
      const fs = `#version 300 es
precision highp float;
out vec4 color;
uniform sampler2D base,field;
uniform vec2 res;
uniform float unit,cell;
uniform vec2 printRow;
uniform vec4 printEdges;
float ht(ivec2 p){return texelFetch(field,p,0).r;}
vec3 normalAt(ivec2 p){
 float l=ht(p-ivec2(1,0)),r=ht(p+ivec2(1,0)),a=ht(p-ivec2(0,1)),b=ht(p+ivec2(0,1));
 return vec3(r-l,b-a,4.*ht(p)-l-r-a-b);
}
void main(){
 vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
 bool inRow=p.y>=printRow.x&&p.y<printRow.y;
 if(inRow&&(p.x<printEdges.x||(p.x>=printEdges.y&&p.x<printEdges.z)||p.x>=printEdges.w)){
  color=texelFetch(base,ivec2(p),0);
  return;
 }
 vec2 t=p/cell+1.,f=fract(t);ivec2 k=ivec2(t);
 vec3 N=mix(mix(normalAt(k),normalAt(k+ivec2(1,0)),f.x),mix(normalAt(k+ivec2(0,1)),normalAt(k+ivec2(1,1)),f.x),f.y);
 N.xy*=inversesqrt(1.+3.*dot(N.xy,N.xy));
 vec2 q=p+32.*unit*N.xy;
 // Refracted light can never borrow a texel from the photograph.
 if(p.x<printEdges.y)q.x=clamp(q.x,(inRow?printEdges.x:0.)+.5,printEdges.y-.5);
 if(p.x>=printEdges.z)q.x=clamp(q.x,printEdges.z+.5,(inRow?printEdges.w:res.x)-.5);
 if(p.y<printRow.x)q.y=min(q.y,printRow.x-.5);
 if(p.y>=printRow.y)q.y=max(q.y,printRow.y+.5);
 vec3 rgb=texture(base,q/res).rgb;
 float spec=clamp(dot(N.xy,vec2(1.04,1.7)),0.,1.);
 float light=30.*(N.x+N.y)+spec*spec*51.+124.*N.z;
 color=vec4(rgb+light/255.,1.);
}`;
      for (const [type, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es
 void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`,
        ],
        [gl.FRAGMENT_SHADER, fs],
      ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? "shader");
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? "link");
      gl.useProgram(program);
      const at = (name: string) => gl.getUniformLocation(program, name);
      let previous: Plate | undefined;
      ["base", "field"].forEach((n, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.uniform1i(at(n), i);
        for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
        for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, side, n === "field" ? gl.NEAREST : gl.LINEAR);
      });
      release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
      return (plate: Plate, leftEnd: number, rightStart: number) => {
        if (gl.isContextLost()) throw Error("context unavailable");
        if (gl.canvas.width !== w || gl.canvas.height !== h) {
          gl.canvas.width = w;
          gl.canvas.height = h;
          gl.viewport(0, 0, w, h);
        }
        const b = plate.b;
        gl.uniform2f(at("res"), w, h);
        gl.uniform1f(at("unit"), unit);
        gl.uniform1f(at("cell"), cell);
        gl.uniform2f(at("printRow"), b.y, b.y + b.H);
        gl.uniform4f(at("printEdges"), leftEnd, b.x, b.x + b.W, rightStart);
        if (previous !== plate) {
          gl.activeTexture(gl.TEXTURE0);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, plate.data.data);
          previous = plate;
        }
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, nx, ny, 0, gl.RED, gl.FLOAT, pa);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        ctx.drawImage(gl.canvas, 0, 0);
      };
    } catch {
      return null;
    }
  }
  function software(plate: Plate, leftEnd: number, rightStart: number) {
    const out = output,
      chan = frame.data,
      source = plate.buf;
    if (!life) {
      out.set(source);
      ctx.putImageData(frame, 0, 0);
      return;
    }
    const b = plate.b,
      centreEnd = b.x + b.W,
      rowEnd = b.y + b.H;
    for (let y = 0; y < h; y++) {
      const line = y * w,
        iy = (((y + 0.5) / cell) | 0) + 1,
        fy = (y + 0.5) / cell + 1 - iy,
        inRow = y >= b.y && y < rowEnd;
      for (let x = 0; x < w; x++) {
        const n = line + x;
        if (inRow && (x < leftEnd || (x >= b.x && x < centreEnd) || x >= rightStart)) {
          out[n] = source[n];
          continue;
        }
        const ix = (((x + 0.5) / cell) | 0) + 1,
          u = iy * nx + ix,
          fx = (x + 0.5) / cell + 1 - ix;
        const a = pa[u],
          r = pa[u + 1],
          d = pa[u + nx],
          e = pa[u + nx + 1],
          L = pa[u - 1],
          U = pa[u - nx],
          R = pa[u + 2],
          D = pa[u + nx * 2],
          l = pa[u + nx - 1],
          v = pa[u - nx + 1],
          rr = pa[u + nx + 2],
          dd = pa[u + nx * 2 + 1];
        let dx = mix(mix(r - L, R - a, fx), mix(e - l, rr - d, fx), fy);
        let dy = mix(mix(d - U, e - v, fx), mix(D - a, dd - r, fx), fy);
        const scale = 1 / Math.sqrt(1 + 3 * (dx * dx + dy * dy));
        dx *= scale;
        dy *= scale;
        const curve = mix(
          mix(4 * a - L - r - U - d, 4 * r - a - R - v - e, fx),
          mix(4 * d - l - e - a - D, 4 * e - d - rr - r - dd, fx),
          fy,
        );
        let X = x + dx * 32 * unit,
          Y = y + dy * 32 * unit;
        if (x < b.x) X = clamp(X, inRow ? leftEnd : 0, b.x - 1);
        else if (x >= centreEnd) X = clamp(X, centreEnd, (inRow ? rightStart : w) - 1);
        if (y < b.y) Y = Math.min(Y, b.y - 1);
        else if (y >= rowEnd) Y = Math.max(Y, rowEnd);
        if (Math.abs(dx) + Math.abs(dy) + Math.abs(curve) < 0.0025) {
          out[n] = source[n];
          continue;
        }
        const q = clamp(Math.round(X), 0, w - 1) + clamp(Math.round(Y), 0, h - 1) * w;
        out[n] = source[q];
        const z = n * 4;
        const sp = clamp(dx * 1.04 + dy * 1.7),
          light = 30 * (dx + dy) + sp * sp * 51 + curve * 124;
        if (Math.abs(light) > 0.5) {
          chan[z] += light;
          chan[z + 1] += light;
          chan[z + 2] += light;
        }
      }
    }
    ctx.putImageData(frame, 0, 0);
  }

  let draw = gpuSetup();
  return {
    ripple,
    trace,
    bend,
    reset,
    lift: () => { last = undefined; },
    dispose: () => release(),
    get active() {
      return life > 0;
    },
    paint(current: Plate, steps: number) {
      const { b, mono, leftPrint, rightPrint } = current;
      const leftEnd = leftPrint?.image ? (mono ? b.x : b.peek) : 0;
      const rightStart = w - (rightPrint?.image ? (mono ? b.x : b.east) : 0);
      while (life && steps-- > 0) wave();
      if (draw) {
        try {
          draw(current, leftEnd, rightStart);
          return;
        } catch {
          draw = null;
        }
      }
      software(current, leftEnd, rightStart);
    },
  };
}
