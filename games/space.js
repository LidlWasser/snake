/* Space Defender: vertikal scrollender Shooter.
   Fester Spielfeld-Raum von W x H Einheiten, die Logik läuft in festen 1/60-Sekunden-Schritten. */
(function () {
  'use strict';

  var A = window.Arcade;
  if (!A) return;
  // Soundeffekte über die gemeinsame Sound-Engine (Lautstärke wie in Snake)
  function snd(name, arg) { if (A.sfx) A.sfx(name, arg); }

  var W = 360, H = 480;
  var TAU = Math.PI * 2;
  var STEP = 1 / 60;
  var MAX_HP = 5;
  var MAX_BOMBS = 5;

  /* ---------- Daten ---------- */

  var ET = {
    scout:   { hp: 1,  r: 10, pts: 10,   vy: 85 },
    swarm:   { hp: 1,  r: 8,  pts: 10,   vy: 120 },
    zig:     { hp: 2,  r: 11, pts: 25,   vy: 75,  shoot: 2.6 },
    gunner:  { hp: 5,  r: 14, pts: 60,   vy: 100, shoot: 1.8 },
    kami:    { hp: 2,  r: 10, pts: 30,   vy: 120 },
    heavy:   { hp: 16, r: 20, pts: 150,  vy: 38,  shoot: 2.8 },
    rock:    { hp: 5,  r: 22, pts: 20,   vy: 60 },
    rocklet: { hp: 1,  r: 11, pts: 10,   vy: 85 },
    boss:    { hp: 140, r: 36, pts: 1000, vy: 0 }
  };

  var PICK = {
    weapon: { color: '#3ddbc0', name: 'Waffe' },
    shield: { color: '#8ceeff', name: 'Schild' },
    bomb:   { color: '#ffb84d', name: 'Bombe' },
    rapid:  { color: '#ffe566', name: 'Schnellfeuer' },
    heart:  { color: '#ff5d73', name: 'Reparatur' }
  };
  var PICK_BAG = ['weapon', 'weapon', 'weapon', 'shield', 'shield', 'bomb', 'bomb', 'rapid', 'rapid', 'rapid', 'heart'];

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------- Zustand ---------- */

  var S = null;
  var state = 'ready';        // ready | playing | paused | over
  var D = {};
  var cv, ctx, wrap;
  var raf = 0, lastT = 0, acc = 0, active = false;
  var keys = {};
  var drag = null;
  var mouse = null;
  var stars = [];
  var starSpeed = 0.3;
  var C = {};
  var cache = {};

  function newRun() {
    S = {
      t: 0, score: 0, stage: 0, hp: 3, weapon: 1, shield: 0, rapid: 0, bombs: 2,
      inv: 0, x: W / 2, y: H - 70, fire: 0.2, tilt: 0, dead: false, deadT: 0,
      en: [], pb: [], eb: [], pk: [], parts: [], rings: [], texts: [],
      events: [], stageT: 0, stageOn: false, wait: 1.2, bossStage: false,
      banner: 0, bannerTxt: '', boss: null, bossKills: 0, bossDeath: 0, bossX: 0, bossY: 0, bossTier: 1,
      kills: 0, flash: 0, shake: 0
    };
  }

  function initStars() {
    stars = [];
    var layers = [{ n: 28, v: 18, r: 0.8, a: 0.35 }, { n: 20, v: 42, r: 1.1, a: 0.55 }, { n: 12, v: 85, r: 1.5, a: 0.85 }];
    layers.forEach(function (L) {
      for (var i = 0; i < L.n; i++) stars.push({ x: rnd(0, W), y: rnd(0, H), v: L.v * rnd(0.85, 1.15), r: L.r, a: L.a });
    });
  }

  /* ---------- Wellen ---------- */

  function buildStage(s) {
    var ev = [], t = 0.6;
    function add(list, gap) {
      list.forEach(function (e) { e.t += t; ev.push(e); });
      t += gap;
    }
    if (s % 5 === 0) {
      add([{ t: 0, type: 'boss', x: W / 2, tier: s / 5 }], 0);
      return { ev: ev, boss: true };
    }
    var n = Math.min(4 + Math.floor(s / 2), 9);
    var makers = [
      function () { return line('scout', Math.min(3 + Math.floor(s / 2), 7)); }
    ];
    if (s >= 2) {
      makers.push(function () { return vee('swarm', Math.min(5 + Math.floor(s / 2), 9)); });
      makers.push(function () { return chain('zig', Math.min(4 + Math.floor(s / 3), 7), 0.42); });
    }
    if (s >= 3) {
      makers.push(function () { return rocks(Math.min(2 + Math.floor(s / 3), 5)); });
      makers.push(function () { return column('scout', Math.min(4 + Math.floor(s / 3), 7), 0.35); });
    }
    if (s >= 4) {
      makers.push(function () { return gunners(Math.min(1 + Math.floor(s / 4), 3)); });
      makers.push(function () { return sides('swarm', Math.min(6 + Math.floor(s / 2), 10), 0.3); });
    }
    if (s >= 6) {
      makers.push(function () { return kamis(Math.min(2 + Math.floor(s / 4), 5)); });
      makers.push(function () { return heavy(); });
    }
    for (var i = 0; i < n; i++) {
      // zu Beginn immer einfache Muster, später gemischt
      var m = i === 0 && s > 1 ? makers[0] : pick(makers);
      add(m(), Math.max(1.0, rnd(1.7, 2.6) - s * 0.04));
    }
    // Der letzte Gegner einer Gruppe lässt manchmal sicher ein Power-up fallen
    for (var j = 0; j < ev.length; j += 1) {
      if (j % 9 === 8) ev[j].carrier = true;
    }
    return { ev: ev, boss: false };
  }

  function line(type, n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push({ t: 0, type: type, x: W * (i + 1) / (n + 1) });
    return out;
  }
  function column(type, n, gap) {
    var x = rnd(50, W - 50), out = [];
    for (var i = 0; i < n; i++) out.push({ t: i * gap, type: type, x: x });
    return out;
  }
  function vee(type, n) {
    var out = [], cx = rnd(110, W - 110);
    for (var i = 0; i < n; i++) {
      var k = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
      out.push({ t: Math.abs(k) * 0.16, type: type, x: cx + k * 30, vx: 0 });
    }
    return out;
  }
  function chain(type, n, gap) {
    var x = rnd(120, W - 120), out = [];
    for (var i = 0; i < n; i++) out.push({ t: i * gap, type: type, x: x, ph: 0 });
    return out;
  }
  function sides(type, n, gap) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var left = i % 2 === 0;
      out.push({ t: i * gap, type: type, x: left ? 14 : W - 14, y: -10, vx: left ? 55 : -55 });
    }
    return out;
  }
  function rocks(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push({ t: i * 0.7, type: 'rock', x: rnd(40, W - 40), vx: rnd(-22, 22) });
    return out;
  }
  function kamis(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push({ t: i * 0.55, type: 'kami', x: rnd(40, W - 40) });
    return out;
  }
  function gunners(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push({ t: i * 0.9, type: 'gunner', x: W * (i + 1) / (n + 1) + rnd(-20, 20) });
    return out;
  }
  function heavy() {
    return [{ t: 0, type: 'heavy', x: rnd(100, W - 100), carrier: true }];
  }

  function startStage(n) {
    var st = buildStage(n);
    S.stage = n;
    S.events = st.ev;
    S.bossStage = st.boss;
    S.stageT = 0;
    S.stageOn = true;
    S.banner = 2.2;
    S.bannerTxt = st.boss ? 'BOSS' : 'Welle ' + n;
    snd('spStage', st.boss);
  }

  function endStage() {
    S.stageOn = false;
    S.wait = 2.6;
    var bonus = 100 * S.stage;
    S.score += bonus;
    S.banner = 2.2;
    S.bannerTxt = 'Welle ' + S.stage + ' geschafft';
    text(W / 2, H * 0.55, '+' + bonus, '#ffb84d');
    snd('tdWaveDone');
    if (S.bossStage && S.hp < MAX_HP) { S.hp++; text(S.x, S.y - 28, '+1 Leben', '#ff5d73'); }
  }

  /* ---------- Gegner ---------- */

  function bulletSpeed() { return Math.min(220, 130 + 6 * S.stage); }
  function gap(base) { return base * Math.max(0.55, 1 - 0.03 * S.stage); }

  function spawn(o) {
    var d = ET[o.type], s = S.stage, bonus = Math.floor(s / 6);
    var hp = d.hp;
    if (o.type === 'boss') hp = 140 + 90 * (o.tier - 1);
    else if (hp >= 2) hp += o.type === 'heavy' ? bonus * 3 : bonus;
    var e = {
      type: o.type, x: o.x, y: o.y != null ? o.y : -d.r - 6, x0: o.x, vx: o.vx || 0, vy: 0,
      hp: hp, max: hp, r: d.r, t: 0, ph: o.ph || 0, cd: rnd(0.5, 1.2), cd2: 1.2, flash: 0,
      carrier: !!o.carrier, mode: 0, hy: rnd(70, 150), dir: Math.random() < 0.5 ? -1 : 1,
      rot: rnd(0, TAU), vr: rnd(-1.2, 1.2), tier: o.tier || 1, spin: 0, phase: 0, gone: false, dead: false, shape: null
    };
    if (o.type === 'rock' || o.type === 'rocklet') {
      e.shape = [];
      for (var i = 0; i < 9; i++) e.shape.push(rnd(0.78, 1.1));
    }
    if (o.type === 'boss') { e.y = -60; S.boss = e; }
    S.en.push(e);
    return e;
  }

  function ebullet(x, y, ang, sp, r) {
    S.eb.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: r || 4 });
  }
  function aimAt(x, y) { return S.dead ? Math.PI / 2 : Math.atan2(S.y - y, S.x - x); }
  function spread(x, y, n, step, sp) {
    var base = aimAt(x, y);
    for (var i = 0; i < n; i++) ebullet(x, y, base + (i - (n - 1) / 2) * step, sp);
  }
  function ring(x, y, n, sp, off) {
    for (var i = 0; i < n; i++) ebullet(x, y, (off || 0) + i / n * TAU, sp);
  }

  function updateBoss(e, dt) {
    var sp = Math.min(200, 125 + 10 * e.tier);
    if (e.y < 72) { e.y += 70 * dt; return; }
    e.x = W / 2 + Math.sin(e.t * 0.65) * 105;
    e.y = 72 + Math.sin(e.t * 1.3) * 8;
    var ratio = e.hp / e.max;
    e.phase = ratio > 0.66 ? 0 : (ratio > 0.33 ? 1 : 2);
    e.cd -= dt; e.cd2 -= dt;
    if (e.phase === 0) {
      if (e.cd <= 0) { spread(e.x, e.y + 24, 3, 0.26, sp); e.cd = 1.6; }
      if (e.cd2 <= 0) { ebullet(e.x - 30, e.y + 16, aimAt(e.x - 30, e.y + 16), sp); ebullet(e.x + 30, e.y + 16, aimAt(e.x + 30, e.y + 16), sp); e.cd2 = 1.0; }
    } else if (e.phase === 1) {
      if (Math.floor(e.t / 2.5) % 2 === 0 && e.cd <= 0) {
        e.spin += 0.52;
        ebullet(e.x, e.y + 14, e.spin, sp * 0.85);
        ebullet(e.x, e.y + 14, e.spin + Math.PI, sp * 0.85);
        e.cd = 0.13;
      }
      if (e.cd2 <= 0) { spread(e.x, e.y + 24, 3, 0.3, sp); e.cd2 = 2.0; }
    } else {
      if (e.cd <= 0) { spread(e.x, e.y + 24, 5, 0.24, sp); e.cd = 1.3; }
      if (e.cd2 <= 0) { ring(e.x, e.y + 10, 14, sp * 0.8, e.t); e.cd2 = 2.8; }
      e.sum = (e.sum || 0) - dt;
      if (e.sum <= 0) { e.sum = 6; spawn({ type: 'kami', x: e.x - 40 }); spawn({ type: 'kami', x: e.x + 40 }); }
    }
  }

  function updateEnemy(e, dt) {
    e.t += dt;
    if (e.flash > 0) e.flash -= dt;
    var d = ET[e.type], canShoot = e.y > 24 && e.y < H - 110 && !S.dead;
    switch (e.type) {
      case 'scout':
        e.y += d.vy * dt;
        e.x = e.x0 + Math.sin(e.t * 2 + e.ph) * 14;
        break;
      case 'swarm':
        e.y += d.vy * dt;
        e.x += e.vx * dt;
        break;
      case 'zig':
        e.y += d.vy * dt;
        e.x = e.x0 + Math.sin(e.t * 2.2 + e.ph) * 70;
        e.cd -= dt;
        if (e.cd <= 0 && canShoot) { ebullet(e.x, e.y + 8, aimAt(e.x, e.y), bulletSpeed()); e.cd = gap(d.shoot) + rnd(0, 0.7); }
        break;
      case 'gunner':
        if (e.mode === 0) { e.y += 100 * dt; if (e.y >= e.hy) e.mode = 1; }
        else if (e.mode === 1) {
          e.x += e.dir * 55 * dt;
          if (e.x < 30) e.dir = 1;
          if (e.x > W - 30) e.dir = -1;
          if (e.t > 9) e.mode = 2;
          e.cd -= dt;
          if (e.cd <= 0) { spread(e.x, e.y + 14, 3, 0.22, bulletSpeed()); e.cd = gap(d.shoot); }
        } else e.y += 130 * dt;
        break;
      case 'kami':
        if (e.mode === 0) {
          e.y += d.vy * dt;
          if (e.y > 70 + (e.ph % 3) * 20 && !S.dead) {
            var a = aimAt(e.x, e.y);
            e.vx = Math.cos(a) * 250; e.vy = Math.sin(a) * 250; e.mode = 1;
          }
        } else { e.x += e.vx * dt; e.y += e.vy * dt; }
        break;
      case 'heavy':
        e.y += (e.y < 80 ? 55 : d.vy) * dt;
        e.x = e.x0 + Math.sin(e.t * 0.6) * 40;
        e.cd -= dt;
        if (e.cd <= 0 && canShoot) {
          ring(e.x, e.y + 6, 10, bulletSpeed() * 0.8, e.t);
          ebullet(e.x, e.y + 14, aimAt(e.x, e.y), bulletSpeed() * 1.1);
          e.cd = gap(d.shoot);
        }
        break;
      case 'rock':
      case 'rocklet':
        e.y += d.vy * dt;
        e.x += e.vx * dt;
        e.rot += e.vr * dt;
        break;
      case 'boss':
        updateBoss(e, dt);
        break;
    }
    if (e.y > H + 60 || e.x < -70 || e.x > W + 70 || e.y < -140) e.gone = true;
  }

  /* ---------- Effekte ---------- */

  function boom(x, y, n, color, speed) {
    speed = speed || 110;
    for (var i = 0; i < n; i++) {
      var a = rnd(0, TAU), v = speed * rnd(0.25, 1);
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: rnd(1.4, 2.8), r: rnd(1.2, 3.2), color: Math.random() < 0.3 ? '#fff3d6' : color });
    }
  }
  function ringFx(x, y, max, color, v) { S.rings.push({ x: x, y: y, r: 4, max: max, v: v || 260, color: color }); }
  function text(x, y, txt, color) { if (S.texts.length < 12) S.texts.push({ x: x, y: y, txt: txt, color: color, life: 1 }); }

  /* ---------- Spielerinteraktion ---------- */

  function dropPickup(x, y, forced) {
    var type = pick(PICK_BAG);
    if (type === 'heart' && S.hp >= MAX_HP) type = 'weapon';
    S.pk.push({ x: x, y: y, type: type, t: 0 });
  }

  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    S.score += ET[e.type].pts * (e.type === 'boss' ? e.tier : 1);
    S.kills++;
    var col = e.type === 'boss' ? '#ff3df0' : (e.type === 'rock' || e.type === 'rocklet' ? '#9a8c80' : '#ffb84d');
    if (e.type === 'boss') {
      S.bossKills++;
      S.bossDeath = 1.4; S.bossX = e.x; S.bossY = e.y; S.bossTier = e.tier;
      S.boss = null;
      S.eb = [];
      S.shake = 1;
      dropPickup(e.x - 20, e.y); dropPickup(e.x + 20, e.y);
      text(e.x, e.y + 30, '+' + ET.boss.pts * e.tier, '#ffb84d');
      snd('tdBossDie');
      return;
    }
    boom(e.x, e.y, e.r > 15 ? 26 : 12, col, e.r > 15 ? 150 : 110);
    snd(e.r > 15 ? 'spBig' : 'spKill');
    ringFx(e.x, e.y, e.r * 2.2, col, 180);
    if (e.type === 'rock') {
      for (var i = 0; i < 3; i++) {
        var r = spawn({ type: 'rocklet', x: e.x + rnd(-10, 10), y: e.y + rnd(-6, 6), vx: rnd(-55, 55) });
        r.t = 0;
      }
    }
    if (e.carrier || e.type === 'heavy' || Math.random() < 0.07) dropPickup(e.x, e.y);
  }

  function hurtEnemy(e, dmg) {
    e.hp -= dmg;
    e.flash = 0.07;
    if (e.hp <= 0) killEnemy(e); else snd('spHit');
  }

  function damagePlayer() {
    if (S.dead || S.inv > 0) return;
    if (S.shield > 0) {
      S.shield = 0;
      S.inv = 1.0;
      ringFx(S.x, S.y, 60, '#8ceeff', 240);
      snd('spShield');
      return;
    }
    S.hp--;
    S.weapon = Math.max(1, S.weapon - 1);
    S.inv = 1.9;
    S.shake = 0.7;
    S.flash = 0.25;
    boom(S.x, S.y, 18, '#ff5d73', 130);
    snd('spHurt');
    // Kugeln in der Nähe wegräumen, damit ein Treffer nicht gleich den nächsten nach sich zieht
    S.eb = S.eb.filter(function (b) { var dx = b.x - S.x, dy = b.y - S.y; return dx * dx + dy * dy > 80 * 80; });
    if (S.hp <= 0) {
      S.dead = true;
      S.deadT = 1.1;
      boom(S.x, S.y, 50, '#3ddbc0', 200);
      ringFx(S.x, S.y, 120, '#ffb84d', 260);
      snd('death');
    }
  }

  function collect(p) {
    var info = PICK[p.type];
    if (p.type === 'weapon') {
      if (S.weapon >= 5) { S.score += 300; text(S.x, S.y - 26, '+300', '#ffb84d'); }
      else { S.weapon++; text(S.x, S.y - 26, 'Waffe ' + S.weapon, info.color); }
    } else if (p.type === 'shield') {
      S.shield = 1; text(S.x, S.y - 26, 'Schild', info.color);
    } else if (p.type === 'bomb') {
      if (S.bombs >= MAX_BOMBS) { S.score += 200; text(S.x, S.y - 26, '+200', '#ffb84d'); }
      else { S.bombs++; text(S.x, S.y - 26, '+1 Bombe', info.color); }
    } else if (p.type === 'rapid') {
      S.rapid = 9; text(S.x, S.y - 26, 'Schnellfeuer', info.color);
    } else {
      if (S.hp < MAX_HP) { S.hp++; text(S.x, S.y - 26, '+1 Leben', info.color); }
      else { S.score += 300; text(S.x, S.y - 26, '+300', '#ffb84d'); }
    }
    S.score += 50;
    ringFx(p.x, p.y, 36, info.color, 200);
    snd('spPick');
  }

  function useBomb() {
    if (state !== 'playing' || !S || S.dead || S.bombs <= 0) return;
    S.bombs--;
    snd('spBomb');
    S.flash = 0.55;
    S.shake = 0.9;
    S.inv = Math.max(S.inv, 0.8);
    ringFx(S.x, S.y, 560, '#8ceeff', 900);
    ringFx(S.x, S.y, 420, '#ffffff', 700);
    S.eb.forEach(function (b) { S.score += 2; });
    S.eb = [];
    S.en.forEach(function (e) {
      if (e.dead) return;
      if (e.type === 'boss' && e.y < 72) return;
      hurtEnemy(e, 9);
    });
  }

  function fireWeapon() {
    var x = S.x, y = S.y - 14, L = S.weapon;
    snd('spShot');
    function b(dx, ang) { S.pb.push({ x: x + dx, y: y, vx: Math.sin(ang) * 560, vy: -Math.cos(ang) * 560, r: 3 }); }
    if (L === 1) b(0, 0);
    else if (L === 2) { b(-6, 0); b(6, 0); }
    else if (L === 3) { b(0, 0); b(-8, -0.13); b(8, 0.13); }
    else if (L === 4) { b(-5, 0); b(5, 0); b(-10, -0.17); b(10, 0.17); }
    else { b(0, 0); b(-7, -0.1); b(7, 0.1); b(-12, -0.25); b(12, 0.25); }
  }

  /* ---------- Schritt der Spiellogik ---------- */

  function update(dt) {
    var i, j, e, b, p;
    S.t += dt;
    if (S.inv > 0) S.inv -= dt;
    if (S.rapid > 0) S.rapid -= dt;
    if (S.flash > 0) S.flash -= dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.4);
    if (S.banner > 0) S.banner -= dt;

    // Spieler bewegen
    if (!S.dead) {
      var px = S.x;
      var dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      var dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
      if (dx || dy) {
        var l = Math.sqrt(dx * dx + dy * dy);
        S.x += dx / l * 255 * dt;
        S.y += dy / l * 255 * dt;
      }
      if (mouse) {
        var f = Math.min(1, dt * 16);
        S.x += (mouse.x - S.x) * f;
        S.y += (mouse.y - S.y) * f;
      }
      S.x = clamp(S.x, 16, W - 16);
      S.y = clamp(S.y, H * 0.3, H - 24);
      S.tilt += (clamp((S.x - px) / dt / 260, -1, 1) - S.tilt) * Math.min(1, dt * 12);

      S.fire -= dt;
      if (S.fire <= 0) {
        fireWeapon();
        S.fire += (0.215 - 0.011 * S.weapon) * (S.rapid > 0 ? 0.58 : 1);
        if (S.fire < 0) S.fire = 0;
      }
    } else {
      S.deadT -= dt;
      if (S.deadT <= 0) { finish(); return; }
    }

    // Wellenablauf
    if (S.stageOn) {
      S.stageT += dt;
      while (S.events.length && S.events[0].t <= S.stageT) spawn(S.events.shift());
      if (!S.events.length && !S.en.length && S.bossDeath <= 0) endStage();
    } else {
      S.wait -= dt;
      if (S.wait <= 0) startStage(S.stage + 1);
    }
    if (S.bossDeath > 0) {
      S.bossDeath -= dt;
      if (Math.random() < dt * 22) boom(S.bossX + rnd(-34, 34), S.bossY + rnd(-22, 22), 14, pick(['#ffb84d', '#ff3df0', '#fff3d6']), 150);
      if (S.bossDeath <= 0) { boom(S.bossX, S.bossY, 70, '#ff3df0', 260); ringFx(S.bossX, S.bossY, 200, '#fff3d6', 420); }
    }

    // Gegner
    for (i = 0; i < S.en.length; i++) {
      e = S.en[i];
      if (e.dead) continue;
      updateEnemy(e, dt);
    }

    // eigene Schüsse
    for (i = S.pb.length - 1; i >= 0; i--) {
      b = S.pb[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -10 || b.x < -10 || b.x > W + 10) { S.pb.splice(i, 1); continue; }
      for (j = 0; j < S.en.length; j++) {
        e = S.en[j];
        if (e.dead) continue;
        var ddx = e.x - b.x, ddy = e.y - b.y, rr = e.r + b.r;
        if (ddx * ddx + ddy * ddy < rr * rr) {
          hurtEnemy(e, 1);
          S.parts.push({ x: b.x, y: b.y, vx: rnd(-40, 40), vy: rnd(20, 80), life: 1, decay: 5, r: 1.6, color: '#8ceeff' });
          S.pb.splice(i, 1);
          break;
        }
      }
    }

    // Gegner-Schüsse
    for (i = S.eb.length - 1; i >= 0; i--) {
      b = S.eb[i];
      if (!b) continue;   // damagePlayer() räumt die Liste um und macht sie evtl. kürzer
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -20 || b.y > H + 20 || b.x < -20 || b.x > W + 20) { S.eb.splice(i, 1); continue; }
      if (!S.dead && S.inv <= 0) {
        var bx = b.x - S.x, by = b.y - (S.y + 2), br = b.r + 4;
        if (bx * bx + by * by < br * br) { S.eb.splice(i, 1); damagePlayer(); }
      }
    }

    // Zusammenstoß mit Gegnern
    if (!S.dead && S.inv <= 0) {
      for (i = 0; i < S.en.length; i++) {
        e = S.en[i];
        if (e.dead) continue;
        var cx = e.x - S.x, cy = e.y - (S.y + 2), cr = e.r * 0.8 + 5;
        if (cx * cx + cy * cy < cr * cr) {
          if (e.type === 'heavy') hurtEnemy(e, 4);
          else if (e.type !== 'boss') killEnemy(e);
          damagePlayer();
          break;
        }
      }
    }

    // Power-ups
    for (i = S.pk.length - 1; i >= 0; i--) {
      p = S.pk[i];
      p.t += dt;
      p.y += 58 * dt;
      p.x += Math.sin(p.t * 3) * 14 * dt;
      if (p.y > H + 20) { S.pk.splice(i, 1); continue; }
      if (!S.dead) {
        var qx = p.x - S.x, qy = p.y - S.y;
        if (qx * qx + qy * qy < 24 * 24) { collect(p); S.pk.splice(i, 1); }
      }
    }

    // Effekte
    for (i = S.parts.length - 1; i >= 0; i--) {
      p = S.parts[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.97; p.vy *= 0.97;
      p.life -= p.decay * dt;
      if (p.life <= 0) S.parts.splice(i, 1);
    }
    for (i = S.rings.length - 1; i >= 0; i--) {
      p = S.rings[i];
      p.r += p.v * dt;
      if (p.r >= p.max) S.rings.splice(i, 1);
    }
    for (i = S.texts.length - 1; i >= 0; i--) {
      p = S.texts[i];
      p.life -= dt * 0.9;
      p.y -= 22 * dt;
      if (p.life <= 0) S.texts.splice(i, 1);
    }

    // Aufräumen
    var alive = [];
    for (i = 0; i < S.en.length; i++) {
      e = S.en[i];
      if (e.dead || e.gone) { if (e === S.boss && e.gone) S.boss = null; continue; }
      alive.push(e);
    }
    S.en = alive;
  }

  /* ---------- Zeichnen ---------- */

  function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }

  function drawShip(g, now) {
    if (S.dead) return;
    if (S.inv > 0 && Math.floor(S.inv * 14) % 2 === 0) return;
    g.save();
    g.translate(S.x, S.y);
    g.rotate(S.tilt * 0.22);
    // Triebwerk
    var fl = 8 + Math.sin(now / 38) * 3 + (S.rapid > 0 ? 3 : 0);
    var grd = g.createLinearGradient(0, 8, 0, 8 + fl + 6);
    grd.addColorStop(0, '#fff3d6'); grd.addColorStop(0.4, '#ffb84d'); grd.addColorStop(1, 'rgba(255,93,115,0)');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(-4.5, 8); g.lineTo(4.5, 8); g.lineTo(0, 8 + fl + 6); g.closePath(); g.fill();
    // Flügel und Rumpf
    g.fillStyle = '#1f9d8a';
    g.beginPath();
    g.moveTo(-8, -2); g.lineTo(-17, 13); g.lineTo(-8, 10); g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(8, -2); g.lineTo(17, 13); g.lineTo(8, 10); g.closePath(); g.fill();
    g.fillStyle = '#3ddbc0';
    g.beginPath();
    g.moveTo(0, -19); g.lineTo(9, 7); g.lineTo(5, 11); g.lineTo(-5, 11); g.lineTo(-9, 7); g.closePath(); g.fill();
    g.fillStyle = '#7ff0dc';
    g.beginPath(); g.moveTo(0, -19); g.lineTo(3, 2); g.lineTo(-3, 2); g.closePath(); g.fill();
    g.fillStyle = '#0e1420';
    g.beginPath(); g.ellipse(0, -2, 3.2, 5, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(140,238,255,0.8)';
    g.beginPath(); g.ellipse(-0.5, -3.2, 1.3, 2.4, 0, 0, TAU); g.fill();
    g.restore();
    if (S.shield > 0) {
      var pulse = 0.5 + 0.5 * Math.sin(now / 160);
      g.fillStyle = 'rgba(140,238,255,0.12)';
      circ(g, S.x, S.y, 25); g.fill();
      g.strokeStyle = 'rgba(140,238,255,' + (0.55 + 0.3 * pulse) + ')';
      g.lineWidth = 1.6;
      circ(g, S.x, S.y, 25); g.stroke();
    }
  }

  function drawEnemy(g, e, now) {
    var f = e.flash > 0;
    g.save();
    g.translate(e.x, e.y);
    g.lineJoin = 'round';
    if (e.carrier) {
      var cp = 0.5 + 0.5 * Math.sin(now / 150);
      g.strokeStyle = 'rgba(255,229,102,' + (0.45 + 0.4 * cp) + ')';
      g.lineWidth = 2;
      circ(g, 0, 0, e.r + 5 + cp * 2); g.stroke();
    }
    var i;
    switch (e.type) {
      case 'scout':
        g.fillStyle = f ? '#fff' : '#ff5d73';
        g.beginPath(); g.moveTo(0, 12); g.lineTo(-10, -8); g.lineTo(0, -3); g.lineTo(10, -8); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.2; g.stroke();
        g.fillStyle = '#ffd0d6'; circ(g, 0, -1, 2.6); g.fill();
        break;
      case 'swarm':
        g.fillStyle = f ? '#fff' : '#46e36a';
        g.beginPath(); g.moveTo(0, 9); g.lineTo(8, 0); g.lineTo(0, -8); g.lineTo(-8, 0); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1; g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.4)';
        var wf = Math.sin(now / 45 + e.x) * 3;
        g.beginPath(); g.ellipse(-9, -2, 3, 6 + wf, 0, 0, TAU); g.fill();
        g.beginPath(); g.ellipse(9, -2, 3, 6 - wf, 0, 0, TAU); g.fill();
        g.fillStyle = '#0e1420'; circ(g, 0, 1, 2); g.fill();
        break;
      case 'zig':
        g.fillStyle = f ? '#fff' : '#7a5cff';
        g.beginPath(); g.ellipse(0, 2, 13, 6.5, 0, 0, TAU); g.fill();
        g.fillStyle = f ? '#fff' : '#b8a6ff';
        g.beginPath(); g.ellipse(0, -2, 7, 6, 0, Math.PI, TAU); g.fill();
        g.fillStyle = '#ffe566';
        for (i = -1; i <= 1; i++) { circ(g, i * 6.5, 3, 1.5); g.fill(); }
        g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1;
        g.beginPath(); g.ellipse(0, 2, 13, 6.5, 0, 0, TAU); g.stroke();
        break;
      case 'gunner':
        g.fillStyle = '#2a3350';
        g.fillRect(-3, 8, 6, 11);
        g.fillStyle = f ? '#fff' : '#ffb84d';
        g.beginPath();
        g.moveTo(-13, -8); g.lineTo(13, -8); g.lineTo(15, 4); g.lineTo(7, 11); g.lineTo(-7, 11); g.lineTo(-15, 4); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.3; g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-13, -2, 26, 3);
        g.fillStyle = '#ff5d73'; circ(g, 0, 1, 3.6); g.fill();
        break;
      case 'kami':
        g.rotate(now / 140);
        g.fillStyle = f ? '#fff' : '#ff9d3d';
        g.beginPath();
        for (i = 0; i < 12; i++) {
          var rr = i % 2 ? 5.5 : 12.5, aa = i / 12 * TAU;
          if (i === 0) g.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr); else g.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        }
        g.closePath(); g.fill();
        g.fillStyle = '#fff3b0'; circ(g, 0, 0, 3.4); g.fill();
        break;
      case 'heavy':
        g.fillStyle = f ? '#fff' : '#5b6b8c';
        g.beginPath();
        for (i = 0; i < 6; i++) { var ha = i / 6 * TAU + Math.PI / 6; if (i === 0) g.moveTo(Math.cos(ha) * 22, Math.sin(ha) * 20); else g.lineTo(Math.cos(ha) * 22, Math.sin(ha) * 20); }
        g.closePath(); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.6; g.stroke();
        g.fillStyle = '#3c4866'; circ(g, 0, 0, 13); g.fill();
        var hp = 0.5 + 0.5 * Math.sin(now / 200);
        g.fillStyle = 'hsl(355,90%,' + (52 + 14 * hp) + '%)'; circ(g, 0, 0, 6 + hp); g.fill();
        g.fillStyle = '#2a3350';
        for (i = -1; i <= 1; i += 2) g.fillRect(i * 14 - 2.5, 10, 5, 8);
        break;
      case 'rock':
      case 'rocklet':
        g.rotate(e.rot);
        g.fillStyle = f ? '#fff' : (e.type === 'rock' ? '#6b5f58' : '#7a6e66');
        g.beginPath();
        for (i = 0; i < e.shape.length; i++) {
          var ra = i / e.shape.length * TAU, rd = e.r * e.shape[i];
          if (i === 0) g.moveTo(Math.cos(ra) * rd, Math.sin(ra) * rd); else g.lineTo(Math.cos(ra) * rd, Math.sin(ra) * rd);
        }
        g.closePath(); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.3; g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.22)';
        circ(g, -e.r * 0.25, -e.r * 0.2, e.r * 0.2); g.fill();
        circ(g, e.r * 0.3, e.r * 0.25, e.r * 0.14); g.fill();
        break;
      case 'boss':
        drawBoss(g, e, now, f);
        break;
    }
    g.restore();
  }

  function drawBoss(g, e, now, f) {
    var hue = [320, 200, 30, 130, 260][(e.tier - 1) % 5];
    var main = f ? '#fff' : 'hsl(' + hue + ',70%,50%)';
    var dark = 'hsl(' + hue + ',55%,22%)';
    var pulse = 0.5 + 0.5 * Math.sin(now / 200);
    // Flügel
    g.fillStyle = dark;
    g.beginPath(); g.moveTo(-18, -10); g.lineTo(-48, 6); g.lineTo(-40, 24); g.lineTo(-14, 14); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(18, -10); g.lineTo(48, 6); g.lineTo(40, 24); g.lineTo(14, 14); g.closePath(); g.fill();
    // Rumpf
    g.fillStyle = main;
    g.beginPath();
    g.moveTo(-22, -22); g.lineTo(22, -22); g.lineTo(30, -2); g.lineTo(14, 26); g.lineTo(-14, 26); g.lineTo(-30, -2); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = dark; g.fillRect(-26, -4, 52, 5);
    // Kanonen
    g.fillStyle = '#2a3350';
    g.fillRect(-34, 8, 7, 14); g.fillRect(27, 8, 7, 14);
    g.fillStyle = '#ffb84d'; g.fillRect(-34, 20, 7, 3); g.fillRect(27, 20, 7, 3);
    // Kern
    g.fillStyle = '#12091a'; circ(g, 0, 2, 12); g.fill();
    g.fillStyle = 'hsl(' + hue + ',100%,' + (60 + 20 * pulse) + '%)';
    circ(g, 0, 2, 6 + 2 * pulse); g.fill();
    if (e.phase > 0) {
      g.strokeStyle = 'rgba(255,255,255,' + (0.3 + 0.3 * pulse) + ')'; g.lineWidth = 1.5;
      circ(g, 0, 2, 16); g.stroke();
    }
  }

  function drawPickup(g, p, now) {
    var info = PICK[p.type], pulse = 0.5 + 0.5 * Math.sin(now / 180 + p.x);
    g.save();
    g.translate(p.x, p.y);
    g.fillStyle = info.color;
    g.globalAlpha = 0.18 + 0.12 * pulse;
    circ(g, 0, 0, 17); g.fill();
    g.globalAlpha = 1;
    g.fillStyle = '#10182a';
    circ(g, 0, 0, 11); g.fill();
    g.strokeStyle = info.color; g.lineWidth = 2;
    circ(g, 0, 0, 11); g.stroke();
    g.fillStyle = info.color; g.strokeStyle = info.color; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
    if (p.type === 'weapon') {
      g.beginPath(); g.moveTo(-5, 1); g.lineTo(0, -4); g.lineTo(5, 1); g.moveTo(-5, 6); g.lineTo(0, 1); g.lineTo(5, 6); g.stroke();
    } else if (p.type === 'shield') {
      g.beginPath(); g.moveTo(0, -6); g.lineTo(5.5, -3.5); g.lineTo(4.5, 3); g.lineTo(0, 6.5); g.lineTo(-4.5, 3); g.lineTo(-5.5, -3.5); g.closePath(); g.stroke();
    } else if (p.type === 'bomb') {
      circ(g, 0, 1.5, 4.6); g.fill();
      g.beginPath(); g.moveTo(2.5, -2); g.lineTo(5, -5); g.stroke();
    } else if (p.type === 'rapid') {
      g.beginPath(); g.moveTo(1.5, -6.5); g.lineTo(-4, 1); g.lineTo(0, 1); g.lineTo(-1.5, 6.5); g.lineTo(4, -1.5); g.lineTo(0, -1.5); g.closePath(); g.fill();
    } else {
      g.beginPath();
      g.moveTo(0, 5.5); g.bezierCurveTo(-8, -0.5, -5, -6, 0, -2.2); g.bezierCurveTo(5, -6, 8, -0.5, 0, 5.5); g.fill();
    }
    g.restore();
  }

  function drawFrame(now) {
    if (!S || !cv.width) return;
    var k = cv.width / W, g = ctx, i, s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    var bgGrad = g.createLinearGradient(0, 0, 0, cv.height);
    bgGrad.addColorStop(0, '#080c18'); bgGrad.addColorStop(1, '#12182b');
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, cv.width, cv.height);
    var sh = S.shake * 7;
    g.setTransform(k, 0, 0, k, (Math.random() - 0.5) * sh * k, (Math.random() - 0.5) * sh * k);

    // Sterne
    for (i = 0; i < stars.length; i++) {
      s = stars[i];
      g.globalAlpha = s.a;
      g.fillStyle = '#e6ebf5';
      g.fillRect(s.x, s.y, s.r, s.r * (1 + s.v / 120));
    }
    g.globalAlpha = 1;

    for (i = 0; i < S.pk.length; i++) drawPickup(g, S.pk[i], now);
    for (i = 0; i < S.en.length; i++) drawEnemy(g, S.en[i], now);

    // eigene Schüsse
    g.lineCap = 'round';
    for (i = 0; i < S.pb.length; i++) {
      s = S.pb[i];
      g.strokeStyle = 'rgba(61,219,192,0.35)'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(s.x, s.y + 3); g.lineTo(s.x + s.vx * 0.02, s.y - 7); g.stroke();
      g.strokeStyle = '#d6fff7'; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(s.x, s.y + 3); g.lineTo(s.x + s.vx * 0.02, s.y - 7); g.stroke();
    }
    // Gegner-Schüsse
    for (i = 0; i < S.eb.length; i++) {
      s = S.eb[i];
      g.fillStyle = 'rgba(255,93,115,0.3)'; circ(g, s.x, s.y, s.r + 3); g.fill();
      g.fillStyle = '#ff5d73'; circ(g, s.x, s.y, s.r); g.fill();
      g.fillStyle = '#fff0f2'; circ(g, s.x, s.y, s.r * 0.45); g.fill();
    }

    drawShip(g, now);

    for (i = 0; i < S.rings.length; i++) {
      s = S.rings[i];
      g.globalAlpha = Math.max(0, 1 - s.r / s.max) * 0.8;
      g.strokeStyle = s.color; g.lineWidth = 2.5;
      circ(g, s.x, s.y, s.r); g.stroke();
    }
    for (i = 0; i < S.parts.length; i++) {
      s = S.parts[i];
      g.globalAlpha = Math.max(0, s.life);
      g.fillStyle = s.color;
      circ(g, s.x, s.y, s.r * (0.5 + 0.5 * s.life)); g.fill();
    }
    g.globalAlpha = 1;

    // Blitz bei Bombe und Treffer
    if (S.flash > 0) {
      g.fillStyle = S.hp < 3 && S.inv > 1 ? 'rgba(255,93,115,' + S.flash * 0.9 + ')' : 'rgba(255,255,255,' + S.flash * 0.7 + ')';
      g.fillRect(0, 0, W, H);
    }

    // Oberfläche im Bild
    g.setTransform(k, 0, 0, k, 0, 0);
    // Waffenstufe und Schnellfeuer
    for (i = 0; i < 5; i++) {
      g.fillStyle = i < S.weapon ? '#3ddbc0' : 'rgba(140,153,179,0.3)';
      g.fillRect(10 + i * 9, 10, 7, 5);
    }
    if (S.rapid > 0) {
      g.fillStyle = 'rgba(255,229,102,0.9)';
      g.fillRect(10, 19, 43 * Math.min(1, S.rapid / 9), 3);
    }
    if (S.boss && S.boss.y >= 40) {
      var bw = 220, bx = (W - bw) / 2, by = 14;
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(bx - 2, by - 2, bw + 4, 10);
      g.fillStyle = '#ff3df0'; g.fillRect(bx, by, bw * Math.max(0, S.boss.hp / S.boss.max), 6);
    }

    // Banner und schwebende Texte (in Pixeln, damit die Schrift scharf bleibt)
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    if (S.banner > 0 && !S.dead) {
      var ba = S.banner > 1.7 ? (2.2 - S.banner) / 0.5 : Math.min(1, S.banner / 0.6);
      g.globalAlpha = clamp(ba, 0, 1);
      g.font = '700 ' + Math.round(k * 30) + 'px ' + C.font;
      g.lineWidth = k * 6; g.strokeStyle = '#080c18';
      g.strokeText(S.bannerTxt, cv.width / 2, cv.height * 0.34);
      g.fillStyle = S.bannerTxt === 'BOSS' ? '#ff3df0' : '#e6ebf5';
      g.fillText(S.bannerTxt, cv.width / 2, cv.height * 0.34);
    }
    for (i = 0; i < S.texts.length; i++) {
      s = S.texts[i];
      g.globalAlpha = Math.min(1, s.life * 1.6);
      g.font = '700 ' + Math.round(k * 12) + 'px ' + C.font;
      g.lineWidth = k * 3; g.strokeStyle = '#080c18';
      g.strokeText(s.txt, s.x * k, s.y * k);
      g.fillStyle = s.color;
      g.fillText(s.txt, s.x * k, s.y * k);
    }
    g.globalAlpha = 1;
  }

  /* ---------- Oberfläche ---------- */

  A.addStyle(
    '#game-space{gap:12px}' +
    '#game-space.playing .top{display:none}' +
    '#spWrap{aspect-ratio:3/4}' +
    '#spStats{grid-template-columns:1.6fr 1fr 1fr}' +
    '.sp-act{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}' +
    '.sp-act .btn,.sp-act .hs-btn{min-height:48px;white-space:nowrap}' +
    '.sp-act .hs-btn{padding:0 18px}' +
    '.sp-help{margin:0;color:var(--muted);font-size:.8125rem;text-align:center}' +
    '@media (pointer:coarse){.sp-help{display:none}}'
  );

  var HTML =
    '<header class="top"><h1>Space Defender</h1><p class="sub">Wischen zum Fliegen</p></header>' +
    '<section class="stats" id="spStats" aria-label="Spielstand">' +
      '<div class="stat"><span class="label">Punkte</span><span class="value" id="spScore">0</span></div>' +
      '<div class="stat"><span class="label">Leben</span><span class="value" id="spLives">3</span></div>' +
      '<div class="stat"><span class="label">Welle</span><span class="value" id="spWave">0</span></div>' +
    '</section>' +
    '<div class="board-wrap" id="spWrap">' +
      '<canvas class="cv" id="spCv" role="img" aria-label="Weltraum-Schießspiel"></canvas>' +
      '<div class="overlay" id="spOv"><p class="ov-title" id="spOvTitle">Bereit?</p><p class="ov-text" id="spOvText"></p>' +
      '<button class="btn" id="spOvBtn" type="button">Spiel starten</button>' +
      '<button class="hs-btn" id="spScores" type="button">Highscores</button></div>' +
    '</div>' +
    '<div class="sp-act">' +
      '<button class="btn" id="spBomb" type="button" disabled>Bombe · 2</button>' +
      '<button class="hs-btn" id="spPause" type="button" disabled>Pause</button>' +
    '</div>' +
    '<p class="sp-help">Pfeiltasten oder WASD, Leertaste wirft eine Bombe, P pausiert</p>';

  function setText(key, el, val) {
    if (cache[key] !== val) { cache[key] = val; el.textContent = val; }
  }

  function refreshUI() {
    if (!S) return;
    setText('score', D.score, S.score);
    setText('lives', D.lives, S.hp);
    setText('wave', D.wave, S.stage);
    setText('bomb', D.bomb, 'Bombe · ' + S.bombs);
    var off = state !== 'playing' || S.bombs <= 0 || S.dead;
    if (cache.bombOff !== off) { cache.bombOff = off; D.bomb.disabled = off; }
  }

  function showOv(title, text, btn) {
    D.ovTitle.textContent = title;
    D.ovText.textContent = text;
    D.ovBtn.textContent = btn;
    D.ov.hidden = false;
  }

  function toReady() {
    state = 'ready';
    newRun();
    var best = A.scores.best('space');
    showOv('Space Defender', 'Zieh den Finger übers Feld, geschossen wird von allein. Sammle Power-ups, weiche den Kugeln aus und besiege alle 5 Wellen den Boss. Rekord: ' + (best || '–') + '.', 'Spiel starten');
    D.pause.disabled = true;
    D.root.classList.remove('playing');
    cache = {};
  }

  function start() {
    newRun();
    state = 'playing';
    D.ov.hidden = true;
    D.root.classList.add('playing');
    D.pause.disabled = false;
    D.pause.textContent = 'Pause';
    acc = 0;
    cache = {};
    window.scrollTo(0, 0);
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      keys = {}; drag = null; mouse = null;
      D.pause.textContent = 'Weiter';
      showOv('Pause', 'Leertaste oder Weiter drücken, um fortzufahren.', 'Weiter');
    } else if (state === 'paused') {
      state = 'playing';
      D.pause.textContent = 'Pause';
      D.ov.hidden = true;
      acc = 0;
    }
  }

  function pauseForPanel() { if (state === 'playing') togglePause(); }

  function finish() {
    if (state === 'over') return;
    state = 'over';
    keys = {}; drag = null; mouse = null;
    var text = 'Welle ' + S.stage + ', ' + S.score + ' Punkte.';
    if (A.scores.qualifies('space', S.score)) {
      A.scores.add('space', A.playerName(), S.score);
      text += ' Neuer Highscore für ' + A.playerName() + '!';
    }
    var coins = Math.floor(S.score / 250) + 5 * S.bossKills;
    if (coins > 0) {
      A.addCoins(coins);
      text += ' +' + coins + ' Münzen.';
    }
    showOv('Schiff zerstört', text, 'Nochmal');
    D.pause.disabled = true;
    D.pause.textContent = 'Pause';
    D.root.classList.remove('playing');
  }

  function toWorld(e) {
    var r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
  }

  function anyPanelOpen() { return !!document.querySelector('.hs-panel:not([hidden])'); }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    var dt = Math.min(0.1, (t - lastT) / 1000);
    lastT = t;
    starSpeed += ((state === 'playing' ? 1 : 0.25) - starSpeed) * Math.min(1, dt * 4);
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      s.y += s.v * starSpeed * dt;
      if (s.y > H) { s.y -= H + 4; s.x = rnd(0, W); }
    }
    if (state === 'playing') {
      acc += dt;
      var n = 0;
      while (acc >= STEP && n < 6 && state === 'playing') { update(STEP); acc -= STEP; n++; }
      if (n >= 6) acc = 0;
    }
    drawFrame(t);
    refreshUI();
  }

  function resize() {
    var r = cv.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }

  var KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down'
  };

  function init(root) {
    root.innerHTML = HTML;
    var q = function (id) { return root.querySelector('#' + id); };
    D.root = root;
    D.score = q('spScore'); D.lives = q('spLives'); D.wave = q('spWave');
    D.ov = q('spOv'); D.ovTitle = q('spOvTitle'); D.ovText = q('spOvText'); D.ovBtn = q('spOvBtn');
    D.bomb = q('spBomb'); D.pause = q('spPause');
    wrap = q('spWrap'); cv = q('spCv'); ctx = cv.getContext('2d');
    var css = getComputedStyle(document.documentElement);
    C.font = css.getPropertyValue('--font-display').trim() || 'sans-serif';
    initStars();

    D.ovBtn.addEventListener('click', function () {
      if (state === 'paused') togglePause(); else start();
    });
    D.pause.addEventListener('click', togglePause);
    D.bomb.addEventListener('click', useBomb);
    q('spScores').addEventListener('click', function () {
      pauseForPanel();
      A.showScores('Highscores · Space Defender', [{ label: 'Space Defender', id: 'space' }], 'space');
    });
    // nach einem Mausklick den Fokus vom Knopf nehmen, sonst löst die Leertaste ihn noch einmal aus
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button');
      if (b && e.detail) b.blur();
    });

    // Steuerung per Finger (relativ, damit der Finger das Schiff nicht verdeckt) oder Maus (folgt dem Zeiger)
    wrap.addEventListener('pointerdown', function (e) {
      if (!S || state !== 'playing') return;
      if (e.target.closest && e.target.closest('.overlay')) return;
      if (e.pointerType === 'mouse') { mouse = toWorld(e); return; }
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!S || state !== 'playing') return;
      if (e.pointerType === 'mouse') { mouse = toWorld(e); return; }
      if (!drag || drag.id !== e.pointerId || S.dead) return;
      var sc = W / cv.getBoundingClientRect().width;
      S.x = clamp(S.x + (e.clientX - drag.x) * sc * 1.2, 16, W - 16);
      S.y = clamp(S.y + (e.clientY - drag.y) * sc * 1.2, H * 0.3, H - 24);
      drag.x = e.clientX; drag.y = e.clientY;
    });
    function endDrag(e) { if (drag && drag.id === e.pointerId) drag = null; }
    wrap.addEventListener('pointerup', endDrag);
    wrap.addEventListener('pointercancel', endDrag);
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') mouse = null; });

    document.addEventListener('keydown', function (e) {
      if (!A.is('space') || e.ctrlKey || e.metaKey || e.altKey) return;
      var tg = e.target;
      if (tg && (tg.type === 'text' || tg.type === 'range')) return;
      if (anyPanelOpen()) return;
      var dir = KEYMAP[e.code];
      if (dir) {
        if (state === 'playing') { keys[dir] = true; e.preventDefault(); }
        return;
      }
      if (e.code === 'Space') {
        if (tg && tg.closest && tg.closest('button, input, summary') && state !== 'playing') return;
        e.preventDefault();
        if (state === 'playing') useBomb();
        else if (state === 'paused') togglePause();
        else start();
      } else if (e.code === 'Enter') {
        if (tg && tg.closest && tg.closest('button, input, summary')) return;
        e.preventDefault();
        if (state === 'paused') togglePause();
        else if (state !== 'playing') start();
      } else if (e.code === 'KeyP') {
        if (state === 'playing' || state === 'paused') togglePause();
      }
    });
    document.addEventListener('keyup', function (e) {
      var dir = KEYMAP[e.code];
      if (dir) keys[dir] = false;
    });
    window.addEventListener('blur', function () { keys = {}; });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && A.is('space')) pauseForPanel();
    });

    if (window.ResizeObserver) new ResizeObserver(resize).observe(wrap);
    window.addEventListener('resize', resize);
    resize();
    toReady();
  }

  function enter() {
    resize();
    if (!active) {
      active = true;
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function leave() {
    pauseForPanel();
    active = false;
    cancelAnimationFrame(raf);
  }

  var SPACE_ICON = '<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<circle cx="8" cy="12" r="1.2" fill="#e6ebf5"/><circle cx="40" cy="30" r="1.2" fill="#e6ebf5"/><circle cx="11" cy="34" r="1" fill="#8c99b3"/><circle cx="38" cy="9" r="1" fill="#8c99b3"/>' +
    '<path d="M14 8l5 0 -2.5 8z" fill="#ff5d73"/><path d="M31 5l5 0 -2.5 8z" fill="#ff5d73" opacity=".7"/>' +
    '<path d="M24 20v-5M24 12v-2" stroke="#ffb84d" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M24 22l8 18-4-1-4 3-4-3-4 1z" fill="#3ddbc0"/>' +
    '<path d="M24 22l2.6 11h-5.2z" fill="#7ff0dc"/>' +
    '<path d="M22 41l2 5 2-5z" fill="#ffb84d"/></svg>';

  A.register({
    id: 'space',
    title: 'Space Defender',
    blurb: 'Fliege, weiche aus und schieß alles ab',
    icon: SPACE_ICON,
    record: function () { return A.scores.best('space'); },
    init: init,
    enter: enter,
    leave: leave,
    pause: pauseForPanel
  });
})();
