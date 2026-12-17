/* =========================================================
   足もとの雪面（WebGL）
   吹きだまりの起伏・風紋・踏みあとのくぼみ・雪の粒のきらめきを、
   光の向き（逆光）から計算して描く。
   使えない環境では false / null を返し、forest.js のグラデーションのままになる。
   ========================================================= */
(function () {
  'use strict';
  var glc = null, gl = null, prog = null, U = {}, state = 0;   // state: 0=未作成 1=使える -1=使えない
  var lastKey = '', idle = 0;
  var SC = 1.0;                                                // 描く解像度（雪はやわらかいので少し粗くてよい）

  /* くり返しても継ぎ目の出ない起伏のテクスチャ：R,G=傾き B=高さ A=こまかな粒 */
  function noiseTex() {
    var N = 512, h = new Float32Array(N * N), tot = 0, x, y, i;
    var seed = 20270116;
    var rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
    [4, 8, 16, 32, 64].forEach(function (P, oi) {
      var g = new Float32Array(P * P), a = Math.pow(0.34, oi), cell = N / P;
      for (i = 0; i < P * P; i++) g[i] = rnd();
      for (y = 0; y < N; y++) {
        var fy = y / cell, y0 = Math.floor(fy), ty = fy - y0; ty = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
        var ya = (y0 % P) * P, yb = ((y0 + 1) % P) * P;
        for (x = 0; x < N; x++) {
          var fx = x / cell, x0 = Math.floor(fx), tx = fx - x0; tx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
          var xa = x0 % P, xb = (x0 + 1) % P;
          h[y * N + x] += ((g[ya + xa] * (1 - tx) + g[ya + xb] * tx) * (1 - ty) + (g[yb + xa] * (1 - tx) + g[yb + xb] * tx) * ty) * a;
        }
      }
      tot += a;
    });
    var d = new Uint8Array(N * N * 4), c8 = function (v) { return v < 0 ? 0 : v > 255 ? 255 : v; };
    for (y = 0; y < N; y++) for (x = 0; x < N; x++) {
      i = y * N + x;
      var gx = (h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N]) / tot * N / 2;
      var gy = (h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x]) / tot * N / 2;
      d[i * 4] = c8(127.5 + gx * 14); d[i * 4 + 1] = c8(127.5 + gy * 14);
      d[i * 4 + 2] = c8(h[i] / tot * 255); d[i * 4 + 3] = rnd() * 255;
    }
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var an = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');   // 浅い角度で見ても横に流れてぼけないように
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  }

  var VS = 'attribute vec2 aP; void main(){ gl_Position = vec4(aP, 0.0, 1.0); }';
  var FS = [
    'precision highp float;',
    'uniform sampler2D uN;',
    'uniform vec4 uCam;',    // カメラのx, z, 目の高さ×1単位のpx, 1単位のpx
    'uniform vec4 uScr;',    // 画面中央のx(px), 地平線の高さ(下からpx), 地平線から下端までのpx, 時間
    'uniform vec3 uFar;', 'uniform vec3 uNear;',
    'const vec3 L = vec3(0.477, 0.4007, 0.7823);',                    // 光の来る向き（右奥の空。オブジェと同じ）
    'float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }',
    'float glint(vec2 P, float cell, float seed) {',                  // 雪の粒のきらめき：歩くとちらちら入れ替わる
    '  vec2 c = floor(P / cell), f = fract(P / cell) - 0.5;',
    '  float r = hash(c + seed);',
    '  if (r < 0.9) return 0.0;',
    '  vec2 o = vec2(hash(c + seed + 7.1), hash(c + seed + 3.7)) * 0.6 - 0.3;',
    '  float d = length(f - o);',
    '  float tw = sin(r * 911.0 + uCam.y * 5.0 + uCam.x * 9.0 + uScr.w * 0.6);',
    '  return smoothstep(0.24, 0.02, d) * pow(max(tw, 0.0), 6.0);',
    '}',
    'void main() {',
    '  float py = uScr.y - gl_FragCoord.y;',
    '  if (py < 0.0) discard;',
    '  float dz = uCam.z / max(py, 0.35);',
    '  vec2 P = vec2(uCam.x + (gl_FragCoord.x - uScr.x) * dz / uCam.w, uCam.y + dz);',
    '  float det = exp(-dz * 0.055) * smoothstep(0.0, 5.0, py);',     // 遠くほど起伏は霧にとける
    // 起伏を3つ重ねる
    '  vec4 t1 = texture2D(uN, P / 14.0);',                           // 吹きだまりの大きなうねり
    '  vec2 g = (t1.rg - 0.5) * 18.2 * (0.40 / 14.0);',
    // 低い目線では凹凸が横につぶれて流れて見えるので、奥行き方向に引きのばした座標で重ねる
    '  vec2 S = vec2(P.x, P.y * 0.66);',
    '  vec2 q2 = vec2(S.x * 0.94 + S.y * 0.34, S.y * 0.94 - S.x * 0.34) / 2.9;',
    '  vec4 t2 = texture2D(uN, q2);',                                 // なだらかな吹きだまり
    '  vec2 g2 = (t2.rg - 0.5) * 18.2 * (0.040 / 2.9);',
    '  vec2 gs = vec2(g2.x * 0.94 - g2.y * 0.34, g2.x * 0.34 + g2.y * 0.94);',
    // けもの道：まんなかが浅くくぼみ、踏まれて少し荒れている
    '  float px = P.x - 0.09 * sin(P.y * 0.31) - 0.04 * sin(P.y * 0.83 + 1.0);',
    '  float u = clamp((abs(px) - 0.2) / 0.42, 0.0, 1.0);',
    '  float tr = 1.0 - u * u * (3.0 - 2.0 * u);',                    // 1=道の中
    '  g.x += sign(px) * 6.0 * u * (1.0 - u) / 0.42 * 0.034;',
    '  vec2 g3 = (texture2D(uN, vec2(S.x * 0.8 - S.y * 0.6, S.x * 0.6 + S.y * 0.8) / 0.83).rg - 0.5) * 18.2 * (0.0066 / 0.83);',   // こまかな凹凸
    '  gs += vec2(g3.x * 0.8 + g3.y * 0.6, -g3.x * 0.6 + g3.y * 0.8) * (1.0 + 1.0 * tr);',
    '  vec2 g4 = (texture2D(uN, vec2(S.x * 0.6 + S.y * 0.8, -S.x * 0.8 + S.y * 0.6) / 0.21).rg - 0.5) * 18.2 * (0.0030 / 0.21);',   // 雪の肌
    '  gs += vec2(g4.x * 0.6 - g4.y * 0.8, g4.x * 0.8 + g4.y * 0.6) * (1.0 + 0.8 * tr);',
    '  vec2 g5 = (texture2D(uN, vec2(S.x * 0.28 - S.y * 0.96, S.x * 0.96 + S.y * 0.28) / 0.071).rg - 0.5) * 18.2 * (0.0021 / 0.071) * exp(-dz * 0.3);',   // ごく近くで見える雪の粒立ち
    '  gs += vec2(g5.x * 0.28 + g5.y * 0.96, -g5.x * 0.96 + g5.y * 0.28);',
    '  g += gs * vec2(1.0, 0.8);',
    '  g *= det;',
    '  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));',
    '  float ndl = max(dot(N, L), 0.0) / 0.4007;',
    // 光：日の当たる斜面はあたたかい白、かげは空の青
    '  vec3 lit = 0.68 * vec3(0.93, 0.98, 1.08) + 0.32 * vec3(1.149, 1.043, 0.83) * ndl;',
    '  float hol = mix(1.0, mix(0.945, 1.02, smoothstep(0.3, 0.7, t1.b)), det);',   // くぼ地は少し暗く
    '  float grain = mix(1.0, 0.955 + 0.09 * texture2D(uN, P * 1.7 + 0.37).a, det);',  // 雪の粒のざらつき
    '  float v = clamp(py / uScr.z, 0.0, 1.0);',
    '  float tb = v < 0.5 ? v * 1.4 : 0.7 + (v - 0.5) * 0.6;',
    '  vec3 base = mix(uFar, uNear, tb) * mix(1.0, 0.985, det);',
    '  vec3 col = base * mix(vec3(1.0), lit * hol * grain * (1.0 - 0.035 * tr), smoothstep(0.0, 3.0, py));',
    // きらめき：距離に合わせた大きさの粒を2段重ねる
    '  float lv = log2(max(dz, 0.25) * 2.2), l0 = floor(lv), fr = lv - l0;',
    '  float c0 = 0.0042 * exp2(l0);',
    '  float sp = glint(P, c0, 1.0) * (1.0 - fr) + glint(P, c0 * 2.0, 5.0) * fr;',
    '  sp *= exp(-dz * 0.16) * (0.55 + 0.9 * clamp(ndl - 0.6, 0.0, 1.0)) * smoothstep(0.0, 8.0, py);',
    '  col += vec3(1.0, 0.99, 0.96) * sp * 0.5;',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function init() {
    state = -1;
    try {
      glc = document.createElement('canvas');
      var opt = { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: true };
      gl = glc.getContext('webgl', opt) || glc.getContext('experimental-webgl', opt);
      if (!gl) return;
      var hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if (!hp || !hp.precision) return;                              // 精度の足りない端末では使わない
      var mk = function (type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      prog = gl.createProgram();
      gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
      gl.bindAttribLocation(prog, 0, 'aP');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      ['uN', 'uCam', 'uScr', 'uFar', 'uNear'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0); noiseTex(); gl.uniform1i(U.uN, 0);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      glc.addEventListener('webglcontextlost', function (e) { e.preventDefault(); state = -1; });
      state = 1;
    } catch (e) { state = -1; if (window.console) console.warn('ground: ' + e.message); }
  }

  /* o: { W, H, dpr, camX, camZ, eye, unit, horizon, far:[r,g,b], near:[r,g,b], t } → 描いたcanvas（使えなければ null） */
  function render(o) {
    if (state === 0) init();
    if (state !== 1) return null;
    var s = o.dpr * SC, cw = Math.max(2, Math.round(o.W * s)), ch = Math.max(2, Math.round(o.H * s));
    // 立ち止まっているあいだは雪面がほとんど変わらないので、前に描いたものを使いまわす（きらめきのために数コマに1回は描く）
    var key = [cw, ch, (o.camX * 2e3) | 0, (o.camZ * 2e3) | 0, (o.horizon * 8) | 0, (o.eye * 4e3) | 0, o.far[0] | 0, o.far[2] | 0, o.near[0] | 0].join();
    if (key === lastKey && ++idle < 5) return glc;
    lastKey = key; idle = 0;
    if (glc.width !== cw || glc.height !== ch) { glc.width = cw; glc.height = ch; }
    var hz = (o.H - o.horizon) * s;                                  // 地平線（下からのpx）
    gl.viewport(0, 0, cw, ch);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, cw, Math.min(ch, Math.ceil(hz)));
    gl.uniform4f(U.uCam, o.camX, o.camZ % 2048, o.eye * o.unit * s, o.unit * s);
    gl.uniform4f(U.uScr, cw / 2, hz, Math.max(1, hz), o.t % 1000);
    gl.uniform3f(U.uFar, o.far[0] / 255, o.far[1] / 255, o.far[2] / 255);
    gl.uniform3f(U.uNear, o.near[0] / 255, o.near[1] / 255, o.near[2] / 255);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return glc;
  }

  window.Ground = { render: render, get ok() { return state === 1; } };
})();
