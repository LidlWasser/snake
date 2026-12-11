/* Tower Defense: Türme neben den Weg bauen und die Wellen aufhalten.
   Gezeichnet wird in Feld-Einheiten (1 = ein Feld), die Logik läuft in festen 1/60-Sekunden-Schritten. */
(function () {
  'use strict';

  var A = window.Arcade;
  if (!A) return;

  var N = 14;                 // Spielfeld: N x N Felder
  var TAU = Math.PI * 2;
  var STEP = 1 / 60;
  var START_GOLD = 200;
  var START_LIVES = 20;
  var SELL_RATE = 0.7;        // so viel Gold gibt ein Verkauf zurück (frisch gebaut: alles)

  /* ---------- Karten ----------
     way = Eckpunkte des Wegs (Spalte, Zeile). Der erste Punkt liegt außerhalb des Felds,
     der letzte ist das Feld mit der Basis. Die Strecken verlaufen immer gerade. */

  var MAPS = {
    schlange: {
      name: 'Schlange',
      way: [[-1, 1], [12, 1], [12, 5], [1, 5], [1, 9], [12, 9], [12, 12], [13, 12]],
      text: 'Drei breite Bahnen im Zickzack mit viel Platz dazwischen.'
    },
    spirale: {
      name: 'Spirale',
      way: [[-1, 0], [13, 0], [13, 13], [0, 13], [0, 2], [11, 2], [11, 11], [2, 11], [2, 4], [9, 4], [9, 9]],
      text: 'Ein langer Weg nach innen mit vielen Plätzen zwischen den Bahnen.'
    },
    kreuz: {
      name: 'Kreuzweg',
      way: [[-1, 1], [12, 1], [12, 7], [1, 7], [1, 12], [7, 12], [7, 0]],
      text: 'Der Weg kreuzt sich zweimal. Türme an den Kreuzungen treffen alles doppelt.'
    },
    zufall: {
      name: 'Zufall',
      way: null, // wird bei jeder neuen Karte erzeugt
      text: 'Jedes Mal ein neuer Weg. Mit 🎲 würfelst du eine andere Karte.'
    }
  };
  var MAP_KEYS = ['schlange', 'spirale', 'kreuz', 'zufall'];
  var pathCache = {};

  /* Zufallskarte: selbstvermeidender Weg auf einem groben Gitter (jedes zweite Feld).
     Dadurch liegt zwischen zwei Bahnen immer mindestens ein freies Feld für Türme,
     und der Weg berührt oder kreuzt sich nie. */
  function randomWay() {
    var M = Math.floor((N - 1) / 2) + 1;          // Knoten pro Richtung (14 -> 7: Felder 0,2,...,12)
    var DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (var attempt = 0; attempt < 200; attempt++) {
      var want = 17 + Math.floor(Math.random() * 10);   // Schritte (je 2 Felder)
      var start = [0, Math.floor(Math.random() * M)];
      var seen = {}, path = [start], budget = 4000;
      seen[start[0] + ',' + start[1]] = true;
      var ok = (function dfs(prevDir) {
        if (path.length - 1 >= want) return true;
        if (--budget <= 0) return false;
        var cur = path[path.length - 1];
        // zufällige Reihenfolge, geradeaus etwas bevorzugt (längere Geraden)
        var order = [0, 1, 2, 3].sort(function () { return Math.random() - 0.5; });
        if (prevDir >= 0 && Math.random() < 0.45) { order.splice(order.indexOf(prevDir), 1); order.unshift(prevDir); }
        for (var k = 0; k < 4; k++) {
          var dI = order[k], nx = cur[0] + DIRS[dI][0], ny = cur[1] + DIRS[dI][1];
          if (nx < 0 || ny < 0 || nx >= M || ny >= M || seen[nx + ',' + ny]) continue;
          // die erste Strecke führt nach rechts ins Feld
          if (path.length === 1 && dI !== 0) continue;
          seen[nx + ',' + ny] = true;
          path.push([nx, ny]);
          if (dfs(dI)) return true;
          path.pop();
          delete seen[nx + ',' + ny];
        }
        return false;
      })(-1);
      if (!ok) continue;
      // Knoten -> Feldkoordinaten, nur die Ecken behalten
      var cells = path.map(function (p) { return [p[0] * 2, p[1] * 2]; });
      var way = [[-1, cells[0][1]]];
      for (var i = 0; i < cells.length; i++) {
        var prev = way[way.length - 1], next = cells[i + 1];
        if (next && ((prev[0] === cells[i][0] && cells[i][0] === next[0]) || (prev[1] === cells[i][1] && cells[i][1] === next[1]))) continue;
        way.push(cells[i]);
      }
      return way;
    }
    return MAPS.schlange.way; // Notfall, praktisch nie
  }
  function rerollRandom() {
    MAPS.zufall.way = randomWay();
    delete pathCache.zufall;
  }

  function buildPath(key) {
    if (key === 'zufall' && !MAPS.zufall.way) rerollRandom();
    if (pathCache[key]) return pathCache[key];
    var way = MAPS[key].way;
    var pts = way.map(function (w) { return { x: w[0] + 0.5, y: w[1] + 0.5 }; });
    var cum = [0], ang = [], i;
    for (i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      cum.push(cum[i - 1] + Math.abs(dx) + Math.abs(dy));
      ang.push(Math.atan2(dy, dx));
    }
    var cells = [];
    for (i = 0; i < N * N; i++) cells.push(false);
    for (i = 1; i < way.length; i++) {
      var a = way[i - 1], b = way[i];
      var sx = Math.sign(b[0] - a[0]), sy = Math.sign(b[1] - a[1]);
      var x = a[0], y = a[1];
      for (;;) {
        if (x >= 0 && x < N && y >= 0 && y < N) cells[y * N + x] = true;
        if (x === b[0] && y === b[1]) break;
        x += sx; y += sy;
      }
    }
    var last = way[way.length - 1];
    var p = { pts: pts, cum: cum, ang: ang, total: cum[cum.length - 1], cells: cells, base: { c: last[0], r: last[1] } };
    pathCache[key] = p;
    return p;
  }

  // Position und Blickrichtung auf dem Weg nach d Feldern; schreibt in o
  function posAt(path, d, o) {
    var pts = path.pts, cum = path.cum, i = 1;
    while (i < pts.length - 1 && d > cum[i]) i++;
    var seg = cum[i] - cum[i - 1];
    var t = seg > 0 ? Math.min(1, Math.max(0, (d - cum[i - 1]) / seg)) : 0;
    o.x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t;
    o.y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t;
    o.a = path.ang[i - 1];
    return o;
  }

  // kürzester Abstand eines Punkts zur Mittellinie des Wegs (in Feldern)
  function distToPath(path, x, y) {
    var pts = path.pts, best = Infinity;
    for (var i = 1; i < pts.length; i++) {
      var ax = pts[i - 1].x, ay = pts[i - 1].y, bx = pts[i].x, by = pts[i].y;
      var dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      var t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      var ex = ax + dx * t - x, ey = ay + dy * t - y;
      var d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  var TOWER_R = 0.4;          // Radius eines Turms
  var PATH_GAP = 0.82;        // Mindestabstand Turmmitte – Wegmitte
  var TOWER_GAP = 0.8;        // Mindestabstand zwischen zwei Türmen

  /* ---------- Türme und Gegner ---------- */

  var TOWERS = {
    arrow: {
      name: 'Pfeilturm', short: 'Pfeil', color: '#3ddbc0', cost: 50, info: 'Schnell und günstig',
      lv: [
        { dmg: 7, rate: 0.5, range: 2.3 },
        { dmg: 12, rate: 0.42, range: 2.5, cost: 55 },
        { dmg: 20, rate: 0.34, range: 2.7, cost: 105 }
      ]
    },
    cannon: {
      name: 'Kanone', short: 'Kanone', color: '#ffb84d', cost: 100, info: 'Trifft mehrere Gegner auf einmal',
      lv: [
        { dmg: 24, rate: 1.5, range: 2.3, splash: 0.85 },
        { dmg: 42, rate: 1.4, range: 2.5, splash: 1.0, cost: 90 },
        { dmg: 72, rate: 1.25, range: 2.7, splash: 1.15, cost: 170 }
      ]
    },
    frost: {
      name: 'Frostturm', short: 'Frost', color: '#8ceeff', cost: 75, info: 'Bremst Gegner aus',
      lv: [
        { dmg: 3, rate: 0.85, range: 2.1, slow: 0.45, slowT: 1.5 },
        { dmg: 5, rate: 0.75, range: 2.3, slow: 0.55, slowT: 2.0, cost: 60 },
        { dmg: 9, rate: 0.65, range: 2.5, slow: 0.65, slowT: 2.5, cost: 115 }
      ]
    },
    sniper: {
      name: 'Scharfschütze', short: 'Sniper', color: '#ff5d73', cost: 130, info: 'Weit und stark, aber langsam',
      lv: [
        { dmg: 55, rate: 2.0, range: 4.2 },
        { dmg: 100, rate: 1.8, range: 4.7, cost: 120 },
        { dmg: 185, rate: 1.55, range: 5.2, cost: 210 }
      ]
    }
  };
  var TOWER_KEYS = ['arrow', 'cannon', 'frost', 'sniper'];
  var TARGETS = ['first', 'strong', 'weak'];
  var TARGET_LABEL = { first: 'Erster', strong: 'Stärkster', weak: 'Schwächster' };

  var ENEMIES = {
    bug: { name: 'Käfer', hp: 20, speed: 1.15, gold: 5, pts: 10, r: 0.27, color: '#ff5d73', leak: 1 },
    runner: { name: 'Läufer', hp: 13, speed: 2.1, gold: 5, pts: 12, r: 0.22, color: '#ffb84d', leak: 1 },
    tank: { name: 'Panzer', hp: 95, speed: 0.78, gold: 16, pts: 35, r: 0.36, color: '#7a5cff', leak: 2, armor: 2 },
    swarm: { name: 'Schwarm', hp: 7, speed: 1.55, gold: 2, pts: 4, r: 0.17, color: '#46e36a', leak: 1 },
    boss: { name: 'Boss', hp: 800, speed: 0.62, gold: 150, pts: 400, r: 0.47, color: '#ff3df0', leak: 10, armor: 4 }
  };

  function hpMul(w) { return Math.pow(1.16, w - 1); }
  // die Wege sind auf dem 14er-Feld rund 1,5-mal so lang wie auf dem alten 10er-Feld;
  // etwas schnellere Gegner halten die Schwierigkeit ungefähr gleich
  var SPEED_MUL = 1.25;

  // Zusammensetzung einer Welle: Liste von { t: Typ, at: Sekunden nach Wellenbeginn }
  function makeWave(w) {
    var q = [];
    function add(t, n, gap, at) { for (var i = 0; i < n; i++) q.push({ t: t, at: at + i * gap }); }
    var th = w % 5;
    if (w === 1) add('bug', 6, 1.0, 0);
    else if (w === 2) { add('bug', 8, 0.9, 0); add('runner', 3, 0.8, 8); }
    else if (w === 3) { add('bug', 8, 0.8, 0); add('runner', 6, 0.55, 7); }
    else if (w === 4) { add('swarm', 16, 0.3, 0); add('bug', 8, 0.8, 7); }
    else if (w % 10 === 0) {
      add('bug', 10 + w, 0.5, 0);
      add('tank', 2 + Math.floor(w / 10), 2.5, 6);
      add('boss', 1 + Math.floor((w - 10) / 30), 4, 10);
    }
    else if (th === 1) { add('bug', 8 + w, 0.55, 0); add('runner', 3 + Math.floor(w / 2), 0.5, 6); }
    else if (th === 2) { add('runner', 8 + w, 0.35, 0); add('bug', 4 + Math.floor(w / 2), 0.7, 5); }
    else if (th === 3) { add('tank', 1 + Math.floor(w / 4), 1.8, 0); add('bug', 6 + w, 0.6, 2); }
    else if (th === 4) { add('swarm', 14 + 2 * w, 0.2, 0); add('runner', 3 + Math.floor(w / 3), 0.6, 4); }
    else {
      add('bug', 6 + w, 0.5, 0);
      add('runner', 3 + Math.floor(w / 2), 0.5, 4);
      add('tank', 1 + Math.floor(w / 5), 2, 6);
      add('swarm', 10 + w, 0.2, 8);
    }
    q.sort(function (a, b) { return a.at - b.at; });
    return q;
  }

  function waveSummary(w) {
    var count = {}, order = [];
    makeWave(w).forEach(function (s) {
      if (!count[s.t]) { count[s.t] = 0; order.push(s.t); }
      count[s.t]++;
    });
    return order.map(function (t) { return ENEMIES[t].name + ' ×' + count[t]; }).join(' · ');
  }

  /* ---------- Zustand ---------- */

  var S = null;
  var state = 'ready';        // ready | playing | paused | over
  var mapKey = A.lsGet('arcade-td-map', 'schlange');
  if (!MAPS[mapKey]) mapKey = 'schlange';
  var speedMul = 1;
  var autoOn = false;
  var uid = 0;
  var hover = null;
  var D = {};                 // Verweise auf Bedienelemente
  var cv, ctx, wrap;
  var raf = 0, lastT = 0, acc = 0, active = false;
  var C = {};

  function newGame() {
    var path = buildPath(mapKey);
    S = {
      map: mapKey, path: path,
      gold: START_GOLD, lives: START_LIVES, wave: 0, score: 0, kills: 0, bossKills: 0,
      towers: [], enemies: [], shots: [], beams: [], parts: [], texts: [], pulses: [],
      queue: [], clock: 0, running: false, autoWait: 0,
      selected: null, armed: 'arrow', shake: 0, baseFlash: 0, time: 0
    };
  }

  // Türme stehen frei: im Feld, nicht auf dem Weg, nicht auf der Basis, nicht auf einem anderen Turm
  function canBuild(x, y) {
    if (x < TOWER_R || y < TOWER_R || x > N - TOWER_R || y > N - TOWER_R) return false;
    if (distToPath(S.path, x, y) < PATH_GAP) return false;
    var b = S.path.base, bx = b.c + 0.5 - x, by = b.r + 0.5 - y;
    if (bx * bx + by * by < 0.9 * 0.9) return false;
    return !towerNear(x, y, TOWER_GAP);
  }
  function towerNear(x, y, dist) {
    var best = null, bd = dist * dist;
    for (var i = 0; i < S.towers.length; i++) {
      var t = S.towers[i], dx = t.x - x, dy = t.y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }

  /* ---------- Effekte ---------- */

  function puff(x, y, color, n, speed) {
    speed = speed || 1.6;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, v = speed * (0.3 + Math.random() * 0.9);
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: 1.6 + Math.random() * 1.8, r: 0.03 + Math.random() * 0.05, color: color });
    }
  }
  function pulse(x, y, r, life, color, fill) {
    S.pulses.push({ x: x, y: y, r: r, life: life, max: life, color: color, fill: !!fill });
  }
  function popText(x, y, txt, color) {
    if (S.texts.length > 28) return;
    S.texts.push({ x: x, y: y, txt: txt, color: color, life: 1 });
  }

  /* ---------- Bauen, verbessern, verkaufen ---------- */

  function place(x, y, type) {
    var def = TOWERS[type];
    if (!canBuild(x, y)) return false;
    if (S.gold < def.cost) { popText(x, y - 0.2, 'Zu wenig Gold', '#ff5d73'); return false; }
    S.gold -= def.cost;
    x = Math.round(x * 100) / 100; y = Math.round(y * 100) / 100;
    var t = { id: ++uid, x: x, y: y, type: type, lv: 0, cd: 0.25, mode: 'first', ang: -Math.PI / 2, spent: def.cost, age: 0, recoil: 0 };
    S.towers.push(t);
    pulse(t.x, t.y, def.lv[0].range, 0.9, def.color);
    puff(t.x, t.y, def.color, 8);
    return true;
  }

  function upgradeCost(t) {
    var def = TOWERS[t.type];
    return t.lv >= def.lv.length - 1 ? 0 : def.lv[t.lv + 1].cost;
  }
  function upgrade(t) {
    if (!t) return;
    var cost = upgradeCost(t);
    if (!cost) return;
    if (S.gold < cost) { popText(t.x, t.y - 0.3, 'Zu wenig Gold', '#ff5d73'); return; }
    S.gold -= cost;
    t.spent += cost;
    t.lv++;
    pulse(t.x, t.y, TOWERS[t.type].lv[t.lv].range, 0.9, TOWERS[t.type].color);
    puff(t.x, t.y, TOWERS[t.type].color, 14, 2);
  }
  function refundOf(t) { return t.age < 5 ? t.spent : Math.floor(t.spent * SELL_RATE); }
  function sell(t) {
    if (!t) return;
    var back = refundOf(t);
    S.gold += back;
    S.towers.splice(S.towers.indexOf(t), 1);
    if (S.selected === t) S.selected = null;
    popText(t.x, t.y - 0.2, '+' + back, '#ffb84d');
    puff(t.x, t.y, '#8c99b3', 8);
  }

  // Antippen eines Turms wählt ihn aus (bzw. ab); sonst wird gebaut, wenn ein Turm gewählt ist
  function tapTower(x, y) {
    var t = towerNear(x, y, 0.48);
    if (!t) return false;
    S.armed = null;
    S.selected = S.selected === t ? null : t;
    return true;
  }
  function tryPlace(x, y) {
    if (S.armed && canBuild(x, y)) { place(x, y, S.armed); return true; }
    if (S.armed) popText(x, y - 0.3, 'Hier nicht', '#ff5d73');
    return false;
  }

  /* ---------- Wellen ---------- */

  function startWave() {
    if (state !== 'playing' || S.running) return;
    S.wave++;
    S.queue = makeWave(S.wave);
    S.clock = 0;
    S.running = true;
    S.autoWait = 0;
    S.baseFlash = 0;
  }

  function endWave() {
    S.running = false;
    var bonus = 20 + 4 * S.wave;
    S.gold += bonus;
    S.score += 25 * S.wave;
    popText(N / 2, N / 2 - 0.4, 'Welle ' + S.wave + ' geschafft', '#3ddbc0');
    popText(N / 2, N / 2 + 0.2, '+' + bonus + ' Gold', '#ffb84d');
    if (autoOn) S.autoWait = 2.5;
  }

  function spawnEnemy(type) {
    var def = ENEMIES[type], w = S.wave;
    var hp = Math.round(def.hp * hpMul(w));
    var e = {
      type: type, hp: hp, max: hp, speed: def.speed * SPEED_MUL * (0.95 + Math.random() * 0.1), d: 0, x: 0, y: 0, a: 0,
      r: def.r, armor: def.armor || 0,
      gold: Math.round(def.gold * (1 + 0.04 * (w - 1))), pts: Math.round(def.pts * (1 + 0.05 * (w - 1))),
      leak: def.leak, slowT: 0, slowF: 0, flash: 0, dead: false, seed: Math.random() * 10
    };
    posAt(S.path, 0, e);
    S.enemies.push(e);
  }

  function hit(e, dmg) {
    if (e.dead) return;
    e.hp -= Math.max(dmg * 0.25, dmg - e.armor);
    e.flash = 0.1;
    if (e.hp <= 0) kill(e);
  }

  function kill(e) {
    e.dead = true;
    S.gold += e.gold;
    S.score += e.pts;
    S.kills++;
    if (e.type === 'boss') {
      S.bossKills++;
      S.shake = 1;
      puff(e.x, e.y, ENEMIES.boss.color, 40, 3.5);
    } else {
      puff(e.x, e.y, ENEMIES[e.type].color, 8, 1.8);
    }
    popText(e.x, e.y - 0.25, '+' + e.gold, '#ffb84d');
  }

  function leak(e) {
    e.dead = true;
    S.lives = Math.max(0, S.lives - e.leak);
    S.shake = 0.5;
    S.baseFlash = 0.5;
    var b = S.path.base;
    popText(b.c + 0.5, b.r + 0.1, '−' + e.leak, '#ff5d73');
    if (S.lives <= 0) finish();
  }

  /* ---------- Schritt der Spiellogik ---------- */

  function pickTarget(t, st) {
    var best = null, bv = 0, i;
    for (i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.dead) continue;
      var dx = e.x - t.x, dy = e.y - t.y, lim = st.range + e.r;
      if (dx * dx + dy * dy > lim * lim) continue;
      var v = t.mode === 'strong' ? e.hp : (t.mode === 'weak' ? -e.hp : e.d);
      if (best === null || v > bv) { best = e; bv = v; }
    }
    return best;
  }

  function fire(t, st, e) {
    var def = TOWERS[t.type];
    t.ang = Math.atan2(e.y - t.y, e.x - t.x);
    t.recoil = 1;
    var ox = t.x + Math.cos(t.ang) * 0.3, oy = t.y + Math.sin(t.ang) * 0.3;
    if (t.type === 'arrow') {
      S.shots.push({ k: 'arrow', x: ox, y: oy, target: e, lx: e.x, ly: e.y, dmg: st.dmg, v: 11, color: def.color });
    } else if (t.type === 'frost') {
      S.shots.push({ k: 'frost', x: ox, y: oy, target: e, lx: e.x, ly: e.y, dmg: st.dmg, v: 8, slow: st.slow, slowT: st.slowT, color: def.color });
    } else if (t.type === 'cannon') {
      var dx = e.x - ox, dy = e.y - oy;
      var tt = Math.sqrt(dx * dx + dy * dy) / 6;
      var sp = e.speed * (e.slowT > 0 ? 1 - e.slowF : 1);
      var fut = posAt(S.path, Math.min(S.path.total, e.d + sp * tt), {});
      S.shots.push({ k: 'shell', x: ox, y: oy, tx: fut.x, ty: fut.y, dmg: st.dmg, splash: st.splash, v: 6, color: def.color });
    } else {
      hit(e, st.dmg);
      S.beams.push({ x1: ox, y1: oy, x2: e.x, y2: e.y, life: 0.16, color: def.color });
    }
  }

  function explode(s) {
    var i;
    for (i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.dead) continue;
      var dx = e.x - s.tx, dy = e.y - s.ty, lim = s.splash + e.r;
      if (dx * dx + dy * dy <= lim * lim) hit(e, s.dmg);
    }
    pulse(s.tx, s.ty, s.splash, 0.35, s.color, true);
    puff(s.tx, s.ty, s.color, 10, 2.2);
  }

  function update(dt) {
    var i, e, t, s;
    S.time += dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.2);
    if (S.baseFlash > 0) S.baseFlash -= dt;

    // Spawns
    if (S.running) {
      S.clock += dt;
      while (S.queue.length && S.queue[0].at <= S.clock) spawnEnemy(S.queue.shift().t);
      if (!S.queue.length && !S.enemies.length) endWave();
    } else if (autoOn && S.wave > 0 && S.autoWait > 0) {
      S.autoWait -= dt;
      if (S.autoWait <= 0) startWave();
    }

    // Gegner
    for (i = 0; i < S.enemies.length; i++) {
      e = S.enemies[i];
      if (e.dead) continue;
      if (e.slowT > 0) e.slowT -= dt;
      if (e.flash > 0) e.flash -= dt;
      e.d += e.speed * (e.slowT > 0 ? 1 - e.slowF : 1) * dt;
      if (e.d >= S.path.total) {
        leak(e);
        if (state !== 'playing') return;
        continue;
      }
      posAt(S.path, e.d, e);
    }

    // Türme
    for (i = 0; i < S.towers.length; i++) {
      t = S.towers[i];
      t.age += dt;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 6);
      t.cd -= dt;
      if (t.cd > 0) continue;
      var st = TOWERS[t.type].lv[t.lv];
      var target = pickTarget(t, st);
      if (target) { fire(t, st, target); t.cd = st.rate; } else t.cd = 0;
    }

    // Geschosse
    for (i = S.shots.length - 1; i >= 0; i--) {
      s = S.shots[i];
      var tx, ty, gone = false;
      if (s.k === 'shell') {
        tx = s.tx; ty = s.ty;
      } else if (s.target && !s.target.dead) {
        tx = s.lx = s.target.x; ty = s.ly = s.target.y;
      } else {
        tx = s.lx; ty = s.ly; gone = true;
      }
      var dx = tx - s.x, dy = ty - s.y, dist = Math.sqrt(dx * dx + dy * dy), mv = s.v * dt;
      if (dist <= mv + 0.05) {
        if (s.k === 'shell') explode(s);
        else if (!gone) {
          hit(s.target, s.dmg);
          if (s.k === 'frost' && !s.target.dead) {
            var f = s.slow * (s.target.type === 'boss' ? 0.5 : 1);
            if (f >= s.target.slowF || s.target.slowT <= 0) { s.target.slowF = f; s.target.slowT = s.slowT; }
          }
          puff(tx, ty, s.color, 3, 1.2);
        }
        S.shots.splice(i, 1);
      } else {
        s.x += dx / dist * mv;
        s.y += dy / dist * mv;
      }
    }

    // Effekte
    for (i = S.beams.length - 1; i >= 0; i--) { S.beams[i].life -= dt; if (S.beams[i].life <= 0) S.beams.splice(i, 1); }
    for (i = S.pulses.length - 1; i >= 0; i--) { S.pulses[i].life -= dt; if (S.pulses[i].life <= 0) S.pulses.splice(i, 1); }
    for (i = S.texts.length - 1; i >= 0; i--) {
      s = S.texts[i];
      s.life -= dt * 0.9;
      s.y -= dt * 0.35;
      if (s.life <= 0) S.texts.splice(i, 1);
    }
    for (i = S.parts.length - 1; i >= 0; i--) {
      s = S.parts[i];
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.vx *= 0.96; s.vy *= 0.96;
      s.life -= s.decay * dt;
      if (s.life <= 0) S.parts.splice(i, 1);
    }

    // Tote aufräumen
    if (S.enemies.length) {
      var alive = [];
      for (i = 0; i < S.enemies.length; i++) if (!S.enemies[i].dead) alive.push(S.enemies[i]);
      S.enemies = alive;
    }
  }

  /* ---------- Zeichnen ---------- */

  function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }
  function rrect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function drawTowerShape(g, type, lv, x, y, ang, now, recoil) {
    var col = TOWERS[type].color;
    g.save();
    g.translate(x, y);
    g.fillStyle = '#10182a';
    circ(g, 0, 0, 0.4); g.fill();
    g.lineWidth = 0.04 + 0.022 * lv;
    g.strokeStyle = col;
    g.globalAlpha = 0.5 + 0.2 * lv;
    circ(g, 0, 0, 0.4); g.stroke();
    g.globalAlpha = 1;
    var rc = (recoil || 0) * 0.07;
    g.fillStyle = col;
    g.strokeStyle = col;
    if (type === 'frost') {
      // Kristall: dreht sich langsam, pulsiert
      var pulse = 0.5 + 0.5 * Math.sin(now / 420);
      g.rotate(now / 2600);
      g.lineWidth = 0.055;
      g.lineCap = 'round';
      for (var i = 0; i < 6; i++) {
        g.rotate(TAU / 6);
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0.3, 0); g.stroke();
        g.beginPath(); g.moveTo(0.18, 0); g.lineTo(0.27, 0.08); g.moveTo(0.18, 0); g.lineTo(0.27, -0.08); g.stroke();
      }
      g.globalAlpha = 0.5 + 0.4 * pulse;
      g.fillStyle = '#eaffff';
      circ(g, 0, 0, 0.09); g.fill();
      g.globalAlpha = 1;
    } else {
      g.rotate(ang);
      if (type === 'arrow') {
        g.beginPath();
        g.moveTo(0.32 - rc, 0); g.lineTo(-0.16 - rc, -0.2); g.lineTo(-0.05 - rc, 0); g.lineTo(-0.16 - rc, 0.2);
        g.closePath(); g.fill();
      } else if (type === 'cannon') {
        g.fillRect(-0.04 - rc, -0.12, 0.5, 0.24);
        g.fillStyle = '#ffd68a';
        g.fillRect(0.36 - rc, -0.16, 0.11, 0.32);
        g.fillStyle = '#b8761f';
        circ(g, -0.03, 0, 0.2); g.fill();
        g.fillStyle = col;
        circ(g, -0.03, 0, 0.12); g.fill();
      } else {
        g.fillRect(0.05 - rc, -0.035, 0.47, 0.07);
        rrect(g, -0.26, -0.14, 0.4, 0.28, 0.07); g.fill();
        g.fillStyle = '#ffd0d6';
        rrect(g, -0.1, -0.2, 0.2, 0.07, 0.03); g.fill();
        g.fillStyle = '#10182a';
        g.fillRect(-0.2, -0.05, 0.22, 0.1);
        g.fillStyle = '#ffd0d6';
        g.fillRect(0.5 - rc, -0.07, 0.05, 0.14);
      }
    }
    g.restore();
    g.fillStyle = col;
    for (var p = 0; p <= lv; p++) {
      circ(g, x - lv * 0.07 + p * 0.14, y + 0.31, 0.04);
      g.fill();
    }
  }

  function drawEnemy(g, e, now) {
    var def = ENEMIES[e.type], r = e.r;
    var col = e.flash > 0 ? '#ffffff' : def.color;
    g.save();
    g.translate(e.x, e.y);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(0.03, 0.09, r * 0.95, r * 0.6, 0, 0, TAU); g.fill();
    g.lineJoin = 'round';
    if (e.type === 'bug') {
      var wig = Math.sin(now / 90 + e.seed) * 0.05;
      g.save(); g.rotate(e.a);
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 0.04;
      for (var l = -1; l <= 1; l += 2) {
        for (var k = -1; k <= 1; k++) {
          g.beginPath(); g.moveTo(k * 0.1, 0); g.lineTo(k * 0.1 + wig * l, l * (r + 0.1)); g.stroke();
        }
      }
      g.restore();
      g.fillStyle = col; circ(g, 0, 0, r); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.04; circ(g, 0, 0, r); g.stroke();
      g.rotate(e.a);
      g.fillStyle = '#fff';
      circ(g, r * 0.45, -r * 0.4, r * 0.24); g.fill();
      circ(g, r * 0.45, r * 0.4, r * 0.24); g.fill();
      g.fillStyle = '#10182a';
      circ(g, r * 0.55, -r * 0.4, r * 0.11); g.fill();
      circ(g, r * 0.55, r * 0.4, r * 0.11); g.fill();
    } else if (e.type === 'runner') {
      g.rotate(e.a);
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(r * 1.4, 0); g.lineTo(-r, -r * 0.95); g.lineTo(-r * 0.35, 0); g.lineTo(-r, r * 0.95);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.035; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      circ(g, r * 0.2, 0, r * 0.2); g.fill();
    } else if (e.type === 'tank') {
      g.rotate(e.a);
      g.fillStyle = col;
      rrect(g, -r, -r * 0.85, r * 2, r * 1.7, r * 0.35); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 0.045; g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(-r * 0.9, -r * 0.85, r * 1.8, r * 0.18);
      g.fillRect(-r * 0.9, r * 0.67, r * 1.8, r * 0.18);
      g.fillStyle = e.flash > 0 ? '#fff' : '#a08cff';
      circ(g, 0, 0, r * 0.5); g.fill();
      g.fillRect(0, -r * 0.1, r * 1.05, r * 0.2);
    } else if (e.type === 'swarm') {
      var fl = Math.sin(now / 50 + e.seed * 5) * 0.4;
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath(); g.ellipse(0, -r * 0.7, r * 0.45, r * (0.9 + fl * 0.3), 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(0, r * 0.7, r * 0.45, r * (0.9 - fl * 0.3), 0, 0, TAU); g.fill();
      g.fillStyle = col; circ(g, 0, 0, r); g.fill();
      g.fillStyle = '#10182a'; circ(g, r * 0.3, 0, r * 0.28); g.fill();
    } else {
      // Boss: großer Körper mit Zacken und glühendem Kern
      var pulse = 0.5 + 0.5 * Math.sin(now / 240);
      g.fillStyle = col;
      g.beginPath();
      for (var s = 0; s < 14; s++) {
        var rr = s % 2 ? r * 0.82 : r * 1.12;
        var aa = now / 3000 + s / 14 * TAU;
        if (s === 0) g.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr); else g.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
      }
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 0.05; g.stroke();
      g.fillStyle = '#2a0d33'; circ(g, 0, 0, r * 0.6); g.fill();
      g.fillStyle = 'hsl(300,100%,' + (60 + 20 * pulse) + '%)';
      circ(g, 0, 0, r * (0.28 + 0.06 * pulse)); g.fill();
    }
    g.restore();

    if (e.hp < e.max) {
      var bw = Math.max(0.5, r * 2.2), bx = e.x - bw / 2, by = e.y - r - 0.2;
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(bx - 0.02, by - 0.02, bw + 0.04, 0.1);
      g.fillStyle = e.hp / e.max > 0.5 ? '#46e36a' : (e.hp / e.max > 0.25 ? '#ffb84d' : '#ff5d73');
      g.fillRect(bx, by, bw * Math.max(0, e.hp / e.max), 0.06);
    }
    if (e.slowT > 0) {
      g.strokeStyle = 'rgba(140,238,255,0.85)'; g.lineWidth = 0.04;
      circ(g, e.x, e.y, r + 0.07); g.stroke();
    }
  }

  function drawGround(g, now) {
    var c, r;
    g.fillStyle = C.line;
    for (r = 0; r < N; r++) {
      for (c = 0; c < N; c++) {
        if (S.path.cells[r * N + c]) continue;
        circ(g, c + 0.5, r + 0.5, 0.035); g.fill();
      }
    }
    // Weg: dunkler Rand, hellere Bahn, laufende Striche in Gehrichtung
    var pts = S.path.pts;
    function trace() {
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    }
    g.lineJoin = 'round'; g.lineCap = 'butt';
    g.strokeStyle = '#2f3f63'; g.lineWidth = 0.9; trace(); g.stroke();
    g.strokeStyle = '#223050'; g.lineWidth = 0.78; trace(); g.stroke();
    g.setLineDash([0.12, 0.38]);
    g.lineDashOffset = -(now / 1000) * 0.6;
    g.strokeStyle = 'rgba(140,153,179,0.35)'; g.lineWidth = 0.045; trace(); g.stroke();
    g.setLineDash([]);
  }

  function drawBase(g, now) {
    var b = S.path.base, x = b.c + 0.5, y = b.r + 0.5;
    var flash = S.baseFlash > 0;
    g.save();
    g.translate(x, y);
    g.fillStyle = flash ? '#ff5d73' : '#3ddbc0';
    g.globalAlpha = 0.18;
    circ(g, 0, 0, 0.56 + 0.04 * Math.sin(now / 300)); g.fill();
    g.globalAlpha = 1;
    g.fillStyle = flash ? '#ff5d73' : '#3ddbc0';
    g.beginPath();
    g.moveTo(-0.3, 0.26); g.lineTo(-0.3, -0.06); g.lineTo(0, -0.32); g.lineTo(0.3, -0.06); g.lineTo(0.3, 0.26);
    g.closePath(); g.fill();
    g.fillStyle = '#0e1420';
    rrect(g, -0.08, 0.04, 0.16, 0.22, 0.05); g.fill();
    g.restore();
  }

  function drawFrame(now) {
    if (!S || !cv.width) return;
    var k = cv.width / N;
    var g = ctx, i, s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = C.surface;
    g.fillRect(0, 0, cv.width, cv.height);
    var sh = S.shake * 0.14;
    g.setTransform(k, 0, 0, k, (Math.random() - 0.5) * sh * k, (Math.random() - 0.5) * sh * k);

    drawGround(g, now);
    drawBase(g, now);

    // Reichweite: gewählter Turm bzw. Vorschau unter der Maus
    var show = S.selected;
    if (show) {
      g.fillStyle = 'rgba(255,255,255,0.07)';
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 0.03;
      circ(g, show.x, show.y, TOWERS[show.type].lv[show.lv].range); g.fill(); g.stroke();
    }
    if (S.armed && hover && state === 'playing') {
      var hx = hover.x, hy = hover.y;
      var ok = canBuild(hx, hy), def = TOWERS[S.armed];
      if (hx >= 0 && hy >= 0 && hx <= N && hy <= N) {
        g.fillStyle = ok ? 'rgba(255,255,255,0.07)' : 'rgba(255,93,115,0.1)';
        g.strokeStyle = ok ? 'rgba(255,255,255,0.3)' : 'rgba(255,93,115,0.5)';
        g.lineWidth = 0.03;
        circ(g, hx, hy, ok ? def.lv[0].range : TOWER_R + 0.05); g.fill(); g.stroke();
        g.globalAlpha = ok ? 0.65 : 0.35;
        drawTowerShape(g, S.armed, 0, hx, hy, -Math.PI / 2, now, 0);
        g.globalAlpha = 1;
      }
    }

    for (i = 0; i < S.towers.length; i++) {
      var t = S.towers[i];
      drawTowerShape(g, t.type, t.lv, t.x, t.y, t.ang, now, t.recoil);
    }
    if (S.selected) {
      g.strokeStyle = '#ffffff'; g.lineWidth = 0.05;
      g.setLineDash([0.12, 0.1]);
      circ(g, S.selected.x, S.selected.y, 0.47); g.stroke();
      g.setLineDash([]);
    }

    for (i = 0; i < S.pulses.length; i++) {
      s = S.pulses[i];
      var u = Math.max(0, s.life / s.max);
      g.globalAlpha = u * (s.fill ? 0.55 : 0.75);
      if (s.fill) { g.fillStyle = s.color; circ(g, s.x, s.y, s.r * (0.45 + 0.65 * (1 - u))); g.fill(); }
      else { g.strokeStyle = s.color; g.lineWidth = 0.04; circ(g, s.x, s.y, s.r); g.stroke(); }
    }
    g.globalAlpha = 1;

    for (i = 0; i < S.enemies.length; i++) drawEnemy(g, S.enemies[i], now);

    for (i = 0; i < S.beams.length; i++) {
      s = S.beams[i];
      g.globalAlpha = Math.max(0, s.life / 0.16);
      g.strokeStyle = s.color; g.lineWidth = 0.07; g.lineCap = 'round';
      g.beginPath(); g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 0.025;
      g.beginPath(); g.moveTo(s.x1, s.y1); g.lineTo(s.x2, s.y2); g.stroke();
    }
    g.globalAlpha = 1;

    for (i = 0; i < S.shots.length; i++) {
      s = S.shots[i];
      g.fillStyle = s.color;
      if (s.k === 'shell') {
        circ(g, s.x, s.y, 0.11); g.fill();
        g.fillStyle = '#fff3d6'; circ(g, s.x - 0.02, s.y - 0.02, 0.045); g.fill();
      } else if (s.k === 'frost') {
        g.globalAlpha = 0.35; circ(g, s.x, s.y, 0.15); g.fill(); g.globalAlpha = 1;
        circ(g, s.x, s.y, 0.07); g.fill();
      } else {
        circ(g, s.x, s.y, 0.065); g.fill();
      }
    }

    for (i = 0; i < S.parts.length; i++) {
      s = S.parts[i];
      g.globalAlpha = Math.max(0, s.life);
      g.fillStyle = s.color;
      circ(g, s.x, s.y, s.r * (0.5 + 0.5 * s.life)); g.fill();
    }
    g.globalAlpha = 1;

    // Schwebende Texte (in Pixeln gezeichnet, damit die Schrift scharf bleibt)
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (i = 0; i < S.texts.length; i++) {
      s = S.texts[i];
      g.globalAlpha = Math.min(1, s.life * 1.6);
      g.font = '700 ' + Math.round(k * 0.34) + 'px ' + C.font;
      g.lineWidth = Math.max(2, k * 0.1);
      g.strokeStyle = C.bg;
      g.strokeText(s.txt, s.x * k, s.y * k);
      g.fillStyle = s.color;
      g.fillText(s.txt, s.x * k, s.y * k);
    }
    g.globalAlpha = 1;
  }

  /* ---------- Oberfläche ---------- */

  A.addStyle(
    '#game-td{gap:12px}' +
    '#game-td.playing .top,#game-td.playing #tdMaps{display:none}' +
    '.td-dock{display:grid;align-content:start;gap:8px;min-height:148px}' +
    '.td-build{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}' +
    '.tw-btn{display:grid;justify-items:center;gap:1px;min-width:0;padding:7px 4px 6px;background:var(--surface);border:1px solid var(--line);border-radius:12px;color:var(--fg);font:500 .8125rem var(--font-display);cursor:pointer;touch-action:manipulation}' +
    '.tw-btn:hover{border-color:var(--muted)}' +
    '.tw-btn[aria-pressed=true]{border-color:var(--snake);box-shadow:inset 0 0 0 1px var(--snake)}' +
    '.tw-btn:focus-visible{outline:2px solid var(--fg);outline-offset:2px}' +
    '.tw-ico{width:44px;height:44px;display:block}' +
    '.tw-cost{font:700 .8125rem var(--font-mono);color:var(--food)}' +
    '.tw-btn.poor .tw-cost{color:var(--tongue)}' +
    '.td-hint{margin:0;min-height:2.8em;color:var(--muted);font-size:.8125rem;line-height:1.4}' +
    '.td-sel{display:grid;align-content:start;gap:6px;padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:12px}' +
    '.td-sel-head{display:flex;align-items:center;justify-content:space-between;gap:8px}' +
    '.td-sel-head b{font:700 1rem var(--font-display)}' +
    '.td-sel-head .hs-btn{min-height:34px;padding:0 10px;font-size:.8125rem}' +
    '.td-sel p{margin:0;min-height:2.8em;color:var(--muted);font-size:.8125rem;line-height:1.4}' +
    '.td-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.td-btns .btn{min-height:40px;padding:0 10px;font-size:.9375rem}' +
    '.td-act{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;gap:8px}' +
    '.td-act .btn,.td-act .hs-btn{min-height:44px;padding:0 12px;white-space:nowrap}' +
    '.td-act .btn{font-size:.9375rem;overflow:hidden;text-overflow:ellipsis}' +
    '.td-act .hs-btn[aria-pressed=true]{background:var(--snake);color:var(--on-snake);border-color:transparent;font-weight:700}' +
    '.td-act .hs-btn:disabled{opacity:.45;cursor:not-allowed}' +
    '.td-next{margin:0;min-height:1.3em;color:var(--muted);font-size:.8125rem;text-align:center}' +
    '#tdStats{grid-template-columns:.8fr .8fr 1.1fr 1.3fr}' +
    '#tdStats .stat{padding:8px 10px}' +
    '#tdStats .value{font-size:1.25rem}'
  );

  var HTML =
    '<header class="top"><h1>Tower Defense</h1><p class="sub">Turm wählen, aufs Feld ziehen, loslassen</p></header>' +
    '<fieldset class="modes" id="tdMaps"><legend class="sr">Karte</legend></fieldset>' +
    '<section class="stats" id="tdStats" aria-label="Spielstand">' +
      '<div class="stat"><span class="label">Welle</span><span class="value" id="tdWave">0</span></div>' +
      '<div class="stat"><span class="label">Leben</span><span class="value" id="tdLives">20</span></div>' +
      '<div class="stat"><span class="label">Gold</span><span class="value" id="tdGold">0</span></div>' +
      '<div class="stat"><span class="label">Punkte</span><span class="value" id="tdScore">0</span></div>' +
    '</section>' +
    '<div class="board-wrap" id="tdWrap">' +
      '<canvas class="cv" id="tdCv" role="img" aria-label="Spielfeld mit 14 mal 14 Feldern"></canvas>' +
      '<div class="overlay" id="tdOv"><p class="ov-title" id="tdOvTitle">Bereit?</p><p class="ov-text" id="tdOvText"></p>' +
      '<button class="btn" id="tdOvBtn" type="button">Spiel starten</button>' +
      '<button class="hs-btn" id="tdReroll" type="button" hidden>🎲 Neue Zufallskarte</button>' +
      '<button class="hs-btn" id="tdScores" type="button">Highscores</button></div>' +
    '</div>' +
    '<div class="td-dock" id="tdDock">' +
      '<div class="td-build" id="tdBuild"></div><p class="td-hint" id="tdHint"></p>' +
      '<div class="td-sel" id="tdSel" hidden>' +
        '<div class="td-sel-head"><b id="tdIH"></b><button class="hs-btn" id="tdMode" type="button" data-act="mode"></button></div>' +
        '<p id="tdIP"></p>' +
        '<div class="td-btns"><button class="btn" id="tdUp" type="button" data-act="up"></button>' +
        '<button class="btn ghost" id="tdSell" type="button" data-act="sell"></button></div>' +
      '</div>' +
    '</div>' +
    '<div class="td-act">' +
      '<button class="btn" id="tdWaveBtn" type="button">▶ Welle 1</button>' +
      '<button class="hs-btn" id="tdSpeed" type="button" aria-label="Spielgeschwindigkeit">×1</button>' +
      '<button class="hs-btn" id="tdAuto" type="button" aria-pressed="false" aria-label="Wellen automatisch starten">Auto</button>' +
      '<button class="hs-btn" id="tdPause" type="button" disabled>Pause</button>' +
    '</div>' +
    '<p class="td-next" id="tdNext"></p>';

  var cache = {};
  function setText(key, el, val) {
    if (cache[key] !== val) { cache[key] = val; el.textContent = val; }
  }

  function refreshUI() {
    if (!S) return;
    setText('wave', D.wave, S.wave);
    setText('lives', D.lives, S.lives);
    setText('gold', D.gold, S.gold);
    setText('score', D.score, S.score);

    var i, b;
    for (i = 0; i < TOWER_KEYS.length; i++) {
      b = D.tw[i];
      var key = TOWER_KEYS[i];
      var on = S.armed === key ? 'true' : 'false';
      if (cache['tw' + i] !== on) { cache['tw' + i] = on; b.setAttribute('aria-pressed', on); }
      var poor = S.gold < TOWERS[key].cost;
      if (cache['twp' + i] !== poor) { cache['twp' + i] = poor; b.classList.toggle('poor', poor); }
    }

    // Dock: gewählter Turm (Werte und Knöpfe) oder Bauleiste mit Hinweis
    var t = S.selected;
    if (cache.selShown !== !!t) { cache.selShown = !!t; D.sel.hidden = !t; D.build.hidden = !!t; D.hint.hidden = !!t; }
    if (t) {
      var def = TOWERS[t.type], st = def.lv[t.lv], uc = upgradeCost(t);
      var next = uc ? def.lv[t.lv + 1] : null;
      setText('ih', D.ih, def.name + ' · Stufe ' + (t.lv + 1) + ' von ' + def.lv.length);
      setText('ip', D.ip, statLine(t.type, st, next));
      setText('upTxt', D.up, uc ? 'Verbessern · ' + uc : 'Höchste Stufe');
      var upOff = !uc || S.gold < uc;
      if (cache.upOff !== upOff) { cache.upOff = upOff; D.up.disabled = upOff; }
      setText('sellTxt', D.sell, 'Verkaufen · +' + refundOf(t));
      setText('modeTxt', D.mode, 'Ziel: ' + TARGET_LABEL[t.mode]);
    } else {
      var a = S.armed ? TOWERS[S.armed] : null;
      setText('hint', D.hint, a
        ? a.name + ' · ' + a.cost + ' Gold. ' + a.info + '. ' + statLine(S.armed, a.lv[0], null)
        : 'Wähle einen Turm, drück aufs Spielfeld, zieh ihn an eine freie Stelle neben dem Weg und lass los. Tippe auf einen Turm, um ihn zu verbessern.');
    }

    // Wellen-Knopf
    var label, dis = false, nextTxt = '';
    if (state !== 'playing') { label = '▶ Welle ' + (S.wave + 1); dis = true; }
    else if (S.running) { label = 'Welle ' + S.wave + ' läuft'; dis = true; nextTxt = (S.queue.length + S.enemies.length) + ' Gegner übrig'; }
    else { label = '▶ Welle ' + (S.wave + 1); nextTxt = 'Als Nächstes: ' + waveSummary(S.wave + 1); }
    setText('waveBtn', D.waveBtn, label);
    if (cache.waveDis !== dis) { cache.waveDis = dis; D.waveBtn.disabled = dis; }
    setText('next', D.next, nextTxt);
  }

  function statLine(type, st, next) {
    var s = 'Schaden ' + st.dmg + (next ? ' → ' + next.dmg : '') +
      ' · ' + (1 / st.rate).toFixed(1) + '/s' +
      ' · Reichweite ' + st.range.toFixed(1) + (next ? ' → ' + next.range.toFixed(1) : '');
    if (type === 'cannon') s += ' · Streuung ' + st.splash.toFixed(2) + (next ? ' → ' + next.splash.toFixed(2) : '');
    if (type === 'frost') s += ' · Bremst ' + Math.round(st.slow * 100) + '%' + (next ? ' → ' + Math.round(next.slow * 100) + '%' : '');
    return s + '.';
  }

  function showOv(title, text, btn) {
    D.ovTitle.textContent = title;
    D.ovText.textContent = text;
    D.ovBtn.textContent = btn;
    // dice only for the random map, and not while a round is paused
    D.reroll.hidden = !(mapKey === 'zufall' && state !== 'paused');
    D.ov.hidden = false;
  }

  function setLocked(lock) {
    D.root.classList.toggle('playing', lock);
    var inputs = D.maps.querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) inputs[i].disabled = lock;
  }

  function bestScore() { return A.scores.best('td-' + mapKey); }

  function toReady(reroll) {
    state = 'ready';
    if (reroll && mapKey === 'zufall') rerollRandom();
    newGame();
    showOv('Bereit?', MAPS[mapKey].text + ' Verteidige die Basis gegen immer stärkere Wellen. Rekord auf dieser Karte: ' + (bestScore() || '–') + '.', 'Spiel starten');
    D.pause.disabled = true;
    setLocked(false);
    cache = {};
  }
  function start() {
    newGame();
    state = 'playing';
    D.ov.hidden = true;
    setLocked(true);
    window.scrollTo(0, 0);
    D.pause.disabled = false;
    D.pause.textContent = 'Pause';
    acc = 0;
    cache = {};
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      D.pause.textContent = 'Weiter';
      showOv('Pause', 'Leertaste oder Weiter drücken, um fortzufahren.', 'Weiter');
    } else if (state === 'paused') {
      state = 'playing';
      D.pause.textContent = 'Pause';
      D.ov.hidden = true;
      acc = 0;
    }
  }

  function finish() {
    if (state === 'over') return;
    state = 'over';
    var done = S.running ? S.wave - 1 : S.wave;
    var text = 'Welle ' + S.wave + ' erreicht, ' + S.score + ' Punkte.';
    if (A.scores.qualifies('td-' + mapKey, S.score)) {
      A.scores.add('td-' + mapKey, A.playerName(), S.score);
      text += ' Neuer Highscore für ' + A.playerName() + '!';
    }
    var coins = Math.max(0, done) + 5 * S.bossKills;
    if (coins > 0) {
      A.addCoins(coins);
      text += ' +' + coins + ' Münzen.';
    }
    showOv('Basis gefallen', text, 'Nochmal');
    D.pause.disabled = true;
    D.pause.textContent = 'Pause';
    setLocked(false);
  }

  function pauseForPanel() { if (state === 'playing') togglePause(); }

  // Zeigerposition in Feld-Einheiten; mit dem Finger liegt die Vorschau etwas darüber, damit man sie sieht
  function pointAt(e) {
    var r = cv.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width * N, y = (e.clientY - r.top) / r.height * N;
    if (e.pointerType === 'touch') y -= 1.1;
    return { x: x, y: y };
  }

  function anyPanelOpen() { return !!document.querySelector('.hs-panel:not([hidden])'); }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    var dt = Math.min(0.1, (t - lastT) / 1000);
    lastT = t;
    if (state === 'playing') {
      acc += dt * speedMul;
      var n = 0;
      while (acc >= STEP && n < 12 && state === 'playing') { update(STEP); acc -= STEP; n++; }
      if (n >= 12) acc = 0;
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

  function drawIcons() {
    for (var i = 0; i < TOWER_KEYS.length; i++) {
      var c = D.tw[i].querySelector('canvas');
      var g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.setTransform(c.width, 0, 0, c.width, 0, 0);
      drawTowerShape(g, TOWER_KEYS[i], 0, 0.5, 0.46, -Math.PI / 2, 0, 0);
    }
  }

  function init(root) {
    root.innerHTML = HTML;
    var q = function (id) { return root.querySelector('#' + id); };
    D.root = root;
    D.maps = q('tdMaps'); D.wave = q('tdWave'); D.lives = q('tdLives'); D.gold = q('tdGold'); D.score = q('tdScore');
    D.ov = q('tdOv'); D.ovTitle = q('tdOvTitle'); D.ovText = q('tdOvText'); D.ovBtn = q('tdOvBtn');
    D.sel = q('tdSel'); D.ih = q('tdIH'); D.ip = q('tdIP'); D.hint = q('tdHint');
    D.up = q('tdUp'); D.sell = q('tdSell'); D.mode = q('tdMode'); D.waveBtn = q('tdWaveBtn'); D.next = q('tdNext');
    D.speed = q('tdSpeed'); D.auto = q('tdAuto'); D.pause = q('tdPause'); D.build = q('tdBuild');
    wrap = q('tdWrap'); cv = q('tdCv'); ctx = cv.getContext('2d');

    var css = getComputedStyle(document.documentElement);
    var tok = function (n) { return css.getPropertyValue(n).trim(); };
    C.bg = tok('--bg'); C.surface = tok('--surface'); C.line = tok('--line');
    C.font = tok('--font-display') || 'sans-serif';

    // Kartenwahl
    MAP_KEYS.forEach(function (k) {
      var label = document.createElement('label');
      label.className = 'mode';
      label.innerHTML = '<input type="radio" name="td-map"><span></span>';
      label.querySelector('input').value = k;
      label.querySelector('input').checked = k === mapKey;
      label.querySelector('span').textContent = MAPS[k].name;
      D.maps.appendChild(label);
    });
    D.maps.addEventListener('change', function (e) {
      if (!e.target.checked) return;
      mapKey = e.target.value;
      A.lsSet('arcade-td-map', mapKey);
      if (state === 'ready' || state === 'over') toReady(true);
    });

    // Turm-Knöpfe
    D.tw = TOWER_KEYS.map(function (k) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tw-btn';
      b.setAttribute('aria-pressed', 'false');
      b.innerHTML = '<canvas class="tw-ico" width="88" height="88"></canvas><span></span><span class="tw-cost"></span>';
      b.children[1].textContent = TOWERS[k].short;
      b.children[2].textContent = TOWERS[k].cost;
      b.setAttribute('aria-label', TOWERS[k].name + ', ' + TOWERS[k].cost + ' Gold');
      b.addEventListener('click', function () {
        if (!S || state !== 'playing') return;
        S.selected = null;
        S.armed = S.armed === k ? null : k;
      });
      D.build.appendChild(b);
      return b;
    });
    drawIcons();

    // Info-Feld: Knöpfe für den gewählten Turm
    D.sel.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-act]');
      if (!b || !S || !S.selected || state !== 'playing') return;
      var act = b.getAttribute('data-act');
      if (act === 'up') upgrade(S.selected);
      else if (act === 'sell') sell(S.selected);
      else if (act === 'mode') S.selected.mode = TARGETS[(TARGETS.indexOf(S.selected.mode) + 1) % TARGETS.length];
    });

    D.waveBtn.addEventListener('click', startWave);
    D.ovBtn.addEventListener('click', function () {
      if (state === 'paused') togglePause();
      else start();
    });
    D.pause.addEventListener('click', togglePause);
    D.speed.addEventListener('click', function () {
      speedMul = speedMul >= 3 ? 1 : speedMul + 1;
      D.speed.textContent = '×' + speedMul;
    });
    D.auto.addEventListener('click', function () {
      autoOn = !autoOn;
      D.auto.setAttribute('aria-pressed', autoOn ? 'true' : 'false');
      if (S && autoOn && !S.running && S.wave > 0) S.autoWait = 1.5;
    });
    D.reroll = q('tdReroll');
    D.reroll.addEventListener('click', function () { toReady(true); });
    D.scores = q('tdScores');
    D.scores.addEventListener('click', function () {
      pauseForPanel();
      A.showScores('Highscores · Tower Defense', MAP_KEYS.map(function (k) { return { label: MAPS[k].name, id: 'td-' + k }; }), 'td-' + mapKey);
    });

    // nach einem Mausklick den Fokus vom Knopf nehmen, sonst löst die Leertaste ihn noch einmal aus
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button');
      if (b && e.detail) b.blur();
    });

    // Eingabe auf dem Spielfeld: Turm antippen = auswählen; mit gewähltem Bau-Turm drücken,
    // an die gewünschte Stelle ziehen und loslassen = bauen
    var placing = null;
    wrap.addEventListener('pointerdown', function (e) {
      if (!S || state !== 'playing') return;
      if (e.target.closest && e.target.closest('.overlay')) return;
      var raw = pointAt({ clientX: e.clientX, clientY: e.clientY, pointerType: 'mouse' });
      if (raw.x < 0 || raw.y < 0 || raw.x > N || raw.y > N) return;
      if (tapTower(raw.x, raw.y)) return;
      if (!S.armed) { S.selected = null; return; }
      placing = e.pointerId;
      hover = pointAt(e);
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* not available: moves still arrive while over the board */ }
    });
    wrap.addEventListener('pointermove', function (e) {
      if (placing === e.pointerId || e.pointerType === 'mouse') hover = pointAt(e);
    });
    wrap.addEventListener('pointerup', function (e) {
      if (placing !== e.pointerId) return;
      placing = null;
      var p = pointAt(e);
      if (S && state === 'playing') tryPlace(p.x, p.y);
      if (e.pointerType !== 'mouse') hover = null;
    });
    wrap.addEventListener('pointercancel', function () { placing = null; hover = null; });
    wrap.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && placing === null) hover = null; });
    document.addEventListener('pointerup', function () {
      setTimeout(function () {
        var a = document.activeElement;
        if (a && a.name === 'td-map') a.blur();
      }, 30);
    });

    document.addEventListener('keydown', function (e) {
      if (!A.is('td') || e.ctrlKey || e.metaKey || e.altKey) return;
      var tg = e.target;
      if (tg && (tg.type === 'text' || tg.type === 'range')) return;
      if (anyPanelOpen()) return;
      var code = e.code;
      var m = /^(Digit|Numpad)([1-4])$/.exec(code);
      if (m) {
        if (S && state === 'playing') { S.selected = null; S.armed = TOWER_KEYS[+m[2] - 1]; }
        return;
      }
      if (code === 'Space' || code === 'Enter') {
        if (tg && tg.closest && tg.closest('button, input, summary')) return;
        e.preventDefault();
        if (state === 'playing') startWave();
        else if (state === 'paused') togglePause();
        else start();
      } else if (code === 'KeyP') {
        if (state === 'playing' || state === 'paused') togglePause();
      } else if (!S || state !== 'playing') {
        return;
      } else if (code === 'Escape') {
        S.selected = null; S.armed = null;
      } else if (code === 'KeyU') {
        upgrade(S.selected);
      } else if (code === 'KeyS' || code === 'Delete' || code === 'Backspace') {
        if (S.selected) { e.preventDefault(); sell(S.selected); }
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && A.is('td')) pauseForPanel();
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

  var TD_ICON = '<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M3 42h42" stroke="#2b3957" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M3 42h42" stroke="#8c99b3" stroke-width="1.4" stroke-dasharray="3 6" opacity=".5"/>' +
    '<circle cx="12" cy="42" r="3.6" fill="#ff5d73"/>' +
    '<path d="M25 37V19h-3v-7h4v3h3v-3h4v3h3v-3h4v7h-3v18z" fill="#3ddbc0"/>' +
    '<rect x="30" y="28" width="5" height="9" rx="2.5" fill="#0e1420"/>' +
    '<path d="M25 24 14 38" stroke="#ffb84d" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="1 4"/>' +
    '<circle cx="35" cy="21" r="1.8" fill="#0e1420"/></svg>';

  A.register({
    id: 'td',
    title: 'Tower Defense',
    blurb: 'Bau Türme und halte die Wellen auf',
    icon: TD_ICON,
    record: function () {
      var top = 0;
      MAP_KEYS.forEach(function (k) { top = Math.max(top, A.scores.best('td-' + k)); });
      return top;
    },
    init: init,
    enter: enter,
    leave: leave,
    pause: pauseForPanel
  });
})();
