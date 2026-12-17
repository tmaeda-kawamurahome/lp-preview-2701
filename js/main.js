/* カワムラホーム hit久留米住宅展示場 LP：画面の仕掛けと予約フォーム */
(function () {
  'use strict';

  /* ===== 設定（公開前に確認・変更する箇所） ===== */
  var CONFIG = {
    // フォーム送信先URL（POST / FormData）。空のままだと送信されず、案内メッセージを表示します。
    FORM_ENDPOINT: '',
    // 個人情報の取り扱いページのURL
    PRIVACY_URL: '',
    // 予約受付の開始日・終了日（YYYY-MM-DD）
    OPEN_DATE: '2027-01-16',
    LAST_DATE: '2027-03-31',
    // 予約不可の曜日（0=日 … 6=土）。hit久留米住宅展示場の定休日＝水曜
    CLOSED_WEEKDAYS: [3],
    // 選択できる来場時間
    TIME_SLOTS: ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00']
  };

  var $ = function (id) { return document.getElementById(id); };
  var $$ = function (sel, root) { return [].slice.call((root || document).querySelectorAll(sel)); };
  var root = document.documentElement;
  var REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FINE = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  var parseDate = function (s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };

  /* =====================================================
     1. 霜のついたガラス（ファーストビュー）
     ===================================================== */
  var frost = $('frost'), fctx = frost && frost.getContext ? frost.getContext('2d') : null;
  var stage = document.querySelector('.hero__stage');
  var FW = 0, FH = 0, melt = { on: false, t: 0, last: 0 }, lastPt = null;

  function buildFrost() {
    if (!fctx) return;
    FW = frost.width = stage.clientWidth; FH = frost.height = stage.clientHeight;
    fctx.globalCompositeOperation = 'source-over';
    fctx.fillStyle = 'rgba(234,241,249,.94)'; fctx.fillRect(0, 0, FW, FH);
    // 霜の結晶（シダ状）
    var n = Math.round(FW * FH / 2600);
    fctx.lineWidth = 0.8; fctx.lineCap = 'round';
    for (var i = 0; i < n; i++) {
      var x = Math.random() * FW, y = Math.random() * FH, a = Math.random() * 6.283, len = 16 + Math.random() * 70;
      var dx = Math.cos(a), dy = Math.sin(a);
      fctx.strokeStyle = 'rgba(255,255,255,' + (0.35 + Math.random() * 0.5) + ')';
      fctx.beginPath(); fctx.moveTo(x, y); fctx.lineTo(x + dx * len, y + dy * len);
      for (var k = 0.2; k < 1; k += 0.2) {
        var bx = x + dx * len * k, by = y + dy * len * k, bl = len * 0.3 * (1 - k * 0.6);
        for (var s = -1; s <= 1; s += 2) { var ba = a + s * 1.05; fctx.moveTo(bx, by); fctx.lineTo(bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl); }
      }
      fctx.stroke();
    }
    // ガラスらしい透けむら
    fctx.globalCompositeOperation = 'destination-out';
    for (var j = 0; j < n * 2; j++) { fctx.fillStyle = 'rgba(0,0,0,' + Math.random() * 0.16 + ')'; fctx.fillRect(Math.random() * FW, Math.random() * FH, 1 + Math.random() * 2, 1 + Math.random() * 2); }
  }
  function erase(x, y, r, strength) {
    var g = fctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,' + strength + ')'); g.addColorStop(0.55, 'rgba(0,0,0,' + strength * 0.8 + ')'); g.addColorStop(1, 'rgba(0,0,0,0)');
    fctx.globalCompositeOperation = 'destination-out'; fctx.fillStyle = g;
    fctx.beginPath(); fctx.arc(x, y, r, 0, 6.283); fctx.fill();
  }
  function meltStep(now) {
    if (!melt.on) return;
    // 進みは描けたコマの分だけ。裏のタブで開いたときや動きが重いときも、霜を残さず最後までとかす
    melt.t += melt.last ? clamp(now - melt.last, 0, 60) : 0; melt.last = now;
    var t = clamp(melt.t / 3200, 0, 1), e = 1 - Math.pow(1 - t, 3);
    var R = e * Math.sqrt(FW * FW + FH * FH) * 0.47, cx = FW * 0.5, cy = FH * 0.52;
    erase(cx, cy, R, 0.22);
    for (var i = 0; i < 5; i++) { var a = Math.random() * 6.283, d = R * (0.75 + Math.random() * 0.3); erase(cx + Math.cos(a) * d * 1.25, cy + Math.sin(a) * d * 0.8, 40 + Math.random() * 110, 0.5); }
    if (t < 1) requestAnimationFrame(meltStep);
    else melt.on = false;
  }
  function wipe(e) {
    if (!fctx || +frost.style.opacity === 0) return;
    var r = frost.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    var rad = e.pointerType === 'touch' ? 60 : 84;
    if (lastPt) { var dx = x - lastPt.x, dy = y - lastPt.y, steps = Math.min(20, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 18)); for (var i = 1; i <= steps; i++) erase(lastPt.x + dx * i / steps, lastPt.y + dy * i / steps, rad, 0.6); }
    else erase(x, y, rad, 0.6);
    lastPt = { x: x, y: y };
  }
  if (fctx) {
    buildFrost();
    stage.addEventListener('pointermove', wipe, { passive: true });
    stage.addEventListener('pointerleave', function () { lastPt = null; });
    stage.addEventListener('pointerup', function () { lastPt = null; });
    var rw = window.innerWidth;
    window.addEventListener('resize', function () { if (window.innerWidth !== rw) { rw = window.innerWidth; buildFrost(); fctx.clearRect(0, 0, FW, FH); } });
  }

  /* ----- 読み込み完了 → 霜がとけて森があらわれる ----- */
  var opened = false;
  function open() {
    if (opened) return; opened = true;
    root.classList.add('is-ready');
    var bar = document.querySelector('.sp-bar'); if (bar) bar.classList.add('is-on');   // スマホの予約バーは最初から出しておく
    if (!fctx) return;
    if (REDUCE || window.pageYOffset > 40) { fctx.clearRect(0, 0, FW, FH); return; }
    setTimeout(function () { melt.on = true; requestAnimationFrame(meltStep); }, 500);
  }
  var loaded = new Promise(function (r) { if (document.readyState === 'complete') r(); else window.addEventListener('load', r); });
  var forestReady = new Promise(function (r) { if (window.Forest) window.Forest.onReady(r); else r(); });
  Promise.all([loaded, forestReady]).then(function () { setTimeout(open, 80); });
  setTimeout(open, 3500);

  /* ----- オープンまでのカウントダウン ----- */
  var cd = $('countdown');
  if (cd) {
    var openDay = parseDate(cd.dataset.open), today = new Date(); today.setHours(0, 0, 0, 0);
    var days = Math.round((openDay - today) / 86400000);
    if (days > 0) cd.innerHTML = 'グランドオープンまで あと<b>' + days + '</b>日';
    else if (today <= parseDate('2027-01-31')) cd.textContent = 'オープンイベント開催中（1月31日まで）';
    else cd.textContent = 'モデルハウス公開中';
  }

  /* =====================================================
     2. スクロールに合わせた出現・数字のカウントアップ
     ===================================================== */
  function countUp(el) {
    var to = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), t0 = performance.now();
    if (REDUCE) return;
    (function tick(now) { var t = clamp((now - t0) / 1600, 0, 1), e = 1 - Math.pow(1 - t, 4); el.textContent = (to * e).toFixed(dec); if (t < 1) requestAnimationFrame(tick); })(t0);
  }
  var seen = null, roomCover = false;      // roomCover：「家の中」の写真が画面を覆っていて、後ろの森が見えないとき
  function updateForest() { if (seen && window.Forest) window.Forest.setVisible(seen.size > 0 && !roomCover); }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add('is-in'); io.unobserve(en.target);
        $$('[data-count]', en.target).forEach(countUp);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    $$('[data-reveal], .tracks').forEach(function (el) { io.observe(el); });

    // 森が見えている区間だけ描画する
    seen = new Set();
    var fo = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { seen.add(en.target); if (window.Forest && en.target.dataset.mood !== undefined) window.Forest.snapMood(+en.target.dataset.mood); } else seen.delete(en.target); });
      updateForest();
    });
    $$('[data-forest]').forEach(function (el) { fo.observe(el); });
  } else {
    $$('[data-reveal], .tracks').forEach(function (el) { el.classList.add('is-in'); });
  }

  /* =====================================================
     3. 時間帯・ヘッダー
     ===================================================== */
  var sections = $$('main > section'), header = document.querySelector('.site-header');
  var heroEl = $('hero');
  var ticking = false, curSec = null;
  function onScroll() {
    ticking = false;
    var y = window.pageYOffset, vh = window.innerHeight, mid = vh * 0.5, cur = sections[0];
    for (var i = 0; i < sections.length; i++) { var r = sections[i].getBoundingClientRect(); if (r.top <= mid && r.bottom > mid) { cur = sections[i]; break; } }
    if (cur !== curSec) {
      curSec = cur;
      if (cur.dataset.mood !== undefined && window.Forest) window.Forest.setMood(+cur.dataset.mood);
    }
    var heroEnd = heroEl ? heroEl.offsetHeight - vh : 0;
    if (header) header.classList.toggle('is-solid', y > heroEnd - 4);
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  /* =====================================================
     3.5 家の中：同じ部屋のまま、スクロールで 冬の朝 → 夏の昼 → 夜
     ===================================================== */
  (function () {
    var sec = $('inside'), room = $('room'), scene = $('room-scene'); if (!room) return;
    var one = function (s) { return room.querySelector(s); }, bit = function (n) { return one('[data-room="' + n + '"]'); };
    var smooth = function (a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    var show = function (el, v) { v = v < 0.004 ? 0 : v > 0.996 ? 1 : v; if (el._o === v) return; el._o = v; el.style.opacity = v; el.style.visibility = v ? '' : 'hidden'; };
    var keep = function (el, v) { v = v < 0.004 ? 0.004 : v > 0.996 ? 1 : v; if (el._o !== v) { el._o = v; el.style.opacity = v; } };   // 写真は消さずに、見えない濃さで描いたままにする
    var noon = $$('.room__pic--noon', room), night = $$('.room__pic--night', room);
    var winter = bit('winter'), summer = bit('summer'), line1 = bit('line1'), line2 = bit('line2'), close = bit('night');
    var day = one('.room__day'), sun = one('.room__sun'), shade = one('.room__shade');
    var clock = $$('.room__clock span', room), bars = $$('.room__clock i', room);
    var snow = one('.room__snow'), steam = one('.room__steam'), sc = snow.getContext('2d'), tc = steam.getContext('2d');
    var TALL = window.matchMedia('(max-aspect-ratio: 4/5)');
    // 窓ガラス3枚の形（写真の幅・高さに対する%）。雪はこの中だけに降らせて、窓枠の手前に出ないようにする
    var PANES = {
      wide: [[[55.9, 33], [64.3, 30.3], [64.3, 67.8], [55.9, 66.1]], [[65, 30], [78.2, 25.7], [78.2, 68.9], [72.1, 67.7], [69.1, 68.7], [65, 67.9]], [[79, 25.4], [96.9, 19.4], [96.8, 72.2], [96, 72.3], [94.8, 73.5], [93.8, 73.5], [84.5, 71.7], [84.5, 70.1], [79, 69]]],
      tall: [[[48.6, 65.3], [58.4, 63.9], [58.3, 83.3], [48.6, 82.4]], [[59.2, 63.7], [74.6, 61.5], [74.6, 83.9], [67.5, 83.2], [63.9, 83.8], [59.2, 83.4]], [[75.5, 61.4], [96.4, 58.2], [96.3, 85.6], [95.3, 85.7], [93.9, 86.3], [92.7, 86.3], [81.9, 85.3], [81.9, 84.5], [75.5, 84]]]
    };
    var SW = 0, SH = 0, TW = 0, TH = 0, flakes = [], puffs = [], clip = null, puff = null;
    function size() {
      SW = snow.width = Math.round(snow.offsetWidth); SH = snow.height = Math.round(snow.offsetHeight);
      TW = steam.width = Math.round(steam.offsetWidth); TH = steam.height = Math.round(steam.offsetHeight);
      var W = scene.offsetWidth, H = scene.offsetHeight, x0 = snow.offsetLeft, y0 = snow.offsetTop;
      clip = new Path2D();
      PANES[TALL.matches ? 'tall' : 'wide'].forEach(function (p) { p.forEach(function (q, i) { clip[i ? 'lineTo' : 'moveTo'](q[0] / 100 * W - x0, q[1] / 100 * H - y0); }); clip.closePath(); });
      flakes = []; for (var i = 0, n = Math.round(clamp(SW * SH / 2600, 40, 120)); i < n; i++) { var d = Math.random(); flakes.push({ x: Math.random() * SW, y: Math.random() * SH, r: 0.6 + d * d * 1.9, v: 12 + d * 26, s: Math.random() * 6.28, a: 0.45 + d * 0.5 }); }
      puffs = []; for (var k = 0; k < 26; k++) puffs.push({ t: k / 26, s: Math.random() * 6.28, w: 0.6 + Math.random() * 0.8 });
      puff = document.createElement('canvas'); puff.width = puff.height = 64; var g = puff.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,.5)'); gr.addColorStop(0.5, 'rgba(255,255,255,.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    }
    function drawSnow(dt, t) {
      sc.clearRect(0, 0, SW, SH); sc.save(); sc.clip(clip); sc.fillStyle = '#fff';
      flakes.forEach(function (f) {
        f.y += f.v * dt; f.x += Math.sin(t * 0.6 + f.s) * 7 * dt; if (f.y > SH + 4) { f.y = -4; f.x = Math.random() * SW; }
        sc.globalAlpha = f.a; sc.beginPath(); sc.arc(f.x, f.y, f.r, 0, 6.283); sc.fill();
      });
      sc.restore();
    }
    function drawSteam(dt, t) {
      tc.clearRect(0, 0, TW, TH);
      puffs.forEach(function (p) {
        p.t += dt * 0.16; if (p.t > 1) { p.t -= 1; p.s = Math.random() * 6.28; }
        var y = TH * (0.97 - p.t * 0.9), r = TW * (0.07 + p.t * 0.17) * p.w;
        var x = TW * 0.5 + Math.sin(p.t * 5 + t * 0.5) * TW * 0.1 * p.t + Math.sin(p.s + p.t * 3) * TW * 0.07;
        tc.globalAlpha = Math.sin(Math.min(1, p.t * 5) * 1.571) * Math.pow(1 - p.t, 1.6) * 0.34; tc.drawImage(puff, x - r, y - r * 1.5, r * 2, r * 3);
      });
    }
    var ps = -1, near = false, running = false, last = 0, time = 0;
    function apply(p) {
      var nW = smooth(0.27, 0.39, p), nR = smooth(0.32, 0.45, p), kW = smooth(0.62, 0.74, p), kR = smooth(0.66, 0.8, p);
      keep(scene, smooth(0, 0.085, p));
      keep(noon[0], nR === 1 ? 0 : nW); keep(noon[1], kR === 1 ? 0 : nR); keep(night[0], kR === 1 ? 0 : kW); keep(night[1], kR);
      show(sun, 1 - nW); show(snow, 1 - nW); show(steam, 1 - nR);   // 湯気は、カップのある朝だけ
      show(shade, smooth(0.03, 0.1, p) * (1 - 0.15 * nR));
      show(day, smooth(0.04, 0.12, p) * (1 - smooth(0.61, 0.68, p)));
      show(winter, 1 - smooth(0.27, 0.33, p)); show(summer, smooth(0.34, 0.41, p)); show(line2, smooth(0.38, 0.46, p));
      var c = smooth(0.74, 0.83, p); show(close, c);
      // 視点は最後まで動かさない（寄り・横移動は入れない）。変わるのは窓の外・光・人だけ
      if (!REDUCE) {
        line2.style.transform = 'translateY(' + ((1 - smooth(0.38, 0.46, p)) * 18).toFixed(1) + 'px)';
      }
      var now = p < 0.36 ? 0 : p < 0.7 ? 1 : 2;
      clock.forEach(function (s, i) { s.classList.toggle('is-on', i === now); });
      if (bars[0]) { bars[0].style.setProperty('--t', smooth(0.04, 0.4, p).toFixed(3)); bars[1].style.setProperty('--t', smooth(0.45, 0.76, p).toFixed(3)); }
    }
    function tick(now) {
      if (!near) { running = false; last = 0; return; }
      requestAnimationFrame(tick);
      var dt = last ? Math.min(0.12, (now - last) / 1000) : 0.016; last = now; time += dt;
      var r = sec.getBoundingClientRect(), p = clamp(-r.top / Math.max(1, r.height - room.offsetHeight), 0, 1);
      // ヒーローの最後（あたたかい色で満ちる）と同じ色を重ねてから、部屋を出す
      var enter = r.top > 1 ? 0 : window.Forest ? smooth(0.93, 0.992, window.Forest.progress) : 1;
      keep(room, enter); room.classList.toggle('is-on', enter > 0.5);
      var cover = enter > 0.996 && r.bottom >= window.innerHeight - 1; if (cover !== roomCover) { roomCover = cover; updateForest(); }
      if (ps < 0 || REDUCE) ps = p; else { ps += (p - ps) * (1 - Math.exp((FINE ? -9.5 : -18) * dt)); if (Math.abs(p - ps) < 0.0002) ps = p; }
      apply(ps);
      if (REDUCE || !enter) return;
      if (snow._o) drawSnow(Math.min(dt, 0.05), time);
      if (steam._o) drawSteam(Math.min(dt, 0.05), time);
    }
    var watch = function (v) { near = v; if (!v && roomCover) { roomCover = false; updateForest(); } if (v && !running) { running = true; requestAnimationFrame(tick); } };
    size(); window.addEventListener('resize', size);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { watch(e[e.length - 1].isIntersecting); }).observe(sec); else watch(true);
    // 写真は先に読み込んで展開しておく（部屋に入った瞬間に引っかからないように）
    window.addEventListener('load', function () { setTimeout(function () { $$('.room__pic img', room).forEach(function (im) { im.loading = 'eager'; if (im.decode) im.decode().catch(function () {}); }); }, 1500); });
  })();

  /* =====================================================
     4. 小さな仕掛け
     ===================================================== */
  /* エゾリス：近づくと逃げて、しばらくすると戻ってくる */
  $$('.squirrel').forEach(function (sq) {
    var flee = function () { if (sq.classList.contains('is-away')) return; sq.classList.add('is-away'); setTimeout(function () { sq.classList.remove('is-away'); }, 3800); };
    sq.addEventListener('pointerenter', flee); sq.addEventListener('click', flee);
  });

  /* 足あと */
  var PRINT = '<svg viewBox="0 0 26 30"><ellipse cx="13" cy="21" rx="7" ry="6.5"/><ellipse cx="4.6" cy="11.5" rx="3" ry="4"/><ellipse cx="10.6" cy="6" rx="3" ry="4.3"/><ellipse cx="17.6" cy="6.6" rx="3" ry="4.3"/><ellipse cx="22.6" cy="13" rx="2.8" ry="3.8"/></svg>';
  $$('.tracks').forEach(function (box) {
    var n = +box.dataset.tracks || 10, html = '';
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1), x = 42 + Math.sin(t * 5) * 22 + (i % 2 ? 11 : -11), y = (1 - t) * 420;
      var ang = Math.cos(t * 5) * 22 + (i % 2 ? 8 : -8);
      html += PRINT.replace('<svg', '<svg style="left:' + x.toFixed(0) + 'px;top:' + y.toFixed(0) + 'px;transform:rotate(' + ang.toFixed(0) + 'deg);--n:' + i + '"');
    }
    box.innerHTML = html;
  });

  /* 夕暮れのイベント会場の電飾 */
  var lights = $('lights');
  function buildLights() {
    if (!lights) return;
    var w = lights.clientWidth, h = lights.clientHeight, swags = w < 700 ? 2 : 4, seg = w / swags, d = '', bulbs = '', n = 0;
    for (var s = 0; s < swags; s++) {
      var x0 = s * seg, x1 = x0 + seg, sag = h * (0.55 + (s % 2) * 0.25);
      d += 'M' + x0 + ',6 Q' + (x0 + seg / 2) + ',' + (sag * 2 - 6) + ' ' + x1 + ',6 ';
      var count = Math.max(4, Math.round(seg / 62));
      for (var i = 1; i < count; i++) {
        var t = i / count, mt = 1 - t;
        var bx = mt * mt * x0 + 2 * mt * t * (x0 + seg / 2) + t * t * x1, by = mt * mt * 6 + 2 * mt * t * (sag * 2 - 6) + t * t * 6;
        bulbs += '<circle cx="' + bx.toFixed(1) + '" cy="' + (by + 6).toFixed(1) + '" r="4.2" style="--n:' + (n++) + '"/>';
      }
    }
    lights.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><path d="' + d + '"/>' + bulbs + '</svg>';
  }
  buildLights();
  var lw = window.innerWidth;
  window.addEventListener('resize', function () { if (window.innerWidth !== lw) { lw = window.innerWidth; buildLights(); } });

  /* カードの傾き */
  if (FINE && !REDUCE) {
    $$('[data-tilt]').forEach(function (el) {
      el.addEventListener('pointerenter', function () { el.classList.add('is-tilting'); });
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty('--ty', (px * 12).toFixed(2) + 'deg'); el.style.setProperty('--tx', (-py * 10).toFixed(2) + 'deg');
      });
      el.addEventListener('pointerleave', function () { el.style.setProperty('--ty', '0deg'); el.style.setProperty('--tx', '0deg'); });
    });

    /* 予約ボタンが少しだけカーソルに寄ってくる */
    $$('[data-magnet]').forEach(function (el) {
      el.style.transition += ', transform .5s cubic-bezier(.2,.7,.2,1)';
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        el.style.transform = 'translate(' + ((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1) + 'px,' + ((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1) + 'px)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  }

  /* 特典チケット：カーソルで傾き、光が走る */
  var ticket = $('ticket');
  if (ticket && !REDUCE) {
    var tHover = false, tSeen = !('IntersectionObserver' in window);
    if (!tSeen) new IntersectionObserver(function (e) { tSeen = e[e.length - 1].isIntersecting; }).observe(ticket.parentNode);   // 見えているときだけ計算する
    window.addEventListener('pointermove', function (e) {
      var r = ticket.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      var px = clamp((e.clientX - (r.left + r.width / 2)) / window.innerWidth, -0.5, 0.5), py = clamp((e.clientY - (r.top + r.height / 2)) / window.innerHeight, -0.5, 0.5);
      tHover = true;
      ticket.style.setProperty('--ry', (px * 34).toFixed(2) + 'deg'); ticket.style.setProperty('--rx', (-py * 26).toFixed(2) + 'deg');
      ticket.style.setProperty('--sx', (px * 120).toFixed(1) + '%');
    }, { passive: true });
    window.addEventListener('scroll', function () {       // タッチ端末ではスクロールで光らせる
      if (tHover || !tSeen) return;
      var r = ticket.getBoundingClientRect(), t = clamp(1 - (r.top + r.height / 2) / window.innerHeight, 0, 1);
      ticket.style.setProperty('--sx', ((t - 0.5) * 140).toFixed(1) + '%'); ticket.style.setProperty('--ry', ((t - 0.5) * -26).toFixed(2) + 'deg');
    }, { passive: true });
  }

  /* ライトコート：スクロールで図面が傾いて壁が立ち、2つのライトコートから光が入り、部屋の写真が広がる */
  (function () {
    var lc = $('lc'), plan = $('lcPlan'); if (!lc || !plan || REDUCE) return;
    var stick = lc.querySelector('.lc__stick'), slides = $$('.lc__slide', lc), spots = $$('.lc__spot', lc), says = $$('.lc__say span', lc);
    // 壁（チラシの間取り図を幅2576pxで見たときの座標。x1,y1,x2,y2,種類）
    var W = [[132,20,132,830,'ext'],[345,60,755,60,'ext'],[755,60,755,135,'ext'],[755,135,975,135,'glass'],[975,100,975,135],[975,100,1195,100],[1195,100,1195,900,'v'],[425,900,1195,900],
      [428,645,428,668,'v'],[428,668,428,752,'glass'],[428,752,428,900,'v'],[135,645,145,645,'ext'],[145,645,268,645,'glass'],[268,645,428,645,'ext'],[280,430,280,645,'v'],[280,430,375,430],[375,320,375,540,'v'],[375,540,428,540],[428,320,428,540,'v'],[315,318,428,318],[315,207,428,207],[315,207,315,318,'v'],[428,207,428,318,'v'],
      [135,318,315,318,'low'],[428,318,755,318,'glass'],[755,135,755,318,'glass'],[570,755,755,755],[755,650,755,755,'v'],
      [1045,352,1195,352],[1045,352,1045,900,'v'],[1045,497,1195,497],[1045,645,1195,645],[843,572,930,572,'low'],[843,572,843,648,'low'],[843,648,930,648,'low'],[900,745,1045,745],[900,720,900,900,'v'],[842,720,900,720],[842,720,842,758,'v'],[842,758,900,758],[375,487,428,487],[1007,390,1045,390],[1007,390,1007,468,'v'],[1007,468,1045,468],[1155,497,1155,550,'v'],[1155,550,1195,550],[608,828,755,828],[608,828,608,900,'v'],[755,828,755,900,'v']];
    var html = '';
    W.forEach(function (w) {
      var dx = w[2] - w[0], dy = w[3] - w[1];
      html += '<i class="lc__w' + (w[4] ? ' lc__w--' + w[4] : '') + '" style="left:' + (w[0] - 100) + 'px;top:' + w[1] + 'px;width:' + Math.sqrt(dx * dx + dy * dy).toFixed(0) + 'px;transform:rotate(' + (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + 'deg) rotateX(90deg) scaleY(var(--h))"></i>';
    });
    plan.insertAdjacentHTML('beforeend', html);
    lc.classList.add('is-live');
    $$('img', lc).forEach(function (im) { im.loading = 'eager'; });
    var seg = function (p, a, b) { return clamp((p - a) / (b - a), 0, 1); }, ease = function (t) { return t * t * (3 - 2 * t); };
    var START = [0.56, 0.7, 0.84], last = -1, say = -1, tick = false;
    function update() {
      tick = false;
      var r = lc.getBoundingClientRect(), vh = window.innerHeight; if (r.bottom < -300 || r.top > vh + 300) return;
      var p = clamp(-r.top / (r.height - vh), 0, 1); if (Math.abs(p - last) < 0.0004) return; last = p;
      var t = ease(seg(p, 0.07, 0.28)), sun = ease(seg(p, 0.32, 0.5)), dim = ease(seg(p, 0.27, 0.36));
      var st = plan.style;
      st.setProperty('--rx', (t * 56).toFixed(2) + 'deg'); st.setProperty('--rz', (t * -24).toFixed(2) + 'deg');
      st.setProperty('--h', ease(seg(p, 0.13, 0.3)).toFixed(3)); st.setProperty('--sun', sun.toFixed(3));
      lc.style.setProperty('--dim', dim.toFixed(3));
      var s = p < 0.1 ? 0 : p < 0.29 ? 1 : 2;
      if (s !== say) { say = s; says.forEach(function (el, i) { el.classList.toggle('is-on', i === s); }); }
      lc.classList.toggle('is-dark', dim > 0.5);
      var sr = stick.getBoundingClientRect();
      slides.forEach(function (sl, i) {
        var q = seg(p, START[i], START[i] + 0.085), on = q > 0;
        if (on !== sl._on) { sl._on = on; sl.classList.toggle('is-on', on); }
        if (!on) return;
        if (q < 1 || !sl._full) {
          var b = spots[i].getBoundingClientRect();
          sl.style.setProperty('--cx', (b.left + b.width / 2 - sr.left).toFixed(0) + 'px'); sl.style.setProperty('--cy', (b.top + b.height / 2 - sr.top).toFixed(0) + 'px');
          sl.style.setProperty('--r', q >= 1 ? '200vmax' : (q * q * Math.max(sr.width, sr.height) * 1.25).toFixed(0) + 'px');
        }
        sl._full = q >= 1;
      });
    }
    function size() {
      var w = stick.clientWidth, h = stick.clientHeight;
      plan.style.setProperty('--s', Math.min(w * 0.9 / 1130, h * 0.68 / 960).toFixed(4)); last = -1; update();
    }
    spots.forEach(function (b, i) { b.addEventListener('click', function () { var r = lc.getBoundingClientRect(); window.scrollTo({ top: window.pageYOffset + r.top + (START[i] + 0.1) * (r.height - window.innerHeight), behavior: 'smooth' }); }); });
    window.addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener('resize', size); size();
  })();

  /* =====================================================
     5. 来場予約フォーム
     ===================================================== */
  var form = $('reserve-form'); if (!form) return;
  var dateSel = $('f-date'), timeSel = $('f-time');
  (function buildDates() {
    var start = parseDate(CONFIG.OPEN_DATE), end = parseDate(CONFIG.LAST_DATE);
    var tomorrow = new Date(); tomorrow.setHours(0, 0, 0, 0); tomorrow.setDate(tomorrow.getDate() + 1);
    if (tomorrow > start) start = tomorrow;
    for (var d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      if (CONFIG.CLOSED_WEEKDAYS.indexOf(d.getDay()) !== -1) continue;
      var o = document.createElement('option');
      o.value = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      o.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WEEK[d.getDay()] + '）';
      dateSel.appendChild(o);
    }
    CONFIG.TIME_SLOTS.forEach(function (t) { var o = document.createElement('option'); o.value = t; o.textContent = t + '〜'; timeSel.appendChild(o); });
  })();
  if (CONFIG.PRIVACY_URL) $('privacy-link').href = CONFIG.PRIVACY_URL;

  var rules = [
    { el: 'f-name', err: 'e-name', test: function (v) { return v.trim() ? '' : 'お名前を入力してください。'; } },
    { el: 'f-email', err: 'e-email', test: function (v) {
      if (!v.trim()) return 'メールアドレスを入力してください。';
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '' : 'メールアドレスの形式をご確認ください（例：sample@example.com）。';
    } },
    { el: 'f-tel', err: 'e-tel', test: function (v) {
      var n = v.replace(/[^\d０-９]/g, '');
      if (!n) return '電話番号を入力してください。';
      return n.length >= 10 && n.length <= 11 ? '' : '電話番号は10〜11桁の数字で入力してください。';
    } }
  ];
  function setError(input, errEl, msg) { errEl.textContent = msg; input.classList.toggle('is-invalid', !!msg); input.setAttribute('aria-invalid', msg ? 'true' : 'false'); }
  function validate() {
    var first = null;
    rules.forEach(function (r) { var input = $(r.el), msg = r.test(input.value); setError(input, $(r.err), msg); if (msg && !first) first = input; });
    var dMsg = !dateSel.value ? '来場希望日を選択してください。' : (!timeSel.value ? '来場希望時間を選択してください。' : '');
    $('e-date').textContent = dMsg;
    dateSel.classList.toggle('is-invalid', !dateSel.value); timeSel.classList.toggle('is-invalid', !timeSel.value);
    if (dMsg && !first) first = dateSel.value ? timeSel : dateSel;
    var agree = $('f-agree');
    $('e-agree').textContent = agree.checked ? '' : '個人情報の取り扱いへの同意が必要です。';
    if (!agree.checked && !first) first = agree;
    if (first) first.focus();
    return !first;
  }
  rules.forEach(function (r) { $(r.el).addEventListener('blur', function () { setError(this, $(r.err), r.test(this.value)); }); });

  var views = { input: $('form-input'), confirm: $('form-confirm'), done: $('form-done') };
  function show(name, step) {
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== name; });
    $$('.steps li').forEach(function (li) { var n = +li.dataset.step; li.classList.toggle('is-current', n === step); li.classList.toggle('is-done', n < step); });
    document.querySelector('.reserve__card').scrollIntoView({ block: 'start' });
  }
  function collect() {
    var topics = $$('input[name="topics"]:checked', form).map(function (c) { return c.value; });
    var land = form.querySelector('input[name="land"]:checked');
    return [
      ['お名前', $('f-name').value.trim()],
      ['メールアドレス', $('f-email').value.trim()],
      ['電話番号', $('f-tel').value.trim()],
      ['来場希望日時', dateSel.options[dateSel.selectedIndex].text + ' ' + timeSel.value + '〜'],
      ['ご来場人数', '大人 ' + $('f-adults').value + '名 ／ お子さま ' + $('f-kids').value + '名'],
      ['土地の有無', land ? land.value : '未選択'],
      ['相談したいこと', topics.length ? topics.join('、') : '未選択'],
      ['その他ご要望', $('f-message').value.trim() || 'なし']
    ];
  }
  $('to-confirm').addEventListener('click', function () {
    if (!validate()) return;
    var list = $('confirm-list'); list.textContent = '';
    collect().forEach(function (row) { var div = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = row[0]; dd.textContent = row[1]; div.appendChild(dt); div.appendChild(dd); list.appendChild(div); });
    $('form-status').textContent = '';
    show('confirm', 2);
    $('confirm-heading').focus({ preventScroll: true });
  });
  $('back-input').addEventListener('click', function () { show('input', 1); });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (views.confirm.hidden) return;
    var status = $('form-status'), btn = $('submit-btn');
    if ($('f-website').value) return;   // 迷惑送信対策
    if (!CONFIG.FORM_ENDPOINT) {
      status.textContent = '【確認用】送信先（FORM_ENDPOINT）が未設定のため、この予約はまだ送信されていません。js/main.js で送信先を設定してください。';
      return;
    }
    btn.disabled = true; btn.textContent = '送信中…'; status.textContent = '';
    fetch(CONFIG.FORM_ENDPOINT, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'reserve_complete', reserve_place: 'hit_kurume' });
        show('done', 3);
        $('done-heading').focus({ preventScroll: true });
      })
      .catch(function () { status.textContent = '送信できませんでした。通信環境をご確認のうえ、もう一度お試しください。お急ぎの場合はお電話（0942-48-3955）でも承ります。'; })
      .then(function () { btn.disabled = false; btn.textContent = 'この内容で予約する'; });
  });
})();

