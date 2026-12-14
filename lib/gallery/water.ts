import { clamp, mix, smooth, surface, type Frame } from "./layout";
import type { Plate } from "./light";
import type { Tone } from "./colour";
export type Blend = { x: number; y: number; D: number; flip: boolean; tone: Tone };
const printStrength = 0.022;
const feather = 0.105;
// One continuous field in CSS space, shared by refraction and the black dividers.
export function water(ctx: CanvasRenderingContext2D, { w, h, unit }: Frame) {
  const cell = Math.max(2.5, 3 * unit);
  const nx = Math.ceil(w / cell) + 4,
    ny = Math.ceil(h / cell) + 4;
  let pa = new Float32Array(nx * ny),
    pb = pa.slice(),
    pc = pa.slice(),
    life = 0;
  let plate: Plate,
    other: Plate,
    prior: Plate | undefined,
    move: Blend | undefined,
    rad = 0;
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
  // Deposit by distance, not event count: trackpads, pens and 60 Hz mice leave
  // the same continuous wake. Break the trail on re-entry and large jumps.
  let last: { x: number; y: number; time: number } | undefined;
  function trace(x: number, y: number, time: number) {
    const a = last;
    last = { x, y, time };
    const distance = a ? Math.hypot(x - a.x, y - a.y) : 0;
    if (!a || time - a.time > 100 || distance > 260) {
      ripple(x, y, 0.52);
      return;
    }
    const count = Math.ceil(distance / 7);
    const speed = clamp(distance / Math.max(1, time - a.time) / 1.6);
    for (let i = 1; i <= count; i++) {
      ripple(mix(a.x, x, i / count), mix(a.y, y, i / count),
        (distance / count) * (0.027 + speed * 0.015), 3.3 + speed * 1.2);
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
uniform sampler2D base,back,prior,field;
uniform vec2 res,source;
uniform float rad,progress,maxDist,change,unit,cell;
uniform vec3 leak;
uniform vec4 inner;
float ht(ivec2 p){return texelFetch(field,p,0).r;}
vec3 normalAt(ivec2 p){
 float l=ht(p-ivec2(1,0)),r=ht(p+ivec2(1,0)),a=ht(p-ivec2(0,1)),b=ht(p+ivec2(0,1));
 return vec3(r-l,b-a,4.*ht(p)-l-r-a-b);
}
void main(){
 vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
 vec2 t=p/cell+1.,f=fract(t);ivec2 k=ivec2(t);
 vec3 N=mix(mix(normalAt(k),normalAt(k+ivec2(1,0)),f.x),mix(normalAt(k+ivec2(0,1)),normalAt(k+ivec2(1,1)),f.x),f.y);
 vec2 inset=min(p-inner.xy,inner.zw-p);
 bool inside=min(inset.x,inset.y)>=0.;
 N.xy*=inversesqrt(1.+3.*dot(N.xy,N.xy));
 if(inside)N*=${printStrength};
 vec2 q=p+32.*unit*N.xy;
 if(inside)q=clamp(q,inner.xy+.5,inner.zw-.5);
 // Refracted light can never borrow a texel from the photograph.
 if(p.x<inner.x)q.x=min(q.x,inner.x-.5);
 if(p.x>=inner.z)q.x=max(q.x,inner.z+.5);
 if(p.y<inner.y)q.y=min(q.y,inner.y-.5);
 if(p.y>=inner.w)q.y=max(q.y,inner.w+.5);
 vec2 z=res-q;
 float edge=length(z)-rad+unit*(3.*sin(z.y/(unit*19.))+1.7*sin(z.x/(unit*9.)));
 float shine=inside||rad<=0.?0.:exp(-abs(edge)/(24.*unit));
 float cornerMix=inside||rad<=0.?0.:1.-smoothstep(-57.*unit,55.*unit,edge);
 vec2 uv=q/res;
 vec3 rgb=texture(base,uv).rgb;
 if(change>.5){
  float d=length(p-source)/max(1.,maxDist);
  if(change>1.5){
   float f=${feather},r=progress*(1.+3.*f)-2.*f;
   float a=1.-smoothstep(r-f,r+f,d);
   vec3 old=texture(prior,uv).rgb;
   if(change<2.5)old=mix(old,vec3(dot(old,vec3(.2126,.7152,.0722))),1.-smoothstep(r,r+2.*f,d));
   float cornerWeight=cornerMix*(1.-smoothstep(0.,.18,min(progress,1.-progress)));
   rgb=mix(old,rgb,mix(cornerWeight,1.-cornerWeight,a));
  }else{
   float v=progress*2.32-.66;
   float a=mix(1.-smoothstep(v-.66,v+.66,d),progress,.24);
   rgb=mix(texture(prior,uv).rgb,rgb,a);
   rgb+=(1.-rgb)*(.085*leak+vec3(.016,.012,.006))*4.*a*(1.-a);
   rgb=mix(rgb,texture(back,uv).rgb,cornerMix);
  }
 }else rgb=mix(rgb,texture(back,uv).rgb,cornerMix);
 float spec=clamp(dot(N.xy,vec2(1.04,1.7)),0.,1.);
 float light=30.*(N.x+N.y)+spec*spec*51.+124.*N.z+shine*7.;
 float corner=inside||rad<=0.?1.:1.-.66*(1.-smoothstep(0.,rad*.88,length(z)));
 color=vec4((rgb+light/255.)*corner,1.);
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
      const at = (name: string) => gl.getUniformLocation(program, name),
        old: Plate[] = [];
      ["base", "back", "prior", "field"].forEach((n, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.uniform1i(at(n), i);
        for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
        for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, side, i == 3 ? gl.NEAREST : gl.LINEAR);
      });
      release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
      return (progress: number) => {
        if (gl.isContextLost()) throw Error("context unavailable");
        if (gl.canvas.width !== w || gl.canvas.height !== h) {
          gl.canvas.width = w;
          gl.canvas.height = h;
          gl.viewport(0, 0, w, h);
        }
        const b = plate.b;
        gl.uniform2f(at("res"), w, h);
        gl.uniform1f(at("rad"), rad);
        gl.uniform1f(at("progress"), progress);
        gl.uniform1f(at("change"), !move ? 0 : !move.flip ? 1 : plate.mono ? 2 : 3);
        gl.uniform1f(at("unit"), unit);
        gl.uniform1f(at("cell"), cell);
        gl.uniform4f(at("inner"), b.x, b.y, b.x + b.W, b.y + b.H);
        gl.uniform2f(at("source"), move?.x || 0, move?.y || 0);
        gl.uniform1f(at("maxDist"), move?.D || 0);
        gl.uniform3fv(at("leak"), move?.tone.rgb.map((a) => a / 255) || [0, 0, 0]);
        [plate, other, prior || plate].forEach((q, j) => {
          if (old[j] !== q) {
            gl.activeTexture(gl.TEXTURE0 + j);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, q.data.data);
            old[j] = q;
          }
        });
        gl.activeTexture(gl.TEXTURE3);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, nx, ny, 0, gl.RED, gl.FLOAT, pa);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        ctx.drawImage(gl.canvas, 0, 0);
      };
    } catch {
      return null;
    }
  }
  function software(progress: number) {
    const out = output,
      chan = frame.data,
      F = plate.buf,
      B = other.buf,
      P = prior?.buf ?? F,
      flat = !life && !move;
    if (flat) out.set(F);
    const b = plate.b,
      corner = rad + 75 * unit,
      fade = move && !move.flip,
      rgb = move?.tone.rgb ?? [];
    const radius = progress * (1 + 3 * feather) - 2 * feather;
    const patch = 1 - smooth(Math.min(progress, 1 - progress) / 0.18);
    for (let y = flat ? Math.max(0, Math.floor(h - corner)) : 0; y < h; y++) {
      const line = y * w,
        iy = (((y + 0.5) / cell) | 0) + 1,
        fy = (y + 0.5) / cell + 1 - iy;
      for (let x = flat ? Math.max(0, Math.floor(w - corner)) : 0; x < w; x++) {
        let dx = 0,
          dy = 0,
          curve = 0;
        const n = line + x;
        const inside = x >= b.x && x < b.x + b.W && y >= b.y && y < b.y + b.H;
        if (life) {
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
          dx = mix(mix(r - L, R - a, fx), mix(e - l, rr - d, fx), fy);
          dy = mix(mix(d - U, e - v, fx), mix(D - a, dd - r, fx), fy);
          const scale = 1 / Math.sqrt(1 + 3 * (dx * dx + dy * dy));
          dx *= scale;
          dy *= scale;
          curve =
            mix(
              mix(4 * a - L - r - U - d, 4 * r - a - R - v - e, fx),
              mix(4 * d - l - e - a - D, 4 * e - d - rr - r - dd, fx),
              fy,
            );
        }
        if (inside && life && !move) {
          // Subpixel refraction: sample only the print, even at its edge.
          out[n] = F[n];
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(curve) < 0.001) continue;
          const X = clamp(x + dx * 32 * unit * printStrength, b.x, b.x + b.W - 1);
          const Y = clamp(y + dy * 32 * unit * printStrength, b.y, b.y + b.H - 1);
          const i = Math.floor(X), j = Math.floor(Y);
          const top = (j * w + i) * 4, bottom = Math.ceil(Y) * w * 4 + i * 4;
          const right = X === i ? 0 : 4;
          const light = printStrength * (30 * (dx + dy) + 124 * curve);
          for (let c = 0; c < 3; c++) {
            const bytes = plate.data.data;
            chan[n * 4 + c] = light + mix(
              mix(bytes[top + c], bytes[top + right + c], X - i),
              mix(bytes[bottom + c], bytes[bottom + right + c], X - i), Y - j);
          }
          continue;
        }
        let X = x + dx * 32 * unit,
          Y = y + dy * 32 * unit;
        if (x < b.x) X = Math.min(X, b.x - 1);
        else if (x >= b.x + b.W) X = Math.max(X, b.x + b.W);
        if (y < b.y) Y = Math.min(Y, b.y - 1);
        else if (y >= b.y + b.H) Y = Math.max(Y, b.y + b.H);
        const dist = !rad || inside || X < w - corner || Y < h - corner ? 10000 : Math.sqrt((X - w) ** 2 + (Y - h) ** 2);
        if (dist === 10000 && !move && Math.abs(dx) + Math.abs(dy) + Math.abs(curve) < 0.0025) {
          out[n] = F[n];
          continue;
        }
        const edge =
          dist === 10000
            ? 10000
            : dist - rad + unit * (3 * Math.sin((h - Y) / (unit * 19)) + 1.7 * Math.sin((w - X) / (unit * 9)));
        const sh = dist === 10000 ? 0 : Math.exp(-Math.abs(edge) / (24 * unit)),
          v = !rad ? 1 : 1 - 0.66 * (1 - smooth(dist / (rad * 0.88)));
        const q = clamp(Math.round(X), 0, w - 1) + clamp(Math.round(Y), 0, h - 1) * w;
        const val = F[q];
        let val2 = B[q],
          alpha = 0,
          fl = 0;
        const cornerMix = edge < 55 * unit ? 1 - smooth((edge + 57 * unit) / (112 * unit)) : 0;
        if (move) {
          const d = Math.sqrt((x - move.x) ** 2 + (y - move.y) ** 2) / move.D;
          val2 = P[q];
          if (move.flip) {
            const t = smooth(0.5 + (d - radius) / (2 * feather));
            alpha = mix(cornerMix * patch, 1 - cornerMix * patch, t);
            if (plate.mono && d < radius + 2 * feather) {
              const amount = 1 - smooth((d - radius) / (2 * feather));
              const r = val2 & 255, g = (val2 >> 8) & 255, blue = (val2 >> 16) & 255;
              const gray = 0.2126 * r + 0.7152 * g + 0.0722 * blue;
              val2 = 0xff000000 | Math.round(mix(r, gray, amount)) |
                (Math.round(mix(g, gray, amount)) << 8) | (Math.round(mix(blue, gray, amount)) << 16);
            }
          } else {
            alpha = mix(smooth((d + 1.32 - progress * 2.32) / 1.32), 1 - progress, 0.24);
            fl = 4 * alpha * (1 - alpha);
          }
        } else alpha = cornerMix;
        out[n] = alpha > 0.999 ? val2 : val;
        const z = n * 4;
        if (alpha > 0.001 && alpha <= 0.999) {
          chan[z] = mix(val & 255, val2 & 255, alpha);
          chan[z + 1] = mix((val >> 8) & 255, (val2 >> 8) & 255, alpha);
          chan[z + 2] = mix((val >> 16) & 255, (val2 >> 16) & 255, alpha);
        }
        if (fl > 0.001)
          for (let t = 0; t < 3; t++)
            chan[z + t] +=
              (255 - chan[z + t]) * ((0.085 * rgb[t]) / 255 + (t === 0 ? 0.016 : t === 1 ? 0.012 : 0.006)) * fl;
        if (fade && cornerMix > 0.001) {
          const back = B[q];
          chan[z] = mix(chan[z], back & 255, cornerMix);
          chan[z + 1] = mix(chan[z + 1], (back >> 8) & 255, cornerMix);
          chan[z + 2] = mix(chan[z + 2], (back >> 16) & 255, cornerMix);
        }
        const sp = clamp(dx * 1.04 + dy * 1.7),
          light = 30 * (dx + dy) + sp * sp * 51 + curve * 124 + sh * 7;
        if (Math.abs(light) > 0.5 || v < 1) {
          chan[z] = (chan[z] + light) * v;
          chan[z + 1] = (chan[z + 1] + light) * v;
          chan[z + 2] = (chan[z + 2] + light) * v;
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
    paint(current: Plate, opposite: Plate | undefined, steps: number, progress = 1, previous?: Plate, blend?: Blend) {
      plate = current;
      other = opposite ?? current;
      prior = previous;
      move = blend;
      rad = opposite ? (current.b.compact ? 96 : 144) * unit : 0;
      while (life && steps-- > 0) wave();
      if (draw) {
        try {
          draw(progress);
          return;
        } catch {
          draw = null;
        }
      }
      software(progress);
    },
  };
}
