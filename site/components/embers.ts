/** Draws every complaint as a light that flares when it is filed and then stays lit. */
const VERT = `attribute vec3 p;uniform vec4 fit;uniform vec2 box;uniform float now,size;varying float heat;
void main(){float age=now-p.z;vec2 px=vec2(fit.z+p.x*fit.x,fit.w+p.y*fit.y);
heat=age<0.?0.:exp(-age/1100.);gl_Position=age<0.?vec4(2.,2.,0.,1.):vec4(px.x/box.x*2.-1.,1.-px.y/box.y*2.,0.,1.);
gl_PointSize=size*(1.+heat*3.2);}`;
const FRAG = `precision mediump float;varying float heat;void main(){float d=length(gl_PointCoord-.5)*2.;
float a=pow(max(0.,1.-d),1.8)*(.42+heat*.58);gl_FragColor=vec4(mix(vec3(.93,.36,.12),vec3(1.,.86,.66),heat),a);}`;
// Float32 cannot hold a longitude to 100 m after scaling, so positions are stored from a point inside the city.
const LON = -74, LAT = 40.7;

export function embers(canvas: HTMLCanvasElement, points: number[][]) {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return null;
  const prog = gl.createProgram()!;
  for (const [kind, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(kind)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points.flatMap(([t, lon, lat]) => [lon - LON, lat - LAT, t])), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
  const u = (n: string) => gl.getUniformLocation(prog, n), [uFit, uBox, uNow, uSize] = [u("fit"), u("box"), u("now"), u("size")];
  return (f: { sx: number; sy: number; ox: number; oy: number }, w: number, h: number, d: number, now: number) => {
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(uFit, f.sx, f.sy, f.ox + LON * f.sx, f.oy + LAT * f.sy); gl.uniform2f(uBox, w, h);
    gl.uniform1f(uNow, now); gl.uniform1f(uSize, Math.max(5, Math.min(w, h) / 95) * d);
    gl.drawArrays(gl.POINTS, 0, points.length);
  };
}
