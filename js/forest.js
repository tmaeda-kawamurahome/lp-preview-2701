/* 雪の森の描画エンジン
   画面奥行き(z)を持つ木・エゾシカ・GRAND OPENの立体オブジェ・モデルハウスを1枚のcanvasに遠い順で描き、
   その都度うすい霧を重ねて空気遠近を出す。ファーストビューではスクロール量がカメラの前進になる。 */
(function () {
  'use strict';

  var canvas = document.getElementById('forest');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var hero = document.getElementById('hero');
  var REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* スマホ・タブレット用の軽い描き方：
     ①森は動いたときだけ描き直し、降る雪は別の小さなcanvasに描く ②遠くの木の影と本数を減らす ③ヒーローのあとの森は動かさない */
  var LITE = window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches;
  var snowCv = null, sctx = null, groundCv = null;   // groundCv：雪面のcanvas。森のcanvasへ写さず、すぐ後ろの層としてそのまま見せる
  if (LITE) {
    snowCv = document.createElement('canvas'); snowCv.className = 'forest forest--snow'; snowCv.setAttribute('aria-hidden', 'true');
    canvas.parentNode.insertBefore(snowCv, canvas.nextSibling); sctx = snowCv.getContext('2d');
  }

  var W = 0, H = 0, DPR = 1, AX = 1;
  var R = 64;                 // 木の配置が一巡する奥行き
  var EYE = 0.36;             // 目の高さ（画面の高さ=1）
  var FOG = 0.045;            // 霧の濃さ
  var TEXT_Z = 6, HOUSE_Z = 40, HOUSE_X = 0.92, HOUSE_W = 3.764, SQ_Z = 0.62;
  // エゾシカ：森の奥へ進む途中で出会う2頭（run=近づいたときに歩き去る距離）と、あとの区間で木立に立つ2頭
  var DEER = [{ k: 'stag', z: 19.5, x: -0.66, h: 0.74, flip: false, run: 2.6 }, { k: 'doe', z: 23.2, x: 1.6, h: 0.5, flip: true, run: 2.0 }];
  var DEER_W = [{ k: 'stag', z: 12, x: -1.7, h: 0.66, flip: false }, { k: 'doe', z: 44, x: 1.9, h: 0.46, flip: true }];

  /* ---------- 画像 ---------- */
  var IMG = {};
  var SRC = { a: 'tree-a.webp', b: 'tree-b.webp', c: 'tree-c.webp', d: 'tree-d.webp', wall: 'tree-wall.webp', stag: 'deer-stag.webp', doe: 'deer-doe.webp', house: 'house-snow.webp', squirrel: 'squirrel-snow.webp' };
  var pending = Object.keys(SRC).length;
  var ready = false, built = false, readyCbs = [];
  // 歩き出してから引っかからないよう、読み込み画面の裏で道のりの要所を1コマずつ描き、GPUの準備を先に済ませる（数字はスクロールの進み）
  var warm = [0.05, 0.085, 0.105, 0.12, 0.14, 0.157, 0.18, 0.21, 0.252, 0.275, 0.3, 0.4, 0.5, 0.62, 0.76, 0.82, 0.95, 0];
  if (LITE) warm = [0.085, 0.12, 0.157, 0.21, 0.3, 0.62, 0.95, 0];
  Object.keys(SRC).forEach(function (k) {
    var im = new Image();
    im.onload = im.onerror = function () { if (--pending === 0) assetsLoaded(); };
    im.src = 'assets/' + SRC[k] + '?v=7';   // 画像を差し替えたら数字を上げる（古いキャッシュを使わせない）
    IMG[k] = im;
  });

  /* 影：スプライトの形を小さく写したシルエット（引きのばすので自然にぼける） */
  var SHADOW = {}, SMALL = {}, MID = {};   // SMALL・MID=遠くの木に使う小さい版（描画が軽く、ちらつきも減る）
  var SIL = {}, silCol = '';               // SIL=霧の色で塗った同じ形。木の上に重ねて、その木までの霧を表す
  function scaled(im, f) {
    var m = document.createElement('canvas'); m.width = Math.round(im.naturalWidth * f); m.height = Math.round(im.naturalHeight * f);
    var mg = m.getContext('2d'); mg.imageSmoothingQuality = 'high'; mg.drawImage(im, 0, 0, m.width, m.height);
    m.naturalWidth = m.width; m.naturalHeight = m.height; return m;
  }
  function tintSil(c) {
    var key = Math.round(c[0] / 2) + ',' + Math.round(c[1] / 2) + ',' + Math.round(c[2] / 2); if (key === silCol) return; silCol = key;
    Object.keys(SIL).forEach(function (k) { var g = SIL[k].getContext('2d'); g.globalCompositeOperation = 'source-in'; g.fillStyle = rgb(c); g.fillRect(0, 0, SIL[k].width, SIL[k].height); });
  }
  function buildShadows() {
    ['a', 'b', 'c', 'd', 'wall', 'stag', 'doe'].forEach(function (k) {
      var im = IMG[k]; if (!im || !im.naturalWidth) return;
      var c = document.createElement('canvas'); c.height = 72; c.width = Math.max(8, Math.round(72 * im.naturalWidth / im.naturalHeight));
      var g = c.getContext('2d');
      g.drawImage(im, 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'source-in';
      var lg = g.createLinearGradient(0, 0, 0, c.height);
      lg.addColorStop(0, 'rgba(92,114,156,.2)'); lg.addColorStop(1, 'rgba(92,114,156,1)');   // 先のほうは淡く
      g.fillStyle = lg; g.fillRect(0, 0, c.width, c.height);
      SHADOW[k] = c;
      SMALL[k] = scaled(im, 0.36); MID[k] = scaled(im, 0.62); SIL[k] = scaled(im, 0.36);
    });
    // 描く直前の読みほどき待ちでカクつかないよう、先に展開しておく
    Object.keys(IMG).forEach(function (k) { if (IMG[k].naturalWidth) IMG[k] = scaled(IMG[k], 1); });
  }
  /* 逆光なので、影は手前・左へ落ちる。hW=高さ（ワールド）、w=足もとでの画面上の幅 */
  function castShadow(k, xW, dz, hW, w, flip, al, sX, gY) {
    var sh = SHADOW[k]; if (!sh || al <= 0.004) return;
    var dzT = Math.max(dz - hW * 0.5, dz * 0.42), xB = sX(xW, dz), yB = gY(dz), xT = sX(xW - hW * 0.3, dzT), yT = gY(dzT);
    ctx.globalAlpha = al;
    ctx.setTransform(DPR * w * (1 + dz / dzT) * 0.5 * (flip ? -1 : 1), 0, DPR * (xB - xT), DPR * (yB - yT), DPR * xT, DPR * yT); ctx.drawImage(sh, -0.5, 0, 1, 1);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.globalAlpha = 1;
  }

  function assetsLoaded() {
    buildShadows();
    var fontReady = document.fonts && document.fonts.load ? document.fonts.load('900 120px "Playfair Display"', 'GRANDOPEN') : Promise.resolve();
    var done = function () { buildText(); if (REDUCE) warm.length = 0; built = true; };   // このあと frame() が下描きを済ませてから ready にする
    Promise.all([Promise.race([fontReady, new Promise(function (r) { setTimeout(r, 2500); })]), loadSculpt(isTall())]).then(done, done);
  }

  /* オブジェの写真：横長の画面は1列、縦長の画面は2段のほうだけを読みこむ。
     box=「O」のアップを貼る範囲、hole=「O」の穴の中心と半径（どちらも画像に対する割合）、mask画像＝正面の輪郭 */
  var PHOTO = {
    row: { box: [0.58715, 0.09882, 0.69662, 0.98162], hole: [0.64189, 0.5372, 0.01618, 0.37946], capH: 169.2, base: 194.4, top: 25.2 },
    two: { box: [0.0257, 0.47985, 0.27778, 0.99128], hole: [0.15174, 0.73945, 0.04229, 0.22457], capH: 170.3, base: 341.4, top: 17 }
  };
  function isTall() { return W / H < 1.05; }
  function loadSculpt(two) {
    var name = two ? 'two' : 'row', P = PHOTO[name];
    if (P.loading) return P.loading;
    var files = { face: 'gopen-' + name + '.webp', mask: 'gopen-' + name + '-mask.png', o: 'gopen-' + name + '-o.webp', wall: 'gopen-wall.webp', detail: 'gopen-detail.webp' };
    P.loading = Promise.all(Object.keys(files).map(function (f) {
      return new Promise(function (ok, ng) { var im = new Image(); im.onload = function () { P[f] = im; ok(); }; im.onerror = ng; im.src = 'assets/' + files[f] + '?v=7'; });
    })).then(function () { P.ok = true; }, function () { P.ok = false; });   // 読めないときは文字から形をつくる方式に切りかわる
    return P.loading;
  }

  /* ---------- 乱数（毎回同じ森になるよう固定） ---------- */
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var rand = rng(20270116);

  /* ---------- 森をつくる ---------- */
  var trees = [];
  (function plant() {
    var kinds = ['a', 'b', 'c', 'c', 'd', 'a', 'b', 'd'];
    for (var i = 0; i < 92; i++) {
      var z = 1.6 + rand() * (R - 1.6);
      var side = rand() < 0.5 ? -1 : 1;
      var x = side * (0.9 + Math.pow(rand(), 1.25) * 4.6);
      if (z > 33 && z < 41.5 && Math.abs(x - 0.4) < 2.3) x = 0.9 + side * (2.7 + rand() * 2.2);
      else if (z > 33 && z < 41.5 && x > 2.6 && x < 3.7) x += 1.1;                   // 家の前はひらけた場所に
      DEER.forEach(function (d) {                                                                                            // シカのまわりも見通しよく
        if (z > d.z - 7.5 && z < d.z + 1 && Math.abs(x - d.x) < 1.35) x = d.x + (d.x < 0 ? -1 : 1) * (1.35 + rand() * 1.6);   // 道とは反対側へ
      });
      DEER_W.forEach(function (d) { if (Math.abs(z - d.z) < 1.2 && Math.abs(x - d.x) < 0.9) x = d.x + (x < d.x ? -1 : 1) * 1.1; });
      trees.push({ odd: trees.length % 2, z: z, x: x, x0: x, h: 2.0 + rand() * 1.9, k: kinds[Math.floor(rand() * kinds.length)], flip: rand() < 0.5, sway: rand() * 6.28 });
    }
    for (var j = 0; j < 16; j++) {   // 奥の木立
      var s2 = j % 2 ? -1 : 1;
      trees.push({ odd: trees.length % 2, z: 3 + rand() * (R - 3), x: s2 * (4.2 + rand() * 3.4), h: 2.7 + rand() * 0.9, k: 'wall', flip: s2 > 0, sway: 0 });
    }
  })();

  /* 文字より手前の木は、最初の画面で文字にかぶらず、カメラの通り道もふさがないよう左右に寄せる */
  function textU() { return text ? (text.two ? Math.min(0.84 * (W / H), 0.55, Math.max(0.36, (H - 457) / 0.655 / H)) : 0.9 * (W / H)) * TEXT_Z / text.tw : 0; }   // 文字板の横幅（最初の画面でほぼ画面幅になる大きさ）
  function startX() { return text ? (0.5 - text.oxF) * textU() : 0; }                              // 最初は文字全体が中央に来る位置にカメラを置く
  function camXAt(p) {
    var hx = (isTall() ? 0.56 : 0.62) * smooth(0.6, 0.77, p) * (1 - smooth(0.87, 0.965, p));        // 家の前では家を画面の中央に置き、そのあと窓の正面へ戻る
    return startX() * (1 - smooth(0.015, 0.25, p)) + hx;
  }
  function layoutTrees() {
    var asp = W / H, sx = startX();
    trees.forEach(function (tr) {
      if (tr.x0 === undefined || tr.z > TEXT_Z + textDMax() + 0.5) return;
      var s = tr.x0 < 0 ? -1 : 1, half = 0.31 * tr.h;
      var need = 0.46 * asp * tr.z + half;                       // 最初の画面で文字の外側へ
      var pz = 0; while (pz < 0.3 && camAt(pz) < tr.z) pz += 0.005;
      var pathX = camXAt(pz);                                    // この木の横を通るときのカメラ位置
      var wx = s < 0 ? Math.min(sx - need, pathX - half - 0.7) : Math.max(sx + need, pathX + half + 0.7);
      tr.x = wx / AX;
    });
  }

  /* ---------- GRAND OPEN：雪の中に建つ立体オブジェ ----------
     文字を一度描いて輪郭をなぞり、その輪郭を奥へ押し出して「正面・側面・雪ののった上面」を持つ立体にする。 */
  var text = null, AIR = 0.045;   // AIR=最初の画面で文字にかかる空気のかすみ
  function textK() { return textU() / text.cw; }                                        // 輪郭の1px = 何ワールド単位か
  function textDMax() { return text ? Math.max((text.photo ? 0.5 : 0.62) * text.capH * textK(), text.photo ? 0.36 : 0.45) : 0.6; }   // オブジェの奥行き
  function textD() { return text && text.photo ? mix(0.13 * text.capH * textK(), textDMax(), smooth(0.8, 4.4, cam.z)) : textDMax(); }   // 写真と見え方がそろう厚みから始め、近づくにつれてくぐり抜ける厚みへ
  function simplify(lp, tol) {
    var out = [lp[0]], a = 0, n = lp.length;
    for (var j = 2; j <= n; j++) {
      var A = lp[a], B = lp[j % n], dx = B[0] - A[0], dy = B[1] - A[1], len = Math.sqrt(dx * dx + dy * dy) || 1, ok = j - a < 80;
      for (var m = a + 1; ok && m < j; m++) if (Math.abs((lp[m][0] - A[0]) * dy - (lp[m][1] - A[1]) * dx) / len > tol) ok = false;
      if (!ok) { a = j - 1; out.push(lp[a]); }
    }
    return out;
  }
  function relax(lp) {                                                                     // 写真から取った輪郭の細かなギザギザをならす（角は残る程度に）
    for (var r = 0; r < 3; r++) { var n = lp.length; lp = lp.map(function (q, i) { var a = lp[(i + n - 1) % n], b = lp[(i + 1) % n]; return [(a[0] + q[0] * 2 + b[0]) / 4, (a[1] + q[1] * 2 + b[1]) / 4]; }); }
    return lp;
  }
  /* 写真の色を、曇り空の雪原の光になじませる（立体の側は sculpture.js で同じ補正をする） */
  function gradePhoto(im, capF, baseF) {
    var c = document.createElement('canvas'), w = c.width = im.naturalWidth, h = c.height = im.naturalHeight, g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    g.globalCompositeOperation = 'saturation'; g.fillStyle = 'rgba(128,128,128,.16)'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'multiply';
    var lg = g.createLinearGradient(0, (baseF - capF * 0.16) * h, 0, baseF * h); lg.addColorStop(0, '#fff'); lg.addColorStop(1, '#ccc');
    g.fillStyle = lg; g.fillRect(0, (baseF - capF * 0.16) * h, w, h);
    g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(212,224,240,' + AIR + ')'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(im, 0, 0);
    return c;
  }
  /* 文字の根もとを埋める吹きだまり：風で寄せられた高さのむら、逆光のふち、根もとの影、文字の下のほうに吹きつけた雪 */
  function buildDrift(data, cw, ch, capH, base, pad) {
    var Q = LITE ? 1.4 : 2, mg = capH * 0.6, up = capH * 0.17, dn = capH * 0.26, w = Math.ceil((cw + mg * 2) * Q), h = Math.ceil((up + dn) * Q);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data, x, y, i;
    var hs = function (a, b) { var n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n); };
    var ns = function (a, b) { var x0 = Math.floor(a), y0 = Math.floor(b), u = a - x0, v = b - y0; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return mix(mix(hs(x0, y0), hs(x0 + 1, y0), u), mix(hs(x0, y0 + 1), hs(x0 + 1, y0 + 1), u), v); };
    var ink = function (px, py) { px = Math.round(px); py = Math.round(py); return px >= 0 && py >= 0 && px < cw && py < ch && data[(py * cw + px) * 4 + 3] > 127 ? 1 : 0; };
    var cov = new Float32Array(w), acc = new Float32Array(w + 1), soft = function (r, x) { var a = Math.max(0, x - r), b = Math.min(w, x + r); return (acc[b] - acc[a]) / (b - a); };
    for (x = 0; x < w; x++) { cov[x] = ink(x / Q - mg, base - capH * 0.035); acc[x + 1] = acc[x] + cov[x]; }
    var near = Math.round(capH * 0.035 * Q), far = Math.round(capH * 0.16 * Q);
    for (x = 0; x < w; x++) {
      var wx = x / Q, u = wx / capH, ends = smooth(0, mg * 0.9, wx) * (1 - smooth(w / Q - mg * 0.9, w / Q, wx));
      var pile = soft(far, Math.min(w - 1, x + (far >> 1)));                                 // 文字の風下（左）に高く寄る
      var crest = up - capH * ends * (0.022 + 0.085 * pile * (0.35 + 1.0 * ns(u * 2.6, 1.5)) + 0.014 * ns(u * 8, 4.2) + 0.005 * ns(u * 27, 7.7)) + capH * 0.03 * (1 - ends);
      var touch = soft(near, x);
      for (y = 0; y < h; y++) {
        var t = (y / Q - crest) / capH, v = y / Q / capH, al, sh;
        i = (y * w + x) * 4;
        if (t < 0) {                                                                         // 文字に吹きつけた雪
          if (t < -0.1 || !ink(wx - mg, base - up + y / Q)) { d[i + 3] = 0; continue; }
          var sp = ns(u * 14, v * 20) * 0.5 + ns(u * 60, v * 60) * 0.3 + ns(u * 150, v * 150) * 0.2;
          al = 0.75 * Math.exp(t / 0.016) * (0.5 + sp) + 0.14 * smooth(0.62, 0.8, sp) * Math.exp(t / 0.04); sh = 0.2;
        } else {
          al = smooth(0, 0.012, t) * (1 - smooth(0.03 + 0.05 * ns(u * 3, 9), 0.2, t)) * mix(0.4, 1, ends);
          sh = touch * 0.62 * Math.exp(-t / 0.035) + 0.26 * smooth(0.004, 0.03, t) * (1 - smooth(0.05, 0.17, t)) + (ns(u * 9, v * 16) - 0.5) * 0.2 + (ns(u * 60, v * 60) - 0.5) * 0.1;
          sh -= 0.2 * Math.exp(-t / 0.006) * (1 - touch);
        }
        sh = clamp(sh, 0, 1);
        d[i] = 252 - sh * 112; d[i + 1] = 253 - sh * 86; d[i + 2] = 255 - sh * 52; d[i + 3] = al * 255;
      }
    }
    g.putImageData(im, 0, 0);
    return { c: c, Q: Q, x: -mg, y: base - up };
  }
  function buildText() {
    var two = isTall(), P = PHOTO[two ? 'two' : 'row']; if (!P.ok) P = null;
    var c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    var fs = 230, font = '900 ' + fs + 'px "Playfair Display", "Times New Roman", serif';
    g.font = font;
    var track = fs * 0.04;                       // 文字どうしが重ならないよう少し間をあける
    var wOf = function (str) { return g.measureText(str).width + (str.length - 1) * track; };
    var put = function (str, x0, yb) { for (var n = 0; n < str.length; n++) if (str[n] !== ' ') g.fillText(str[n], x0 + g.measureText(str.slice(0, n)).width + n * track, yb); };
    var wG = wOf('GRAND'), wO = wOf('OPEN'), wAll = wOf('GRAND OPEN');
    var capH = g.measureText('N').actualBoundingBoxAscent || fs * 0.7;
    var pad = 16, tw = two ? Math.max(wG, wO) : wAll;
    var cw = c.width = Math.ceil(tw + pad * 2), ch = c.height = Math.ceil((two ? capH * 2.07 : capH) + pad * 2);
    g.font = font; g.textBaseline = 'alphabetic'; g.fillStyle = '#000';
    var top = pad, base = pad + capH, ox, oy, data;
    if (P) {                                     // 写真から取り出した輪郭を使う
      var keepW = cw, keepH = ch;
      cw = c.width = P.mask.naturalWidth; ch = c.height = P.mask.naturalHeight; g.drawImage(P.mask, 0, 0);
      try { data = g.getImageData(0, 0, cw, ch).data; } catch (err) {   // ローカルファイルで直接開いたとき
        P.ok = false; P = null; c = document.createElement('canvas'); g = c.getContext('2d'); cw = c.width = keepW; ch = c.height = keepH;
        g.font = font; g.textBaseline = 'alphabetic'; g.fillStyle = '#000';
      }
    }
    if (P) { pad = 10; tw = cw - pad * 2; capH = P.capH; base = P.base; top = P.top; ox = P.hole[0] * cw; oy = P.hole[1] * ch; }
    else if (two) {                                   // 縦長の画面では2段に積む
      put('GRAND', pad + (tw - wG) / 2, base);
      base += capH * 1.07;                       // 下の段にのった雪のぶんだけ間をあける
      var x2 = pad + (tw - wO) / 2;
      put('OPEN', x2, base); ox = x2 + g.measureText('O').width / 2;
    } else {
      put('GRAND OPEN', pad, base); ox = pad + g.measureText('GRAND ').width + 6 * track + g.measureText('O').width / 2;
    }
    if (!P) { oy = base - capH / 2; data = g.getImageData(0, 0, cw, ch).data; }

    // 輪郭をなぞる（マーチングスクエア）
    var T = 127.5, pts = {}, nb = {}, x, y;
    var cross = function (key, x0, y0, x1, y1, a, b) { if (!pts[key]) { var t = (T - a) / (b - a); pts[key] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]; } return key; };
    var link = function (a, b) { (nb[a] || (nb[a] = [])).push(b); (nb[b] || (nb[b] = [])).push(a); };
    for (y = 0; y < ch - 1; y++) for (x = 0; x < cw - 1; x++) {
      var i0 = y * cw + x, va = data[i0 * 4 + 3], vb = data[i0 * 4 + 7], vd = data[(i0 + cw) * 4 + 3], ve = data[(i0 + cw) * 4 + 7];
      var ia = va > T, ib = vb > T, id = vd > T, ie = ve > T;
      if (ia === ib && ib === id && id === ie) continue;
      var ks = [];
      if (ia !== ib) ks.push(cross(i0 * 2, x, y, x + 1, y, va, vb));
      if (ib !== ie) ks.push(cross((i0 + 1) * 2 + 1, x + 1, y, x + 1, y + 1, vb, ve));
      if (id !== ie) ks.push(cross((i0 + cw) * 2, x, y + 1, x + 1, y + 1, vd, ve));
      if (ia !== id) ks.push(cross(i0 * 2 + 1, x, y, x, y + 1, va, vd));
      if (ks.length === 2) link(ks[0], ks[1]); else { link(ks[0], ks[3]); link(ks[1], ks[2]); }
    }
    var loops = [], seen = {};
    Object.keys(nb).forEach(function (k0) {
      if (seen[k0]) return;
      var lp = [], k = +k0, pk = -1;
      for (;;) {
        seen[k] = 1; lp.push(pts[k]);
        var n = nb[k], nx = n[0] === pk ? n[1] : n[0];
        if (nx === undefined || nx === pk) break;
        pk = k; k = nx;
        if (seen[k]) break;
      }
      if (lp.length > 8) { lp = P ? simplify(relax(lp), 0.07) : simplify(lp, 0.3); if (lp.length > 2) loops.push(lp); }
    });

    // 「O」の穴の中心をカメラの通り道にする
    var best = null;
    loops.forEach(function (lp, li) {
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      lp.forEach(function (q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
      if (ox > x0 && ox < x1 && oy > y0 && oy < y1 && (!best || (x1 - x0) * (y1 - y0) < best.a)) best = { a: (x1 - x0) * (y1 - y0), x: (x0 + x1) / 2, y: (y0 + y1) / 2, i: li, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 };
    });
    if (best) { ox = best.x; oy = best.y; }

    // 輪郭の1辺ごとに「外向きの向き」と色を決める
    var inside = function (px, py) { px = Math.round(px); py = Math.round(py); return px >= 0 && py >= 0 && px < cw && py < ch && data[(py * cw + px) * 4 + 3] > T; };
    var edges = [], path = new Path2D(), snowW = capH * 0.05;
    var snow = [[new Path2D(), snowW], [new Path2D(), snowW * 0.64], [new Path2D(), snowW * 0.34]];
    var DARK = [6, 46, 34], LIGHT = [34, 118, 66], glLoops = [];
    loops.forEach(function (lp) {
      var n = lp.length, vote = 0, tmp = [], i;
      for (i = 0; i < n; i++) {
        var p = lp[i], q = lp[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.sqrt(dx * dx + dy * dy);
        if (i === 0) path.moveTo(p[0] - ox, p[1] - oy); else path.lineTo(p[0] - ox, p[1] - oy);
        if (len < 1e-4) continue;
        var nx = dy / len, ny = -dx / len, mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
        vote += inside(mx + nx * 1.4, my + ny * 1.4) ? -1 : 1;
        tmp.push({ x0: p[0] - ox, y0: p[1] - oy, x1: q[0] - ox, y1: q[1] - oy, nx: nx, ny: ny, mx: mx - ox, my: my - oy, d2: 0, len: len, ux: dx / len, uy: dy / len });
      }
      path.closePath();
      if (vote < 0) tmp.forEach(function (e) { e.nx = -e.nx; e.ny = -e.ny; });
      glLoops.push(tmp);
      var cnt = tmp.length;
      tmp.forEach(function (e, idx) {
        var ax = 0, ay = 0;                                                // 曲面がなめらかに見えるよう、となりの辺と向きをならす
        for (var j = -3; j <= 3; j++) { var o = tmp[((idx + j) % cnt + cnt) % cnt]; if (o.nx * e.nx + o.ny * e.ny > 0.8) { ax += o.nx * o.len; ay += o.ny * o.len; } }
        var al = Math.sqrt(ax * ax + ay * ay) || 1; ax /= al; ay /= al;
        e.snow = e.ny < -0.7;                                              // 上を向いた面には雪がのる
        var lit = clamp(0.5 + 0.5 * (ax * 0.5 - ay * 0.86), 0, 1);         // 右上からの光
        var col = e.snow ? [246, 249, 254] : mixRGB(DARK, LIGHT, lit);
        e.col = rgb(col); e.colD = rgb(e.snow ? [198, 214, 236] : [col[0] * 0.5, col[1] * 0.52, col[2] * 0.56]);
        if (e.ny < -0.45) { var sn = snow[e.ny < -0.88 ? 0 : e.ny < -0.68 ? 1 : 2]; sn[0].moveTo(e.x0, e.y0 - sn[1] * 0.3); sn[0].lineTo(e.x1, e.y1 - sn[1] * 0.3); }
        edges.push(e);
      });
    });

    // 足もとの雪だまり（簡易描画用）
    var mound = new Path2D(), xl = pad - ox - capH * 0.6, xr = cw - pad - ox + capH * 0.6, yb = base - oy;
    mound.moveTo(xl, yb + capH * 0.14);
    for (x = xl; x <= xr; x += 5) {
      var taper = smooth(xl, xl + capH * 0.5, x) * (1 - smooth(xr - capH * 0.5, xr, x));
      mound.lineTo(x, yb - capH * (0.012 + 0.012 * Math.sin(x * 0.021 + 1.3) + 0.008 * Math.sin(x * 0.057)) * taper + capH * 0.02 * (1 - taper));
    }
    mound.lineTo(xr, yb + capH * 0.14); mound.closePath();
    var mg = ctx.createLinearGradient(0, yb - capH * 0.035, 0, yb + capH * 0.14);
    mg.addColorStop(0, 'rgba(250,252,255,1)'); mg.addColorStop(0.45, 'rgba(250,252,255,1)'); mg.addColorStop(1, 'rgba(250,252,255,0)');
    var fg = ctx.createLinearGradient(0, top - oy, 0, yb);
    fg.addColorStop(0, '#3fb85f'); fg.addColorStop(0.5, '#2c9f49'); fg.addColorStop(1, '#1f8440');

    // 雪面に落ちる影（上下を返して小さく描き、拡大時のにじみをぼかしに使う）
    var sc = document.createElement('canvas'), sg = sc.getContext('2d'), hT = base - top;
    sc.width = Math.ceil(cw / 5); sc.height = Math.ceil(hT / 5);
    sg.translate(0, sc.height); sg.scale(1, -1);
    sg.drawImage(c, 0, top, cw, hT, 0, 0, sc.width, sc.height);
    sg.setTransform(1, 0, 0, 1, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#6f88b4'; sg.fillRect(0, 0, sc.width, sc.height);
    var sc2 = document.createElement('canvas'); sc2.width = sc.width * 3; sc2.height = sc.height * 4;        // ぼけたまま細かくして、近くで段差が出ないように
    var sg2 = sc2.getContext('2d'); sg2.imageSmoothingQuality = 'high'; sg2.drawImage(sc, 0, 0, sc2.width, sc2.height);

    text = { two: two, cw: cw, capH: capH, ox: ox, oxF: ox / cw, tw: tw / cw, hT: hT, eyePx: base - oy,
      edges: edges, path: path, snow: snow, snowW: snowW, mound: mound, moundG: mg, faceG: fg, shadow: sc2,
      // 実写寄りの質感で描く準備（WebGL）。使えない環境では false になり、下の簡易描画で代用する
      gl: !!window.Sculpture && window.Sculpture.build({ loops: glLoops, capH: capH, data: data, cw: cw, ch: ch, ox: ox, oy: oy,
        hole: best ? { i: best.i, a: best.rx, b: best.ry } : null, photo: P ? { face: P.face, o: P.o, wall: P.wall, detail: P.detail, box: P.box } : null }) };
    text.photo = P && text.gl ? gradePhoto(P.face, capH / ch, base / ch) : null; text.ch = ch; text.oy = oy;
    text.drift = buildDrift(data, cw, ch, capH, base, pad);
    layoutTrees();
  }

  /* ---------- 雪 ---------- */
  var flakes = [], flakeImg = null;
  function buildSnow() {
    var n = REDUCE ? 70 : LITE ? 100 : (W < 700 ? 150 : 300);
    flakes = [];
    for (var i = 0; i < n; i++) flakes.push({ x: Math.random(), y: Math.random(), d: 0.25 + Math.pow(Math.random(), 2.2) * 0.75, p: Math.random() * 6.28 });
    flakeImg = document.createElement('canvas'); flakeImg.width = flakeImg.height = 48;
    var g = flakeImg.getContext('2d'), gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
  }

  /* ---------- 状態 ---------- */
  var cam = { z: 0, x: 0, vz: 0 };
  var S = { p: 0, ps: 0, mood: 0, moodT: 0, px: 0, py: 0, pxs: 0, pys: 0, t: 0, visible: true, wander: 70 };
  var KEYS = [[0, 0], [0.10, 1.0], [0.30, 7.6], [0.39, 13.4], [0.50, 16.4], [0.60, 25], [0.76, 35.9], [0.86, 36.5], [1, 39.57]];   // シカの手前で歩みをゆるめる
  var HOUSE_STOP = [[35.9, 36.5], [34.5, 35.0]];   // 「福岡へ。」の場面で家の前に立つ位置（横長の画面, 縦長の画面）。大きいほど家が近く大きい
  function camAt(p) {
    for (var i = 1; i < KEYS.length; i++) if (p <= KEYS[i][0]) {
      var a = KEYS[i - 1], b = KEYS[i], t = (p - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
    return KEYS[KEYS.length - 1][1];
  }
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var smooth = function (a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  var mix = function (a, b, t) { return a + (b - a) * t; };
  function mixRGB(a, b, t) { return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; }
  function rgb(c, al) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (al === undefined ? 1 : al) + ')'; }

  /* 時間帯：0=昼 1=夕暮れ 2=夜 */
  var MOODS = [
    { top: [196, 212, 230], fog: [233, 239, 246], near: [252, 253, 255], grade: [255, 255, 255], glow: 0 },
    { top: [150, 160, 200], fog: [226, 222, 232], near: [246, 246, 252], grade: [128, 140, 196], glow: 0.34 },
    { top: [120, 130, 170], fog: [200, 206, 226], near: [236, 240, 250], grade: [58, 72, 128], glow: 0.06 }
  ];
  function moodNow(m) {
    var i = Math.min(1, Math.floor(m)), t = clamp(m - i, 0, 1), a = MOODS[i], b = MOODS[i + 1];
    return { top: mixRGB(a.top, b.top, t), fog: mixRGB(a.fog, b.fog, t), near: mixRGB(a.near, b.near, t), grade: mixRGB(a.grade, b.grade, t), glow: mix(a.glow, b.glow, t) };
  }

  /* ---------- サイズ ---------- */
  var drawn = '';             // 最後に森を描いたときの状態（同じなら描き直さない）
  function baseDPR() { return Math.min(window.devicePixelRatio || 1, W < 700 ? 1.5 : 1.25); }
  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    if (w === W && Math.abs(h - H) < 120 && W) return;   // スマホのアドレスバー伸縮では作り直さない
    W = w; H = h; DPR = baseDPR() * Q.k;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR); drawn = '';
    if (snowCv) { snowCv.width = W; snowCv.height = H; }
    AX = clamp((W / H) / 1.5, 0.55, 1);
    var stop = HOUSE_STOP[isTall() ? 1 : 0]; KEYS[6][1] = stop[0]; KEYS[7][1] = stop[1];
    buildSnow(); layoutTrees();
    if (ready) { buildText(); var tall = isTall(); if (PHOTO[tall ? 'two' : 'row'].ok === undefined) loadSculpt(tall).then(function () { if (isTall() === tall) buildText(); }); }
  }

  function haze(z) { return z < 7 ? z * 0.4 : z - 4.2; }   // 手前7までは霧をうすく（近くのものの色と質感をはっきり見せる）

  /* 霧：画面全体に重ねるのは背景・文字・家の前だけ。木やシカは1つずつ、そこまでの霧の量だけ霧の色をかぶせる
     （1本ごとに画面全体へ重ねるのと同じ見え方で、塗る面積がずっと小さい） */
  function fogD(z) { return FOG * haze(z); }                                   // 奥行きzまでの霧の厚み
  function fogV(y, horizon) { return 0.35 + 0.65 * clamp(y / (horizon * 0.8), 0, 1); }   // 上空ほど薄い
  var fogNext = 0;                                                             // 次に画面全体へ重ねる霧が受けもつ厚み
  function fogOn(dz, yc, horizon) { return 1 - Math.exp(-fogV(yc, horizon) * Math.max(0, fogD(dz) - fogNext)); }
  function fogPlane(c, tA, tB, horizon, eyePx) {                               // 厚みtAからtBまでの霧。雪面は近いほど薄い
    if (tA - tB < 0.004) return;
    var g = ctx.createLinearGradient(0, 0, 0, H), i, y;
    for (i = 0; i <= 4; i++) { y = horizon * 0.2 * i; g.addColorStop(clamp(y / H, 0, 1), rgb(c, (1 - Math.exp(-fogV(y, horizon) * (tA - tB))).toFixed(4))); }
    for (i = 0; i <= 16; i++) { y = (H - horizon) * Math.pow(i / 16, 2.2); g.addColorStop(clamp((horizon + y) / H, 0, 1), rgb(c, (1 - Math.exp(-Math.max(0, Math.min(tA, fogD(eyePx / Math.max(y, 0.5))) - tB))).toFixed(4))); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  /* ---------- 描画 ---------- */
  function draw(dt) {
    var M = moodNow(S.mood);
    var heroMode = S.ps < 0.9995;
    var horizon = H * 0.58 + S.pys * H * 0.012;
    var unit = H;
    // ポインターでの視点の揺れ：最初の画面では大きめに（立体感が出る）、Oをくぐる前後は止める
    var sway = heroMode ? mix(0.34, 0.10, smooth(0, 0.14, S.ps)) * smooth(0.25, 2.4, Math.abs(TEXT_Z + 0.3 - cam.z)) : 0.10;
    var camX = cam.x + S.pxs * sway;
    // 目の高さ：オブジェの前では「O」の中心の高さに合わせ、くぐったあと元の高さへ
    var eye = heroMode && text ? mix(text.eyePx * textK(), EYE, smooth(TEXT_Z + 0.8, TEXT_Z + 6.5, cam.z)) : EYE;
    var gY = function (dz) { return horizon + eye * unit / dz; };
    var sX = function (x, dz) { return W / 2 + (x - camX) * unit / dz; };

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';

    // 空
    var sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, rgb(M.top)); sky.addColorStop(1, rgb(M.fog));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon + 1);
    // 雲間の光
    var sun = ctx.createRadialGradient(W * 0.72, horizon * 0.42, 0, W * 0.72, horizon * 0.42, H * 0.7);
    sun.addColorStop(0, 'rgba(255,255,255,.55)'); sun.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, W, horizon);
    // 雪原
    var gr = ctx.createLinearGradient(0, horizon, 0, H);
    gr.addColorStop(0, rgb(M.fog)); gr.addColorStop(0.5, rgb(mixRGB(M.fog, M.near, 0.7))); gr.addColorStop(1, rgb(M.near));
    var layer = LITE && heroMode && S.mood <= 0.01 && window.Ground && window.Ground.ok;   // 時間帯の色（乗算）がかからない場面だけ、雪面を別の層にする
    if (layer) ctx.clearRect(0, horizon + 1, W, H); else { ctx.fillStyle = gr; ctx.fillRect(0, horizon, W, H - horizon); }
    // 踏みあと（けもの道）
    var gImg = window.Ground ? window.Ground.render({ W: W, H: H, dpr: LITE ? DPR * 0.75 : DPR, camX: camX, camZ: cam.z, eye: eye, unit: unit, horizon: horizon, far: M.fog, near: M.near, t: REDUCE ? 0 : S.t }) : null;
    if (gImg && LITE && groundCv !== gImg) {
      groundCv = gImg; gImg.className = 'forest forest--ground'; gImg.setAttribute('aria-hidden', 'true'); canvas.parentNode.insertBefore(gImg, canvas);
      canvas.style.background = 'none';
    }
    if (layer && !gImg) { ctx.fillStyle = gr; ctx.fillRect(0, horizon, W, H - horizon); }
    if (gImg && layer) { /* 後ろの層に出ている */ }
    else if (gImg) ctx.drawImage(gImg, 0, 0, W, H);   // 起伏・風紋・きらめきまで計算した雪面
    else {
      var vx = sX(0, 60), pathW = W * 0.5;
      var pg = ctx.createLinearGradient(0, horizon, 0, H);
      pg.addColorStop(0, 'rgba(150,170,200,0)'); pg.addColorStop(1, 'rgba(150,170,200,.16)');
      ctx.fillStyle = pg; ctx.beginPath(); ctx.moveTo(vx, horizon); ctx.lineTo(W / 2 - camX * unit / 0.6 + pathW, H); ctx.lineTo(W / 2 - camX * unit / 0.6 - pathW, H); ctx.closePath(); ctx.fill();
    }

    drawBackdrop(M, horizon, camX);
    // 遠くを飛ぶ鳥
    if (S.mood < 0.6 && !LITE) drawBirds(ctx, horizon);

    tintSil(M.fog);

    // 描くものを集めて遠い順に
    var list = [], i, dz, k;
    for (i = 0; i < trees.length; i++) {
      var tr = trees[i];
      dz = ((tr.z - cam.z) % R + R) % R;
      if (dz < 0.3 || dz > 46 || (LITE && (dz > 40 || tr.odd && dz > 22))) continue;
      list.push({ t: 0, dz: dz, o: tr });
    }
    if (heroMode) {
      if (text && TEXT_Z + textD() - cam.z > 0.13) list.push({ t: 1, dz: Math.max(TEXT_Z - cam.z, 0.31), f: TEXT_Z - cam.z });
      for (k = 0; k < DEER.length; k++) if (DEER[k].z - cam.z > 0.9) list.push({ t: 2, dz: DEER[k].z - cam.z, o: DEER[k] });
      if (HOUSE_Z - cam.z > 0.2) list.push({ t: 3, dz: HOUSE_Z - cam.z });
      if (SQ_Z - cam.z > 0.2) list.push({ t: 6, dz: SQ_Z - cam.z });
      for (k = 0; k < 44; k++) { var fz = 2.4 + k * 0.82; if (fz - cam.z > 0.5 && fz - cam.z < 16) list.push({ t: 4, dz: fz - cam.z, n: k }); }
    }
    else for (k = 0; k < DEER_W.length; k++) {
      dz = ((DEER_W[k].z - cam.z) % R + R) % R;
      if (dz > 1.2 && dz < 30) list.push({ t: 5, dz: dz, o: DEER_W[k] });
    }
    list.sort(function (a, b) { return b.dz - a.dz; });

    var planes = [];
    for (i = 0; i < list.length; i++) if (list[i].t === 1 || list[i].t === 3) planes.push(fogD(list[i].dz));
    planes.push(0);
    fogNext = planes.shift(); fogPlane(M.fog, fogD(46), fogNext, horizon, eye * unit);
    for (i = 0; i < list.length; i++) {
      var it = list[i]; dz = it.dz;
      if (it.t === 0) drawTree(it.o, dz, sX, gY, unit, horizon);
      else if (it.t === 1) drawText(it.f, horizon, unit, camX, gY);
      else if (it.t === 2) drawDeer(it.o, dz, sX, gY, unit, true, horizon);
      else if (it.t === 5) drawDeer(it.o, dz, sX, gY, unit, false, horizon);
      else if (it.t === 3) drawHouse(dz, sX, gY, unit, horizon);
      else if (it.t === 6) drawSquirrel(dz, horizon, unit);
      else drawTrack(it, dz, sX, gY, unit);
      if (it.t === 1 || it.t === 3) { var t0 = fogNext; fogNext = planes.shift(); fogPlane(M.fog, t0, fogNext, horizon, eye * unit); }
    }

    // 時間帯の色
    if (S.mood > 0.01) {
      ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = rgb(M.grade); ctx.fillRect(0, 0, W, H);
      if (M.glow > 0.01) {
        ctx.globalCompositeOperation = 'screen';
        var ag = ctx.createLinearGradient(0, horizon - H * 0.5, 0, horizon + H * 0.12);
        ag.addColorStop(0, 'rgba(255,150,90,0)'); ag.addColorStop(0.8, 'rgba(255,150,90,' + M.glow + ')'); ag.addColorStop(1, 'rgba(255,150,90,0)');
        ctx.fillStyle = ag; ctx.fillRect(0, 0, W, H);
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    // 窓のあかり（家に近づくほど強く）
    if (heroMode) {
      var hd = HOUSE_Z - cam.z;
      if (hd < 9) {
        var wy = horizon, wx = sX(0, hd), rad = unit * 0.5 / hd * (1 + smooth(3, 0.4, hd) * 2.2);
        var al = smooth(9, 4.5, hd) * 0.42 + smooth(2.6, 0.45, hd) * 0.58;
        ctx.globalCompositeOperation = 'lighter';
        var wg = ctx.createRadialGradient(wx, wy, 0, wx, wy, rad);
        wg.addColorStop(0, 'rgba(255,214,150,' + al + ')'); wg.addColorStop(0.45, 'rgba(255,190,120,' + al * 0.5 + ')'); wg.addColorStop(1, 'rgba(255,180,110,0)');
        ctx.fillStyle = wg; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    if (!LITE) drawSnow(ctx, dt, horizon);
  }

  function drawTree(tr, dz, sX, gY, unit, horizon) {
    var im = IMG[tr.k]; if (!im || !im.naturalWidth) return;
    var h = tr.h * unit / dz, w = h * im.naturalWidth / im.naturalHeight;
    var x = sX(tr.x * AX, dz), y = gY(dz);
    var half = LITE ? w * 0.52 : w;                                  // 画面の外に出きった木は描かない（影は近くの木だけ少し広めに残す）
    if (LITE && dz < 6) half = w * 0.8;
    if (x + half < -20 || x - half > W + 20) return;
    var a = clamp((dz - 0.3) / 1.0, 0, 1) * (LITE ? 1 - (tr.odd ? smooth(15, 22, dz) : smooth(33, 40, dz)) : 1), fs = fogOn(dz, y, horizon), fa = fogOn(dz, y - h * 0.5, horizon);
    // 足もとの影
    var sh = LITE ? 1 - smooth(13, 18, dz) : 1;
    if (sh > 0) {
      castShadow(tr.k, tr.x * AX, dz, tr.h, w * 0.92, tr.flip, 0.42 * a * sh * (1 - fs), sX, gY);
      ctx.globalAlpha = 0.12 * a * sh * (1 - fs); ctx.fillStyle = '#7f95b8';
      ctx.beginPath(); ctx.ellipse(x, y, w * 0.3, Math.max(1, w * 0.045), 0, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = a;
    var sway = REDUCE ? 0 : Math.sin(S.t * 0.6 + tr.sway) * 0.004;
    ctx.setTransform(DPR * (tr.flip ? -1 : 1), 0, DPR * sway, DPR, DPR * x, DPR * (y + h * 0.045));
    ctx.drawImage(h * DPR < SMALL[tr.k].height * 1.1 ? SMALL[tr.k] : h * DPR < MID[tr.k].height ? MID[tr.k] : im, -w / 2, -h, w, h);
    if (fa > 0.006) { ctx.globalAlpha = a * fa; ctx.drawImage(SIL[tr.k], -w / 2, -h, w, h); }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.globalAlpha = 1;
  }

  function drawText(dzF, horizon, unit, camX, gY) {
    var T = text, k = textK(), D = textD(), NEAR = 0.1, i, e;
    var front = dzF > NEAR, dzN = Math.max(dzF, NEAR), dzB = dzF + D;
    var sF = unit / dzN, sB = unit / dzB, kF = k * sF, kB = k * sB;
    var cxF = W / 2 - camX * sF, cxB = W / 2 - camX * sB;

    // 質感つきの立体（WebGL）を、この奥行きの順番で重ねる
    var still = !!T.photo && cam.z < 0.35;                 // 最初の画面は写真だけで足りるので、立体の計算を休む
    var glImg = T.gl && !still ? window.Sculpture.render({ W: W, H: H, dpr: LITE ? DPR * 0.8 : DPR, camX: camX, dzF: dzF, D: D, k: k, unit: unit, horizon: horizon, eye: (gY(1) - horizon) / unit, oMix: smooth(1.2, 3.6, cam.z), detail: smooth(1.5, 4.5, cam.z), air: AIR * (1 - smooth(1.8, 4.6, cam.z)) }) : null;
    if (glImg) ctx.drawImage(glImg, 0, 0, W, H);
    // 最初の画面では、撮影された1枚の写真そのものを見せる。歩き出すと、同じ表面をもつ立体へなめらかに移る
    var wp = T.photo && (glImg || still) && front ? 1 - smooth(0.35, 2.2, cam.z) : 0;
    if (wp > 0.003) { ctx.globalAlpha = wp; ctx.drawImage(T.photo, cxF - T.ox * kF, horizon - T.oy * kF, T.cw * kF, T.ch * kF); ctx.globalAlpha = 1; }

    // （WebGLが使えないとき）側面：カメラから見える向きの面だけを、視線の軸から遠い順に
    var E = glImg || still ? [] : T.edges, Cx = camX / k, vis = [];
    for (i = 0; i < E.length; i++) {
      e = E[i];
      if ((Cx - e.mx) * e.nx - e.my * e.ny <= 0) continue;
      e.d2 = (e.mx - Cx) * (e.mx - Cx) + e.my * e.my; vis.push(e);
    }
    vis.sort(function (a, b) { return b.d2 - a.d2; });
    var grad = dzF < 2.4, sG = unit / Math.max(dzN, dzB * 0.45), kG = k * sG, cxG = W / 2 - camX * sG;
    for (i = 0; i < vis.length; i++) {
      e = vis[i];
      var ox = e.ux * 0.6, oy = e.uy * 0.6;                         // となりの面と少し重ねて、継ぎ目のすき間を出さない
      var ax = cxF + e.x0 * kF - ox, ay = horizon + e.y0 * kF - oy, bx = cxF + e.x1 * kF + ox, by = horizon + e.y1 * kF + oy;
      var cx = cxB + e.x1 * kB + ox, cy = horizon + e.y1 * kB + oy, dx = cxB + e.x0 * kB - ox, dy = horizon + e.y0 * kB - oy;
      if (Math.max(ax, bx, cx, dx) < -2 || Math.min(ax, bx, cx, dx) > W + 2 || Math.max(ay, by, cy, dy) < -2 || Math.min(ay, by, cy, dy) > H + 2) continue;
      var fill = e.col;
      if (grad) {                                                   // 近くでは奥へ向かって暗く（辺に直角な向きの濃淡＝奥行きだけで色が決まる）
        var gx = cxG + e.x0 * kG, gy = horizon + e.y0 * kG, gd = (dx - gx) * -e.uy + (dy - gy) * e.ux;
        if (gd > 0.5 || gd < -0.5) {
          fill = ctx.createLinearGradient(gx, gy, gx - e.uy * gd, gy + e.ux * gd);
          fill.addColorStop(0, e.col); fill.addColorStop(1, e.colD);
        }
      }
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.lineTo(dx, dy); ctx.closePath();
      ctx.fill();
    }

    // 正面・上にのった雪・足もとの雪だまり
    if (front) {
      ctx.save(); ctx.translate(cxF, horizon); ctx.scale(kF, kF);
      if (!glImg && !still) {
        ctx.fillStyle = T.faceG; ctx.fill(T.path, 'evenodd');
        ctx.lineWidth = 1.3 / kF; ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.stroke(T.path);
        ctx.lineCap = ctx.lineJoin = 'round';
        for (i = 2; i >= 0; i--) {
          var sn = T.snow[i];
          ctx.lineWidth = sn[1] * 1.25; ctx.strokeStyle = 'rgba(160,184,216,.55)'; ctx.translate(0, sn[1] * 0.22); ctx.stroke(sn[0]); ctx.translate(0, -sn[1] * 0.22);
        }
        ctx.strokeStyle = '#fafcff';
        for (i = 2; i >= 0; i--) { ctx.lineWidth = T.snow[i][1]; ctx.stroke(T.snow[i][0]); }
      }
      if (!T.drift) { ctx.fillStyle = T.moundG; ctx.fill(T.mound); }
      ctx.restore(); ctx.lineCap = 'butt';
      if (T.drift) {                                          // 見えている範囲だけを拡大して描く
        var F = T.drift, u0 = clamp(((-cxF) / kF + T.ox - F.x) * F.Q, 0, F.c.width), u1 = clamp(((W - cxF) / kF + T.ox - F.x) * F.Q, 0, F.c.width);
        if (u1 - u0 > 1) ctx.drawImage(F.c, u0, 0, u1 - u0, F.c.height, cxF + (F.x + u0 / F.Q - T.ox) * kF, horizon + (F.y - T.oy) * kF, (u1 - u0) / F.Q * kF, F.c.height / F.Q * kF);
      }
      // 雪面に落ちる影：逆光なので根もとから手前・左へのび、先ほど淡くなる
      var NS = clamp(Math.round((Math.min(H, gY(Math.max(0.3, dzF - T.hT * k * 1.25))) - gY(dzF)) / 5), 26, 90);   // 近いほど細かく刻んで段差を見せない
      for (i = 0; i < NS; i++) {                              // 乗算は1枚ごとに画面の写しを作るため重い。雪面はほぼ白なので、ふつうに重ねても同じ色になる
        var h0 = i / NS * T.hT * k, h1 = (i + 1) / NS * T.hT * k;
        var d0 = dzF - h0 * 1.25, d1 = dzF - h1 * 1.25; if (d1 < 0.3) break;
        var sm = unit * 2 / (d0 + d1), y0 = gY(d0), y1 = gY(d1);
        ctx.globalAlpha = 0.5 * Math.pow(1 - i / NS, 0.8) * smooth(-0.02, 0.16, i / NS);
        ctx.drawImage(T.shadow, 0, i / NS * T.shadow.height, T.shadow.width, T.shadow.height / NS,
          W / 2 + (-T.ox * k - (h0 + h1) * 0.22 - camX) * sm, y0, T.cw * k * sm, y1 - y0);
      }
      ctx.globalAlpha = 1;
    }
  }

  /* 手前の雪だまりにちょこんと座るエゾリス。最初の画面の右下にいて、歩き出すとすぐ横を通り過ぎる */
  function drawSquirrel(dz, horizon, unit) {
    var im = IMG.squirrel; if (!im || !im.naturalWidth) return;
    var a = clamp((dz - 0.2) / 0.14, 0, 1); if (a <= 0) return;
    var narrow = W / H < 1.05, fx = narrow ? 0.875 : 0.86, fy = narrow ? (W > 700 ? 0.935 : 0.85) : 0.885;   // 最初の画面で足が来る位置（画面の割合）
    var wx = startX() + (fx - 0.5) * (W / H) * SQ_Z, wy = (fy - 0.58) * SQ_Z;
    var s = unit / dz, x = W / 2 + (wx - cam.x - S.pxs * 0.02) * s, y = horizon + wy * s;
    var h = (narrow ? 0.085 : 0.115) * SQ_Z * s / 0.673, w = h * im.naturalWidth / im.naturalHeight;      // 体の高さが最初の画面で画面の約11%（木との縮尺に合わせた大きさ）
    ctx.globalAlpha = a;
    ctx.save(); ctx.translate(x, y + h * 0.2); ctx.scale(1, 0.24);                    // 足もとの雪だまり
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 1.5);
    g.addColorStop(0, 'rgba(250,252,255,1)'); g.addColorStop(0.55, 'rgba(250,252,255,.9)'); g.addColorStop(1, 'rgba(250,252,255,0)');
    ctx.fillStyle = g; ctx.fillRect(-w * 1.5, -w * 1.5, w * 3, w * 3);
    ctx.restore();
    ctx.save(); ctx.translate(x, y); ctx.scale(-1, 1);                                 // 森の奥（画面の内側）を向かせる
    ctx.drawImage(im, -w * 0.46, -h * 0.673, w, h);
    ctx.restore(); ctx.globalAlpha = 1;
  }

  function drawDeer(d, dz, sX, gY, unit, leaves, horizon) {
    var im = IMG[d.k]; if (!im || !im.naturalWidth) return;
    var near = leaves ? clamp((5.2 - dz) / 3.4, 0, 1) : 0;         // 近づくと森の奥へ歩き去る
    var h = d.h * unit / dz, w = h * im.naturalWidth / im.naturalHeight;
    var dir = d.flip ? 1 : -1;
    var x = sX((d.x + dir * near * near * d.run) * AX, dz), y = gY(dz);
    var al = leaves ? (1 - near * near) * smooth(26, 14, dz) : clamp((dz - 1.2) / 1.5, 0, 1);
    if (al <= 0.01) return;
    var fa = fogOn(dz, y - h * 0.5, horizon);
    castShadow(d.k, (d.x + dir * near * near * d.run) * AX, dz, d.h * 0.8, w * 0.9, d.flip, 0.3 * al * (1 - fa), sX, gY);
    ctx.globalAlpha = 0.1 * al * (1 - fa); ctx.fillStyle = '#7f95b8';
    ctx.beginPath(); ctx.ellipse(x, y, w * 0.3, Math.max(1, w * 0.035), 0, 0, 6.283); ctx.fill();
    ctx.globalAlpha = al * 0.94;
    var bob = REDUCE ? 0 : Math.sin(S.t * 5) * h * 0.012 * near;
    ctx.save(); ctx.translate(x, y + bob); ctx.scale(d.flip ? -1 : 1, 1);
    ctx.drawImage(h * DPR < SMALL[d.k].height * 1.1 ? SMALL[d.k] : h * DPR < MID[d.k].height ? MID[d.k] : im, -w * 0.55, -h * 0.985, w, h);
    if (fa > 0.006) { ctx.globalAlpha = al * 0.94 * fa; ctx.drawImage(SIL[d.k], -w * 0.55, -h * 0.985, w, h); }
    ctx.restore(); ctx.globalAlpha = 1;
  }

  /* 地平線の奥：大雪山を思わせる山並みと、遠い木立の帯 */
  function ridge(u) { return Math.sin(u * 3.1 + 0.6) * 0.34 + Math.sin(u * 7.3 + 2.1) * 0.2 + Math.sin(u * 15.7 + 4.4) * 0.09 + Math.sin(u * 31 + 1.3) * 0.04 + Math.exp(-Math.pow((u - 0.27) / 0.16, 2)) * 0.62 + Math.exp(-Math.pow((u - 0.8) / 0.2, 2)) * 0.3; }
  function drawBackdrop(M, horizon, camX) {
    var sh = -camX * 6 - S.pxs * 5, n = 90, i;
    var mg = ctx.createLinearGradient(0, horizon - H * 0.3, 0, horizon);
    mg.addColorStop(0, rgb(mixRGB(M.top, [120, 140, 176], 0.42), 0.6)); mg.addColorStop(0.55, rgb(mixRGB(M.top, M.fog, 0.55), 0.5)); mg.addColorStop(1, rgb(M.fog, 0));
    ctx.fillStyle = mg; ctx.beginPath(); ctx.moveTo(-10, horizon + 1);
    for (i = 0; i <= n; i++) { var u = i / n; ctx.lineTo(u * (W + 80) - 40 + sh, horizon - H * (0.07 + ridge(u) * 0.17)); }
    ctx.lineTo(W + 10, horizon + 1); ctx.closePath(); ctx.fill();
    var im = IMG.wall; if (!im || !im.naturalWidth) return;
    var bands = [[0.105, 0.3, 11, 0.37], [0.16, 0.5, 20, 0.11]];   // 高さ, 濃さ, 視差, ずらし
    for (var b = 0; b < bands.length; b++) {
      var bh = H * bands[b][0], bw = bh * im.naturalWidth / im.naturalHeight, step = bw * 0.62;
      var off = ((-camX * bands[b][2] - S.pxs * bands[b][2] * 0.6 + bands[b][3] * bw) % step + step) % step - bw;
      ctx.globalAlpha = bands[b][1];
      for (var x = off; x < W; x += step) ctx.drawImage(SMALL.wall || im, x, horizon - bh * 0.9, bw, bh);
    }
    ctx.globalAlpha = 1;
  }

  function drawHouse(dz, sX, gY, unit, horizon) {
    var im = IMG.house; if (!im.naturalWidth) return;
    var w = HOUSE_W * unit / dz, h = w * im.naturalHeight / im.naturalWidth;
    var x = sX(HOUSE_X, dz), y = gY(dz);
    ctx.drawImage(im, x - w / 2, y - h * 0.874, w, h);   // 画像の下側は雪面で、そのまま足もとの雪へとける
  }

  function drawTrack(it, dz, sX, gY, unit) {            // キタキツネの足あと
    var side = it.n % 2 ? 1 : -1;
    var wx = Math.sin(it.n * 0.42) * 0.34 + side * 0.035;
    var x = sX(wx, dz), y = gY(dz), r = 0.036 * unit / dz, rs = Math.min(0.5, 0.5 * 0.64 / dz);
    var tg = LITE ? 'rgba(150,168,202,.5)' : ctx.createLinearGradient(0, y - r * rs, 0, y + r * rs);          // 逆光のくぼみ：奥の壁はかげ、手前のふちは明るい
    if (!LITE) tg.addColorStop(0, 'rgba(116,138,176,.75)'), tg.addColorStop(0.55, 'rgba(150,170,204,.4)'), tg.addColorStop(1, 'rgba(255,255,255,.5)');
    ctx.globalAlpha = 0.6 * clamp((dz - 0.5) / 1.2, 0, 1) * smooth(16, 9, dz) * Math.exp(-Math.max(0, fogD(dz) - fogNext));
    ctx.fillStyle = tg;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * rs, side * 0.08, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawBirds(ctx, horizon) {
    ctx.strokeStyle = 'rgba(86,98,120,.5)'; ctx.lineCap = 'round';
    var bx = ((S.t * 0.012 + 0.2) % 1.4 - 0.2) * W, by = horizon * 0.3;
    for (var i = 0; i < 5; i++) {
      var x = bx - i * 26 - (i % 2) * 8, y = by + Math.abs(i - 2) * 9 + Math.sin(S.t * 0.7 + i) * 3;
      var f = REDUCE ? 0.3 : Math.sin(S.t * 5.2 + i * 1.3), s = 7;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x - s, y - f * 3.2); ctx.quadraticCurveTo(x - s * 0.4, y - 1.5, x, y); ctx.quadraticCurveTo(x + s * 0.4, y - 1.5, x + s, y - f * 3.2); ctx.stroke();
    }
  }

  function drawSnow(ctx, dt, horizon) {
    var vpx = W / 2, vpy = horizon, rush = clamp(cam.vz * 0.05, -0.6, 2.6);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      if (!REDUCE) {
        f.p += dt * (0.6 + f.d);
        f.y += dt * (0.035 + f.d * 0.11);
        f.x += dt * (0.012 + Math.sin(f.p) * 0.02) * f.d;
        if (rush) { f.x += (f.x - 0.5) * rush * f.d * dt; f.y += (f.y - vpy / H) * rush * f.d * dt; }
        if (f.y > 1.04 || f.x < -0.06 || f.x > 1.06 || f.y < -0.06) {
          if (rush > 0.4 && Math.random() < 0.6) { f.x = 0.5 + (Math.random() - 0.5) * 0.5; f.y = vpy / H + (Math.random() - 0.5) * 0.4; }
          else { f.x = Math.random(); f.y = -0.04; }
        }
      }
      var s = (1.5 + f.d * f.d * 11) * (W < 700 ? 0.8 : 1);
      ctx.globalAlpha = 0.35 + f.d * 0.6;
      ctx.drawImage(flakeImg, f.x * W - s, f.y * H - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- ファーストビューの文字（スクロール連動） ---------- */
  var phases = [].slice.call(document.querySelectorAll('[data-phase]')).map(function (el) {
    var v = el.getAttribute('data-phase').split(',').map(Number); return { el: el, v: v, shown: null };
  });
  var warm = document.querySelector('.hero__warm'), frostEl = document.getElementById('frost'), veil = document.querySelector('.hero__veil'), cue = document.querySelector('.hero__scroll');
  var ovP = -1;
  function fade(el, o) { if (!el) return; el.style.opacity = o.toFixed(3); }
  function updateOverlay(p) {
    if (p === ovP) return; ovP = p;
    phases.forEach(function (ph) {
      var v = ph.v, o = Math.min(smooth(v[0], v[1], p), 1 - smooth(v[2], v[3], p));
      if (v[0] <= 0) o = 1 - smooth(v[2], v[3], p);
      if (v[3] >= 1) o = smooth(v[0], v[1], p);
      fade(ph.el, o);
      ph.el.style.transform = 'translate3d(0,' + ((1 - smooth(v[0], v[1], p)) * 28 - smooth(v[2], v[3], p) * 28).toFixed(1) + 'px,0)';
      var on = o > 0.5; if (on !== ph.shown) { ph.shown = on; ph.el.classList.toggle('is-on', on); }
    });
    fade(warm, smooth(0.915, 0.992, p));
    fade(frostEl, 1 - smooth(0.01, 0.09, p));
    fade(veil, 1 - smooth(0.08, 0.16, p));   // 見出しの下地は見出しと一緒に消す
    fade(cue, 1 - smooth(0.02, 0.08, p));
  }

  /* ---------- 画質の自動調整 ----------
     描画が追いつかない端末では、森の解像度だけを少しずつ下げる（文字やボタンはHTMLなので、ぼけない）。
     下げても速くならないとき（省電力で毎秒30コマに抑えられている端末など）は元に戻して、そこで終わる。 */
  var Q = { k: LITE ? 0.84 : 1, gaps: [], prev: 0, off: false, skip: 30 };
  function setScale(k) {
    Q.k = k; DPR = baseDPR() * k;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR); drawn = '';
  }
  function tune(gap) {
    if (Q.off) return;
    if (gap > 250) { Q.gaps = []; Q.skip = 10; return; }        // 裏のタブから戻ったときなど
    if (Q.skip > 0) { Q.skip--; return; }
    if (Q.gaps.push(gap) < 45) return;
    var avg = Q.gaps.sort(function (a, b) { return a - b; })[22]; Q.gaps = [];   // まんなかの値で見る（一瞬の引っかかりには反応しない）
    if (Q.prev && avg > Q.prev * 0.93) { setScale(Q.k / 0.84); Q.off = true; return; }
    if (avg > 21 && Q.k > 0.62) { Q.prev = avg; setScale(Q.k * 0.84); Q.skip = 10; } else Q.prev = 0;
  }

  /* ---------- 毎フレーム ---------- */
  var last = 0, started = false, odd = false, snowDt = 0, sharp = false, wasMoving = false, restAt = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var gap = now - last, dt = Math.min(0.05, gap / 1000 || 0.016); last = now;
    if (!ready) {
      if (!built) return;
      if (warm.length) { S.ps = warm.shift(); cam.z = camAt(S.ps); cam.x = camXAt(S.ps); cam.vz = 0; draw(0); return; }
      ready = true; readyCbs.forEach(function (f) { f(); });
    }
    if (S.visible && !LITE) tune(gap);
    S.t += dt;
    var p = 1;
    if (hero) { var r = hero.getBoundingClientRect(); p = clamp(-r.top / Math.max(1, r.height - window.innerHeight), 0, 1); }
    S.p = p;
    var rt = Math.min(0.12, gap / 1000 || 0.016);                  // 追いつく速さは、コマ数が落ちても変わらないように実時間で決める
    var k = REDUCE ? 1 : 1 - Math.exp((LITE ? -18 : -9.5) * rt);     // 指のスクロールはもともとなめらかなので、遅れずについていく
    S.ps += (p - S.ps) * k;
    if (Math.abs(p - S.ps) < 0.0002) S.ps = p;
    var kp = 1 - Math.exp(-4.5 * rt);
    S.pxs += (S.px - S.pxs) * kp; S.pys += (S.py - S.pys) * kp;
    S.mood += (S.moodT - S.mood) * (REDUCE ? 1 : 1 - Math.exp(-2.5 * rt));

    var z0 = cam.z;
    if (S.ps < 0.9995) {
      cam.z = camAt(S.ps);
      cam.x = camXAt(S.ps);
    } else {                                   // 家の中に入ったあとは、森をゆっくり流す
      S.wander += dt * (REDUCE ? 0 : 0.22);
      cam.z = LITE ? 82 : 70 + S.wander + (window.pageYOffset / window.innerHeight) * 0.5;
      cam.x = 0;
    }
    cam.vz = Math.abs(cam.z - z0) > 20 ? 0 : (cam.z - z0) / dt;
    updateOverlay(S.ps);
    if (S.visible && !LITE) draw(dt);
    else if (S.visible) {
      if (Math.abs(S.moodT - S.mood) < 0.004) S.mood = S.moodT;
      var now2 = [cam.z.toFixed(4), cam.x.toFixed(4), S.mood.toFixed(3), S.ps >= 0.9995, text ? 1 : 0].join(), moved = now2 !== drawn;
      if (moved) {
        if (sharp) { sharp = false; setScale(Q.k); } else if (wasMoving) tune(gap);
        draw(dt); drawn = now2; restAt = now + 300;
      } else if (Q.k < 1 && !sharp && now > restAt) {                // 動いているあいだ粗くしていた端末では、止まったらくっきり描き直す
        var qk = Q.k; setScale(1); Q.k = qk; sharp = true; draw(0); drawn = now2;
      }
      wasMoving = moved;
      odd = !odd; snowDt += dt;
      if (moved || odd) {                                           // 止まっているあいだの雪は1コマおき
        sctx.clearRect(0, 0, W, H);
        if (S.mood < 0.6 && S.ps < 0.9995) drawBirds(sctx, H * 0.58);
        drawSnow(sctx, snowDt, H * 0.58); snowDt = 0;
      }
    }
    if (!started) { started = true; document.documentElement.classList.add('forest-ready'); }
  }

  /* ---------- 公開インターフェース ---------- */
  window.Forest = {
    onReady: function (f) { if (ready) f(); else readyCbs.push(f); },
    setMood: function (m) { S.moodT = m; },
    snapMood: function (m) { if (LITE && !S.visible) S.mood = S.moodT = m; },   // 見えていないあいだに時間帯を切りかえておく（見えてから塗り直し続けない）
    setVisible: function (v) { S.visible = v; },
    get progress() { return S.ps; },
    get sculpture() { return text ? { edges: text.edges.length, twoRows: text.two, webgl: text.gl, photo: !!text.photo, ground: !!(window.Ground && window.Ground.ok) } : null; }
  };

  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch') return; if (window.innerWidth < 768) { S.px = 0; S.py = 0; return; }   /* スマホ幅ではマウスで視点を揺らさない（文字と家を中央に保つ） */ S.px = e.clientX / window.innerWidth * 2 - 1; S.py = e.clientY / window.innerHeight * 2 - 1; }, { passive: true });
  resize();
  requestAnimationFrame(frame);
})();
