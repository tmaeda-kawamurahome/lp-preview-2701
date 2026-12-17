/* GRAND OPEN の立体オブジェの質感描画（WebGL）
   塗装した鉄板のオブジェとして、空・雪面・木立の映り込み、角の丸み、塗装のむら、霜、積もった雪を計算して描く。
   森の canvas とは別の画面外 canvas に描き、forest.js がそれを奥行きの順番どおりに重ねる。
   WebGL が使えない環境では build() が false を返し、forest.js 側の簡易描画に切り替わる。 */
(function () {
  'use strict';

  var glc = document.createElement('canvas'), gl = null, prog = null, loc = {}, buf = null, texN = null, texS = null, PH = null, texP = {}, R = null, dead = false;
  var STRIDE = 9;   // x, y, 奥行き(0-1), 法線x, 法線y, 種類, u, v, 手前へのずらし

  var VS = [
    'attribute vec2 aP; attribute float aZ; attribute vec2 aN; attribute float aK; attribute vec3 aA;',
    'uniform vec4 uCam; uniform vec4 uPrj; uniform vec4 uTex; uniform float uCap;',
    'varying vec3 vP; varying vec3 vN; varying vec4 vQ; varying vec3 vUV;',
    'void main() {',
    '  float k = uCam.w;',
    '  float X = aP.x * k, Y = -aP.y * k, zr = aZ * uCam.z + aA.z * k, dz = uCam.y + zr;',
    '  vP = vec3(X - uCam.x, Y, -dz);',
    '  float face = (aK > 0.5 && aK < 1.5) ? 1.0 : 0.0;',
    '  vN = vec3(aN.x, -aN.y, face);',
    '  vec2 q;',
    '  if (aK < 0.5 || aK > 3.5) q = vec2(aA.x / uCap + 7.3, zr / (uCap * k) + 3.1);',
    '  else if (aK < 1.5) q = aP / uCap;',
    '  else q = vec2(aA.x / uCap + 1.7, zr / (uCap * k) + aA.y * 0.15);',
    '  vQ = vec4(q, aK, (aK < 0.5 || aK > 3.5) ? aZ : aA.y);',
    '  vUV = vec3(aP * uTex.zw + uTex.xy, aA.y);',
    '  float n = 0.04, f = 40.0;',
    '  gl_Position = vec4((X - uCam.x) * uPrj.x, Y * uPrj.y + uPrj.z * dz, (dz * (f + n) - 2.0 * f * n) / (f - n), dz);',
    '}'
  ].join('\n');

  var FS = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'uniform sampler2D uN; uniform sampler2D uS;',
    'uniform vec4 uMat;   // 文字の高さ, 地面の高さ, 奥行き/文字の高さ, -',
    'uniform vec4 uSdf;   // 1.5px(横), 1.5px(縦), 細かい距離の幅, 広い距離の幅',
    'varying vec3 vP; varying vec3 vN; varying vec4 vQ; varying vec3 vUV;',
    'uniform sampler2D uF; uniform sampler2D uO; uniform sampler2D uW; uniform sampler2D uD;   // 写真：正面, 「O」のアップ, 側面, 塗膜の細部',
    'uniform vec4 uPho;   // 写真を使うか, 「O」のアップの濃さ, 細部の濃さ, -',
    'uniform vec4 uBox;   // 「O」のアップを貼る範囲',
    'const vec3 LS = vec3(0.477, 0.4007, -0.7823);   // 雲の向こうの太陽（オブジェの右奥・上）',
    '',
    '// まわりの景色：曇り空・雪面・地平線の木立。r が大きいほどぼけて映る',
    'vec3 env(vec3 d, float r) {',
    '  float w = 0.03 + r * 0.45, e = d.y;',
    '  vec3 sky = mix(vec3(0.80, 0.85, 0.92), vec3(0.52, 0.62, 0.79), smoothstep(0.0, 0.8, e));',
    '  vec3 gnd = mix(vec3(0.55, 0.62, 0.74), vec3(0.90, 0.93, 0.97), smoothstep(-1.0, -0.15, e));',
    '  vec3 c = mix(gnd, sky, smoothstep(-w, w, e));',
    '  float az = atan(d.x, -d.z) * 0.15915;',
    '  float th = 0.09 + 0.17 * texture2D(uN, vec2(az * 2.0, 0.21)).r + 0.06 * texture2D(uN, vec2(az * 9.0, 0.63)).g;',
    '  float band = (1.0 - smoothstep(th - w, th + w, e)) * smoothstep(-w, w * 0.6, e);',
    '  c = mix(c, vec3(0.19, 0.26, 0.29), band * (0.85 - r * 0.4));',
    '  float s = max(dot(d, LS), 0.0);',
    '  c += vec3(1.0, 0.95, 0.86) * (pow(s, 5.0) * 0.25 + pow(s, mix(220.0, 12.0, r)) * (1.0 - r) * 0.9);',
    '  return c;',
    '}',
    '// 面が受ける光：上からは曇り空、下からは雪の照り返し、右奥からうっすら日が差す',
    'vec3 irr(vec3 n) {',
    '  vec3 e = mix(vec3(0.50, 0.57, 0.70), vec3(1.0, 1.02, 1.06), n.y * 0.5 + 0.5);',
    '  float s = max(dot(n, LS) * 0.5 + 0.5, 0.0);',
    '  return e + vec3(1.0, 0.93, 0.80) * 0.42 * s * s;',
    '}',
    'void main() {',
    '  float kind = vQ.z;',
    '  vec3 V = normalize(-vP), N = normalize(vN);',
    '  vec2 q = vQ.xy;',
    '  float hgt = (vP.y - uMat.y) / uMat.x;            // 地面からの高さ（文字の高さ=1）',
    '  vec4 n1 = texture2D(uN, q * 0.9), n2 = texture2D(uN, q * 3.7 + 0.37), n3 = texture2D(uN, q * 15.0 + 0.11);',
    '  vec3 col;',
    '  if (uPho.x > 0.5 && (kind < 1.5 || kind > 3.5)) {',
    '    // 実写の表面を貼る。光は写真にすでに入っているので、動きに合わせた映り込みだけを足す',
    '    vec3 c;',
    '    if (kind > 0.5 && kind < 1.5) {',
    '      c = texture2D(uF, vUV.xy, -0.6).rgb;',
    '      vec2 uo = (vUV.xy - uBox.xy) / (uBox.zw - uBox.xy);',
    '      float ino = step(0.0, uo.x) * step(uo.x, 1.0) * step(0.0, uo.y) * step(uo.y, 1.0);',
    '      vec4 co = texture2D(uO, clamp(uo, 0.0, 1.0), -0.5);',
    '      float wo = co.a * ino * uPho.y;',
    '      c = mix(c, co.rgb, wo);',
    '      c += (texture2D(uD, q / vec2(0.19, 0.44)).r - 0.5) * 0.5 * uPho.z * (1.0 - wo);',
    '      N = normalize(N + vec3(n1.g - 0.5, n1.b - 0.5, 0.0) * 0.09 + vec3(n3.r - 0.5, n3.g - 0.5, 0.0) * 0.03);',
    '      c += (env(reflect(-V, N), 0.12) - vec3(0.70, 0.76, 0.85)) * 0.055;',
    '    } else {',
    '      float hole = step(3.5, kind), t = clamp(vQ.w, 0.0, 1.0);',
    '      c = texture2D(uW, vec2(vUV.z, hole * 0.5 + 0.5 * clamp(t, 0.04, 0.96)), -0.7).rgb;',
    '      if (hole < 0.5) c *= pow(irr(N) / vec3(0.90, 0.95, 1.02), vec3(0.85)) * vec3(0.84, 0.97, 0.87);',
    '      c *= mix(1.0, 0.80, t * t) * (1.0 + (n3.b - 0.5) * 0.08 + (n2.g - 0.5) * 0.08);',
    '      c = mix(c, vec3(0.16, 0.36, 0.23), (1.0 - smoothstep(0.0, 0.018 / max(uMat.z, 0.05), t)) * 0.55);   // 正面の塗装が回りこむ角',
    '    }',
    '    c = mix(c, vec3(dot(c, vec3(0.30, 0.59, 0.11))), 0.16) * mix(0.80, 1.0, smoothstep(0.0, 0.16, hgt));   // 曇り空の光になじませ、根もとは暗く',
    '    c = mix(c, vec3(0.83, 0.88, 0.94), uPho.w);   // 離れているあいだの空気のかすみ',
    '    float foot = 1.0 - smoothstep(0.0, 0.10, hgt);',
    '    c = mix(c, vec3(0.88, 0.91, 0.95), smoothstep(0.55, 1.05, foot * 0.95 + (n2.g - 0.5) * 0.9) * 0.75);   // 足もとに吹きつけた雪',
    '    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);',
    '    return;',
    '  }',
    '  if (kind > 1.5 && kind < 3.5) {',
    '    // 積もった雪',
    '    float v = vQ.w;',
    '    if (kind < 2.5) N = normalize(vec3(0.0, mix(-0.6, 1.0, smoothstep(0.0, 0.8, v)), mix(1.0, 0.25, v)));',
    '    N = normalize(N + vec3(n3.r - 0.5, n3.g - 0.5, 0.0) * 0.30 + vec3(n2.r - 0.5, n2.b - 0.5, 0.0) * 0.35);',
    '    col = vec3(0.90, 0.925, 0.96) * irr(N);',
    '    float tw = texture2D(uN, q * 61.0 + V.xy * 2.5).a;',
    '    col += vec3(1.0) * smoothstep(0.80, 0.9, tw) * 0.35;',
    '  } else {',
    '    // 塗装した鉄板',
    '    float t = vQ.w, sd, bev, under = 0.0;',
    '    if (kind > 0.5 && kind < 1.5) {',
    '      sd = (texture2D(uS, vUV.xy).g - 0.5) * uSdf.w;            // 縁からの距離（文字の高さ=1）',
    '      vec2 g = vec2(texture2D(uS, vUV.xy + vec2(uSdf.x, 0.0)).r - texture2D(uS, vUV.xy - vec2(uSdf.x, 0.0)).r,',
    '                    texture2D(uS, vUV.xy + vec2(0.0, uSdf.y)).r - texture2D(uS, vUV.xy - vec2(0.0, uSdf.y)).r);',
    '      float gn = length(g); if (gn > 0.0001) g /= gn;',
    '      float sf = (texture2D(uS, vUV.xy).r - 0.5) * uSdf.z;',
    '      bev = 1.0 - smoothstep(0.0, 0.026, sf);                // 角の丸み',
    '      N = normalize(vec3(-g.x * bev * 1.3, g.y * bev * 1.3, 1.0));',
    '      float gy = texture2D(uS, vUV.xy + vec2(0.0, uSdf.y * 3.0)).g - texture2D(uS, vUV.xy - vec2(0.0, uSdf.y * 3.0)).g;',
    '      float gx = texture2D(uS, vUV.xy + vec2(uSdf.x * 3.0, 0.0)).g - texture2D(uS, vUV.xy - vec2(uSdf.x * 3.0, 0.0)).g;',
    '      under = max(gy, 0.0) / max(length(vec2(gx, gy)), 0.0001) * (1.0 - smoothstep(0.0, 0.10, sd));   // 上の縁にのった雪が落とす影',
    '    } else {',
    '      sd = t * uMat.z;',
    '      bev = 1.0 - smoothstep(0.0, 0.026, sd);',
    '      N = normalize(N + vec3(0.0, 0.0, 1.0) * bev * 1.3);',
    '    }',
    '    vec4 n4 = texture2D(uN, q * 47.0 + 0.53);',
    '    N = normalize(N + vec3(n3.r - 0.5, n3.g - 0.5, 0.0) * 0.022 + vec3(n1.g - 0.5, n1.b - 0.5, 0.0) * 0.05 + vec3(n4.r - 0.5, n4.b - 0.5, 0.0) * 0.012);   // 塗膜のゆず肌と鉄板のうねり',
    '    float edge = 1.0 - smoothstep(0.0, 0.09, sd);',
    '    float low = 1.0 - smoothstep(0.0, 0.14, hgt);',
    '    float fr = smoothstep(0.66, 1.0, low * 0.9 + edge * 0.16 + max(N.y, 0.0) * 0.4 + (n1.r * 0.5 + n2.g * 0.5 - 0.5) * 0.6);   // 霜：足もとと上向きの角にだけ、うっすら',
    '    fr = clamp(fr * (0.7 + n3.b * 0.6), 0.0, 1.0);',
    '    vec2 qr = vec2(q.x * 0.8 - q.y * 0.6, q.x * 0.6 + q.y * 0.8);',
    '    float dn = texture2D(uN, q * 5.3 + 0.71).a * 0.55 + texture2D(uN, qr * 8.9 + 0.13).a * 0.45;                              // 向きを変えた2枚を重ねて、くり返しを見えなくする',
    '    float dust = smoothstep(0.70, 0.78, dn) * (0.10 + 0.9 * low);                                                             // 吹きつけた雪の粒（ほぼ足もとだけ）',
    '    float cov = max(fr, dust);',
    '    vec3 alb = vec3(0.020, 0.33, 0.068) * (0.90 + 0.2 * n1.b) * (0.95 + 0.1 * n4.g);',
    '    float streak = texture2D(uN, vec2(q.x * 2.3 + qr.y * 0.4, q.y * 0.13)).b;                                                 // 雨だれの跡',
    '    alb *= 1.0 - 0.09 * smoothstep(0.5, 0.85, streak) * (kind > 0.5 ? 1.0 : 0.4);',
    '    alb = mix(alb, vec3(0.74, 0.80, 0.88), cov * 0.88);',
    '    float rough = mix(0.10, 0.9, cov);',
    '    float ao = mix(mix(0.7, 1.0, cov * 0.8), 1.0, smoothstep(0.0, 0.22, hgt)) * (1.0 - 0.45 * under);',
    '    float occ = 1.0;',
    '    if (kind < 0.5) { occ = mix(1.0, 0.36, smoothstep(0.0, 1.0, t)); ao *= occ * (0.8 + 0.2 * smoothstep(0.0, 0.05, sd)); }',
    '    float nv = max(dot(N, V), 0.0);',
    '    float F = (0.085 + 0.915 * pow(1.0 - nv, 5.0)) * mix(1.0, 0.12, cov) * (kind < 0.5 ? 0.6 : 1.0);',
    '    col = alb * irr(N) * ao * (1.0 - F) + env(reflect(-V, N), rough) * F * occ * mix(ao, 1.0, 0.3);',
    '  }',
    '  col *= 1.06;',
    '  col = col / (1.0 + col * 0.08);',
    '  gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.4545)), 1.0);',
    '}'
  ].join('\n');

  function shader(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { if (window.console) console.warn('sculpture shader: ' + gl.getShaderInfoLog(s)); return null; }
    return s;
  }

  /* くり返せるなめらかなノイズ（むら・霜・雪の粒に使う） */
  function makeNoise() {
    var S = 256, d = new Uint8Array(S * S * 4), seed = 20270116;
    var rnd = function () { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (var c = 0; c < 4; c++) {
      var acc = new Float32Array(S * S), amp = 1, tot = 0;
      (c < 3 ? [8, 16, 32, 64] : [32, 64, 128]).forEach(function (n) {   // 4つ目は細かい粒だけ（雪の粒・きらめき用）
        var g = new Float32Array(n * n), i, cell = S / n;
        for (i = 0; i < n * n; i++) g[i] = rnd();
        for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
          var fx = x / cell, fy = y / cell, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
          tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
          var x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
          var a = g[y0 * n + x0], b = g[y0 * n + x1], cc = g[y1 * n + x0], dd = g[y1 * n + x1];
          acc[y * S + x] += amp * (a + (b - a) * tx + (cc - a) * ty + (a - b - cc + dd) * tx * ty);
        }
        tot += amp; amp *= c < 3 ? 0.55 : 0.8;
      });
      for (var j = 0; j < S * S; j++) d[j * 4 + c] = Math.max(0, Math.min(255, Math.round(((acc[j] / tot - 0.5) * 1.9 + 0.5) * 255)));
    }
    texN = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texN);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  function init() {
    if (gl) return true;
    if (dead) return false;
    try { gl = glc.getContext('webgl', { alpha: true, antialias: true, stencil: true, depth: true, premultipliedAlpha: true }); } catch (e) { gl = null; }
    if (!gl) { dead = true; return false; }
    var vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) { dead = true; gl = null; return false; }
    prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    ['aP', 'aZ', 'aN', 'aK', 'aA'].forEach(function (n, i) { gl.bindAttribLocation(prog, i, n); });
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { dead = true; gl = null; return false; }
    ['uCam', 'uPrj', 'uTex', 'uCap', 'uMat', 'uSdf', 'uN', 'uS', 'uF', 'uO', 'uW', 'uD', 'uPho', 'uBox'].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    makeNoise();
    buf = gl.createBuffer(); texS = gl.createTexture();
    glc.addEventListener('webglcontextlost', function (e) { e.preventDefault(); dead = true; });
    return true;
  }

  /* 文字の縁からの距離（角の丸みと霜のつき方に使う） */
  function chamfer(D, w, h) {
    var x, y, i, d, B = 1.4142, C = 2.2361;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x; d = D[i]; if (d === 0) continue;
      if (x > 0) d = Math.min(d, D[i - 1] + 1);
      if (y > 0) {
        d = Math.min(d, D[i - w] + 1);
        if (x > 0) d = Math.min(d, D[i - w - 1] + B); if (x < w - 1) d = Math.min(d, D[i - w + 1] + B);
        if (x > 1) d = Math.min(d, D[i - w - 2] + C); if (x < w - 2) d = Math.min(d, D[i - w + 2] + C);
      }
      if (y > 1) { if (x > 0) d = Math.min(d, D[i - 2 * w - 1] + C); if (x < w - 1) d = Math.min(d, D[i - 2 * w + 1] + C); }
      D[i] = d;
    }
    for (y = h - 1; y >= 0; y--) for (x = w - 1; x >= 0; x--) {
      i = y * w + x; d = D[i]; if (d === 0) continue;
      if (x < w - 1) d = Math.min(d, D[i + 1] + 1);
      if (y < h - 1) {
        d = Math.min(d, D[i + w] + 1);
        if (x < w - 1) d = Math.min(d, D[i + w + 1] + B); if (x > 0) d = Math.min(d, D[i + w - 1] + B);
        if (x < w - 2) d = Math.min(d, D[i + w + 2] + C); if (x > 1) d = Math.min(d, D[i + w - 2] + C);
      }
      if (y < h - 2) { if (x < w - 1) d = Math.min(d, D[i + 2 * w + 1] + C); if (x > 0) d = Math.min(d, D[i + 2 * w - 1] + C); }
      D[i] = d;
    }
  }
  function buildSdf(data, w, h) {
    var n = w * h, A = new Float32Array(n), B = new Float32Array(n), sd = new Float32Array(n), out = new Uint8Array(n * 4), i, x, y;
    for (i = 0; i < n; i++) {
      var a = data[i * 4 + 3] / 255;
      A[i] = a >= 0.5 ? 0 : (a > 0 ? 0.5 - a : 1e4);
      B[i] = a <= 0.5 ? 0 : (a < 1 ? a - 0.5 : 1e4);
    }
    chamfer(A, w, h); chamfer(B, w, h);
    for (i = 0; i < n; i++) sd[i] = B[i] - A[i];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {            // 少しならして、丸みの陰影をなめらかに
      var s = 0, c = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        var wt = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1); s += sd[yy * w + xx] * wt; c += wt;
      }
      var v = s / c; i = (y * w + x) * 4;
      out[i] = Math.max(0, Math.min(255, Math.round((0.5 + v / 12) * 255)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round((0.5 + v / 48) * 255)));
      out[i + 3] = 255;
    }
    return out;
  }

  /* 写真を2のべき乗の大きさにそろえて送る（縮小時のちらつきを防ぐため） */
  function photoTex(name, im, w, h, wrapS, wrapT) {
    var c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, 0, 0, w, h);
    if (!texP[name]) texP[name] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texP[name]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);   // ローカルファイルで開いたときなどは例外になる
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  }
  function loadPhoto(o) {
    PH = null;
    if (!o.photo) return;
    try {
      var C = gl.CLAMP_TO_EDGE, f = o.photo, wide = f.face.naturalWidth > f.face.naturalHeight * 2;
      gl.activeTexture(gl.TEXTURE0);
      photoTex('F', f.face, wide ? 2048 : 1024, wide ? 512 : 1024, C, C);
      photoTex('O', f.o, 1024, 1024, C, C);
      photoTex('W', f.wall, 1024, 128, gl.REPEAT, C);
      photoTex('D', f.detail, 256, 512, gl.MIRRORED_REPEAT, gl.MIRRORED_REPEAT);
      PH = { box: f.box };
    } catch (e) { PH = null; }
  }

  /* 輪郭（外向きの向きつきの辺の輪）から、側面・正面・雪の形をつくる
     o = { loops, capH, data, cw, ch, ox, oy } */
  function build(o) {
    if (!init()) return false;
    loadPhoto(o);
    var walls = [], tops = [], fan = [], lips = [];
    var push = function (arr, x, y, z, nx, ny, kind, u, v, zo) { arr.push(x, y, z, nx, ny, kind, u, v, zo); };
    var capH = o.capH, hmax = capH * (PH ? 0.05 : 0.036), step = capH * 0.03, rEnd = hmax * 1.5, zo = -hmax * 0.4, runNo = 0;
    var inked = function (x, y) { x = Math.round(x + o.ox); y = Math.round(y + o.oy); return x >= 0 && y >= 0 && x < o.cw && y < o.ch && o.data[(y * o.cw + x) * 4 + 3] > 127; };
    var sheltered = function (x, y) { for (var d = capH * 0.1; d < capH * 0.95; d += capH * 0.06) if (inked(x, y - d)) return true; return false; };
    var ss = function (a, b, v) { var t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

    o.loops.forEach(function (E, li) {
      var m = E.length, u = 0, i, l, hole = PH && o.hole && o.hole.i === li, kd = hole ? 4 : 0, per = capH * 2.4, a0 = 0, a1 = 0;
      if (m < 3) return;
      var ang = function (x, y) { return Math.atan2(y / o.hole.b, x / o.hole.a) / 6.28318531; };
      if (hole) a1 = ang(E[0].x0, E[0].y0);
      for (i = 0; i < m; i++) {
        var e = E[i], p = E[(i - 1 + m) % m], n = E[(i + 1) % m];
        var ax = e.nx, ay = e.ny, bx = e.nx, by = e.ny;
        if (p.nx * e.nx + p.ny * e.ny > 0.8) { ax += p.nx; ay += p.ny; l = Math.sqrt(ax * ax + ay * ay); ax /= l; ay /= l; }   // なめらかな曲面は向きをつなぐ
        if (n.nx * e.nx + n.ny * e.ny > 0.8) { bx += n.nx; by += n.ny; l = Math.sqrt(bx * bx + by * by); bx /= l; by /= l; }
        var u1 = u + e.len;
        a0 = a1; if (hole) { a1 = ang(e.x1, e.y1); a1 += Math.round(a0 - a1); } else a1 = u1 / per;   // 側面の写真のどこを貼るか（「O」の穴は角度で、ほかは道のりで）
        push(walls, e.x0, e.y0, 0, ax, ay, kd, u, a0, 0); push(walls, e.x1, e.y1, 0, bx, by, kd, u1, a1, 0); push(walls, e.x1, e.y1, 1, bx, by, kd, u1, a1, 0);
        push(walls, e.x0, e.y0, 0, ax, ay, kd, u, a0, 0); push(walls, e.x1, e.y1, 1, bx, by, kd, u1, a1, 0); push(walls, e.x0, e.y0, 1, ax, ay, kd, u, a0, 0);
        push(fan, 0, 0, 0, 0, 0, 1, 0, 0, 0); push(fan, e.x0, e.y0, 0, 0, 0, 1, 0, 0, 0); push(fan, e.x1, e.y1, 0, 0, 0, 1, 0, 0, 0);
        u = u1;
      }
      // 雪：上を向いた辺の連なりごとに、両端を丸めたこんもりした帯をのせる
      var up = E.map(function (e) { return -e.ny; }), snowy = up.map(function (v) { return v > 0.6; });
      if (hole || snowy.every(Boolean)) return;            // 「O」の穴の底の雪は、写真に写っているものをそのまま使う
      for (i = 0; i < m; i++) {
        if (!snowy[i] || snowy[(i - 1 + m) % m]) continue;
        var pts = [], s = 0, j = i, last = i;
        while (snowy[j]) {
          var ed = E[j], ns = Math.max(1, Math.ceil(ed.len / step));
          for (var a = 0; a < ns; a++) { var f = a / ns; pts.push({ x: ed.x0 + (ed.x1 - ed.x0) * f, y: ed.y0 + (ed.y1 - ed.y0) * f, s: s + ed.len * f, up: up[j] }); }
          s += ed.len; last = j; j = (j + 1) % m;
        }
        pts.push({ x: E[last].x1, y: E[last].y1, s: s, up: up[last] });
        var pass, c;
        for (pass = 0; pass < 2; pass++) { var sm = pts.map(function (q, c) { var a0 = pts[Math.max(0, c - 1)].up, a1 = pts[Math.min(pts.length - 1, c + 1)].up; return (a0 + q.up * 2 + a1) / 4; }); pts.forEach(function (q, c) { q.up = sm[c]; }); }
        runNo++;
        pts.forEach(function (q) {
          var end = Math.min(q.s, s - q.s) / rEnd, round = end >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - end) * (1 - end)));
          var lump = 0.82 + 0.2 * Math.sin(q.s * 9.2 / capH + runNo * 1.7) + 0.13 * Math.sin(q.s * 23.0 / capH + runNo * 0.9);
          q.h = hmax * ss(0.6, 0.95, q.up) * round * lump * (sheltered(q.x, q.y) ? 0.3 : 1);   // 文字の内側の棚にはうっすらとだけ
          q.u = q.s + runNo * 97;
        });
        for (c = 0; c < pts.length - 1; c++) {
          var A = pts[c], B = pts[c + 1];
          if (A.h < capH * 0.004 && B.h < capH * 0.004) continue;
          var ab = A.y + A.h * 0.2, bb = B.y + B.h * 0.2, at = A.y - A.h, bt = B.y - B.h;
          push(lips, A.x, ab, 0, 0, 0, 2, A.u, 0, zo); push(lips, B.x, bb, 0, 0, 0, 2, B.u, 0, zo); push(lips, B.x, bt, 0, 0, 0, 2, B.u, 1, zo);
          push(lips, A.x, ab, 0, 0, 0, 2, A.u, 0, zo); push(lips, B.x, bt, 0, 0, 0, 2, B.u, 1, zo); push(lips, A.x, at, 0, 0, 0, 2, A.u, 1, zo);
          push(tops, A.x, at, 0, 0, -1, 3, A.u, 1, zo); push(tops, B.x, bt, 0, 0, -1, 3, B.u, 1, zo); push(tops, B.x, bt, 1, 0, -1, 3, B.u, 1, 0);
          push(tops, A.x, at, 0, 0, -1, 3, A.u, 1, zo); push(tops, B.x, bt, 1, 0, -1, 3, B.u, 1, 0); push(tops, A.x, at, 1, 0, -1, 3, A.u, 1, 0);
        }
      }
    });

    var x0 = -o.ox, y0 = -o.oy, x1 = o.cw - o.ox, y1 = o.ch - o.oy, cover = [];
    push(cover, x0, y0, 0, 0, 0, 1, 0, 0, 0); push(cover, x1, y0, 0, 0, 0, 1, 0, 0, 0); push(cover, x1, y1, 0, 0, 0, 1, 0, 0, 0);
    push(cover, x0, y0, 0, 0, 0, 1, 0, 0, 0); push(cover, x1, y1, 0, 0, 0, 1, 0, 0, 0); push(cover, x0, y1, 0, 0, 0, 1, 0, 0, 0);

    var all = walls.concat(tops, fan, cover, lips);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all), gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, texS);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, o.cw, o.ch, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildSdf(o.data, o.cw, o.ch));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    var nSolid = (walls.length + tops.length) / STRIDE, nFan = fan.length / STRIDE;
    R = { nSolid: nSolid, oFan: nSolid, nFan: nFan, oCover: nSolid + nFan, oLips: nSolid + nFan + 6, nLips: lips.length / STRIDE,
      capH: capH, cw: o.cw, ch: o.ch, ox: o.ox, oy: o.oy };
    return true;
  }

  /* p = { W, H, dpr, camX, dzF, D, k, unit, horizon, eye } → 描きあがった canvas（描けなければ null） */
  function render(p) {
    if (!gl || !R || dead) return null;
    var pw = Math.round(p.W * p.dpr), ph = Math.round(p.H * p.dpr);
    if (glc.width !== pw || glc.height !== ph) { glc.width = pw; glc.height = ph; }
    gl.viewport(0, 0, pw, ph);
    gl.colorMask(true, true, true, true); gl.depthMask(true); gl.stencilMask(0xff);
    gl.clearColor(0, 0, 0, 0); gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);

    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    var B = STRIDE * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, B, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, B, 8);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, B, 12);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, B, 20);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 3, gl.FLOAT, false, B, 24);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texN); gl.uniform1i(loc.uN, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texS); gl.uniform1i(loc.uS, 1);

    gl.uniform4f(loc.uPho, PH ? 1 : 0, p.oMix || 0, p.detail || 0, p.air || 0);
    ['F', 'O', 'W', 'D'].forEach(function (n, i) { gl.activeTexture(gl.TEXTURE2 + i); gl.bindTexture(gl.TEXTURE_2D, PH ? texP[n] : texN); gl.uniform1i(loc['u' + n], 2 + i); });
    if (PH) gl.uniform4f(loc.uBox, PH.box[0], PH.box[1], PH.box[2], PH.box[3]);

    var capW = R.capH * p.k;
    gl.uniform4f(loc.uCam, p.camX, p.dzF, p.D, p.k);
    gl.uniform4f(loc.uPrj, 2 * p.unit / p.W, 2 * p.unit / p.H, 1 - 2 * p.horizon / p.H, 0);
    gl.uniform4f(loc.uTex, R.ox / R.cw, R.oy / R.ch, 1 / R.cw, 1 / R.ch);
    gl.uniform1f(loc.uCap, R.capH);
    gl.uniform4f(loc.uMat, capW, -p.eye, p.D / capW, 0);
    gl.uniform4f(loc.uSdf, 1.5 / R.cw, 1.5 / R.ch, 12 / R.capH, 48 / R.capH);

    // 側面と、雪の上面（奥行きの前後を正しく）
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.STENCIL_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, R.nSolid);

    if (p.dzF > 0.05) {
      // 正面：輪郭を重ね塗りして「内側」だけに印をつけ、そこへ面を描く
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.STENCIL_TEST); gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      gl.drawArrays(gl.TRIANGLES, R.oFan, R.nFan);
      gl.colorMask(true, true, true, true);
      gl.stencilFunc(gl.NOTEQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.drawArrays(gl.TRIANGLES, R.oCover, 6);
      gl.disable(gl.STENCIL_TEST);
      // 正面の縁にのった雪
      gl.drawArrays(gl.TRIANGLES, R.oLips, R.nLips);
    }
    return glc;
  }

  window.Sculpture = { build: build, render: render };
})();