// 鉛筆スケッチ：画面に入ると、鉛筆が家の線を順に描き、陰影を塗り、最後に写真の色がついて完成する
(function () {
  var root = document.getElementById('sketch'); if (!root) return;
  var stage = root.querySelector('.sketch__stage'), hatch = root.querySelector('.sketch__hatch');
  var paths = [].slice.call(root.querySelectorAll('.sketch__strokes path')), again = root.querySelector('.sketch__again');
  if (!stage || !hatch || !paths.length || !('IntersectionObserver' in window) || !hatch.getTotalLength) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // 陰影を塗るジグザグ（左下から右上へ、斜めに往復）
  var d = '', up = true;
  for (var x = 20; x <= 900; x += 58) { d += (d ? ' L' : 'M') + (up ? x + ',520 L' + (x + 150) + ',80' : (x + 150) + ',80 L' + x + ',520'); up = !up; }
  hatch.setAttribute('d', d);
  var all = paths.concat([hatch]), lens = all.map(function (p) { return p.getTotalLength(); });
  var T_LINES = 1900, T_HATCH = 900, T_COLOR = 900;
  var sum = 0; for (var i = 0; i < paths.length; i++) sum += lens[i] + 60;
  var starts = [], acc = 0;
  for (i = 0; i < paths.length; i++) { starts.push(acc / sum * T_LINES); acc += lens[i] + 60; }
  function reset() {
    all.forEach(function (p, k) { p.style.strokeDasharray = lens[k] + ' ' + (lens[k] + 10); p.style.strokeDashoffset = lens[k]; });
    stage.style.setProperty('--photo', 0); stage.style.setProperty('--pencil', 1); 
  }
  var raf = 0;
  function play() {
    cancelAnimationFrame(raf); reset(); if (again) again.hidden = true;
    var t0 = performance.now();
    (function tick(now) {
      var t = now - t0;
      if (t < T_LINES) {
        for (var k = 0; k < paths.length; k++) {
          var dur = (lens[k] + 60) / sum * T_LINES, u = Math.max(0, Math.min(1, (t - starts[k]) / dur));
          paths[k].style.strokeDashoffset = lens[k] * (1 - u);
        }
      } else if (t < T_LINES + T_HATCH) {
        paths.forEach(function (p) { p.style.strokeDashoffset = 0; p.style.strokeWidth = 900; });
        var h = (t - T_LINES) / T_HATCH, n = all.length - 1;
        hatch.style.strokeDashoffset = lens[n] * (1 - h);
      } else {
        hatch.style.strokeDashoffset = 0;
        var c = Math.min(1, (t - T_LINES - T_HATCH) / T_COLOR); c = c * c * (3 - 2 * c);
        stage.style.setProperty('--photo', c); stage.style.setProperty('--pencil', 1 - c * .92);
        if (c >= 1) { stage.style.setProperty('--pencil', 0); if (again) again.hidden = false; return; }
      }
      raf = requestAnimationFrame(tick);
    })(t0);
  }
  root.classList.add('is-live'); reset();
  paths.forEach(function (p) { p.dataset.w = p.getAttribute('stroke-width') || ''; });
  var first = play;
  play = function () { paths.forEach(function (p) { p.style.strokeWidth = ''; }); first(); };
  // 始めるのは「家の絵が画面のまん中あたりまで来て、スクロールが止まったとき」。通りすがりに描き終わってしまわないように
  var inView = false, started = false, idle = 0;
  function arm() { clearTimeout(idle); if (inView && !started) idle = setTimeout(function () { if (!inView || started) return; started = true; window.removeEventListener('scroll', arm); play(); }, 70); }
  new IntersectionObserver(function (es) { inView = es[es.length - 1].isIntersecting; arm(); }, { threshold: .6, rootMargin: '0px 0px -8% 0px' }).observe(stage);
  window.addEventListener('scroll', arm, { passive: true });
  if (again) again.addEventListener('click', play);
})();

/* スマホの予約バー：フォームが画面の半分まで来たら引っこめ、上へ戻ったら出す */
(function () {
  var bar = document.querySelector('.sp-bar'), sec = document.getElementById('reserve');
  if (!bar || !sec || !('IntersectionObserver' in window)) return;
  new IntersectionObserver(function (es) {
    var e = es[es.length - 1];
    bar.classList.toggle('is-form', e.isIntersecting || e.boundingClientRect.top < 0);
  }, { rootMargin: '0px 0px -50% 0px' }).observe(sec);
})();
