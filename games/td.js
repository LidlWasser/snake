/* Tower Defense: Türme neben den Weg bauen und die Wellen aufhalten.
   Gezeichnet wird in Feld-Einheiten (1 = ein Feld), die Logik läuft in festen 1/60-Sekunden-Schritten. */
(function () {
  'use strict';

  var A = window.Arcade;
  if (!A) return;
  // Soundeffekte über die gemeinsame Sound-Engine (Lautstärke wie in Snake)
  function snd(name, arg) { if (A.sfx) A.sfx(name, arg); }

  var N = 14;                 // Spielfeld: N x N Felder
  var TAU = Math.PI * 2;
  var STEP = 1 / 60;
  // Startgold und Leben hängen von der Schwierigkeitsstufe ab (DIFFS)
  var SELL_RATE = 0.7;        // so viel Gold gibt ein Verkauf zurück (frisch gebaut: alles)

  /* ---------- Karten ----------
     way = Eckpunkte des Wegs (Spalte, Zeile). Der erste Punkt liegt außerhalb des Felds,
     der letzte ist das Feld mit der Basis. Die Strecken verlaufen immer gerade.
     Jede Karte hat außerdem eine Landschaft mit Hindernissen, evtl. einem See und Hügeln.
     Alles Zufällige hängt nur vom Seed ab: gleicher Code = gleiche Karte. */

  var MAPS = {
    schlange: {
      name: 'Schlange', biome: 'wiese', seed: 1101,
      way: [[-1, 1], [12, 1], [12, 5], [1, 5], [1, 9], [12, 9], [12, 12], [13, 12]],
      text: 'Drei breite Bahnen im Zickzack mit viel Platz dazwischen.'
    },
    spirale: {
      name: 'Spirale', biome: 'schnee', seed: 2202,
      way: [[-1, 0], [13, 0], [13, 13], [0, 13], [0, 2], [11, 2], [11, 11], [2, 11], [2, 4], [9, 4], [9, 9]],
      text: 'Ein langer Weg nach innen mit vielen Plätzen zwischen den Bahnen.'
    },
    kreuz: {
      name: 'Kreuzweg', biome: 'wueste', seed: 3303,
      way: [[-1, 1], [12, 1], [12, 7], [1, 7], [1, 12], [7, 12], [7, 0]],
      text: 'Der Weg kreuzt sich zweimal. Türme an den Kreuzungen treffen alles doppelt.'
    },
    zufall: {
      name: 'Zufall', seed: null, // wird gewürfelt oder per Code geladen
      text: 'Jede Karte ist anders: Weg, Landschaft, Hindernisse und Hügel. Mit 🎲 würfelst du eine neue, mit einem Code lädst du eine bestimmte.'
    }
  };
  var MAP_KEYS = ['schlange', 'spirale', 'kreuz', 'zufall'];
  var pathCache = {};

  var BIOMES = {
    wiese: {
      ground: '#4b7a3f', ground2: '#578a49', ground3: '#41703a', edge: '#5e4a2e', path: '#b0905f', dash: 'rgba(255,244,220,0.4)',
      hill: '#86a85c', hillEdge: '#5f8240', water: '#3d7fb0', water2: '#62a3d1',
      obst: ['tree', 'tree', 'bush', 'rock'], deco: 'grass',
      adj: ['Grüne', 'Sonnige', 'Stille', 'Wilde', 'Weite'], noun: ['Wiese', 'Lichtung', 'Weide', 'Aue', 'Talwiese']
    },
    wueste: {
      ground: '#d2b07a', ground2: '#dcbd8a', ground3: '#c6a26c', edge: '#8c6a3d', path: '#ead6a8', dash: 'rgba(120,85,40,0.35)',
      hill: '#c49058', hillEdge: '#9c6c3a', water: '#2f9fb3', water2: '#5cc3d1',
      obst: ['cactus', 'cactus', 'rock', 'rock'], deco: 'pebble',
      adj: ['Heiße', 'Staubige', 'Goldene', 'Trockene', 'Flirrende'], noun: ['Wüste', 'Düne', 'Oase', 'Schlucht', 'Senke']
    },
    schnee: {
      ground: '#e3ebf2', ground2: '#f1f5f9', ground3: '#d5e0ea', edge: '#8296a8', path: '#b9c8d6', dash: 'rgba(60,80,100,0.3)',
      hill: '#c8d6e3', hillEdge: '#8fa6bb', water: '#8cc3e6', water2: '#c4e3f5',
      obst: ['pine', 'pine', 'ice', 'rock'], deco: 'flake',
      adj: ['Frostige', 'Eisige', 'Weiße', 'Kalte', 'Verschneite'], noun: ['Tundra', 'Gletscherzunge', 'Schlucht', 'Ebene', 'Bucht']
    },
    lava: {
      ground: '#2e1c18', ground2: '#3a241e', ground3: '#261612', edge: '#120807', path: '#5b3b2c', dash: 'rgba(255,140,60,0.35)',
      hill: '#5a3a30', hillEdge: '#3a221c', water: '#ff6a1a', water2: '#ffc14d',
      obst: ['lavarock', 'lavarock', 'crystal', 'rock'], deco: 'ember',
      adj: ['Glühende', 'Brennende', 'Dunkle', 'Feurige', 'Rauchende'], noun: ['Kluft', 'Esse', 'Caldera', 'Ebene', 'Schmiede']
    },
    nacht: {
      ground: '#18222f', ground2: '#1d2938', ground3: '#141d28', edge: '#2c3a52', path: '#2a3a55', dash: 'rgba(160,180,220,0.3)',
      hill: '#2c3b52', hillEdge: '#3d5272', water: '#24477a', water2: '#3e6aa8',
      obst: ['ruin', 'mushroom', 'rock', 'tree'], deco: 'firefly',
      adj: ['Stille', 'Dunkle', 'Neblige', 'Verlassene', 'Mondhelle'], noun: ['Nacht', 'Ruine', 'Heide', 'Senke', 'Lichtung']
    }
  };
  var BIOME_KEYS = ['wiese', 'wueste', 'schnee', 'lava', 'nacht'];

  /* Seed und Code: 5 Zeichen aus 32 gut lesbaren Zeichen (ohne 0, 1, I, O) */
  var CODE_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  var SEED_MAX = Math.pow(32, 5);
  function codeFromSeed(s) {
    var c = '';
    for (var i = 0; i < 5; i++) { c = CODE_ABC.charAt(s % 32) + c; s = Math.floor(s / 32); }
    return c;
  }
  function seedFromCode(code) {
    code = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0');
    if (code.length !== 5) return null;
    var s = 0;
    for (var i = 0; i < 5; i++) {
      var k = CODE_ABC.indexOf(code.charAt(i));
      if (k < 0) return null;
      s = s * 32 + k;
    }
    return s;
  }
  // kleiner, schneller Zufallsgenerator mit Startwert (mulberry32)
  function rngFrom(seed) {
    var a = (seed * 2654435761) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(rng, list) { return list[Math.floor(rng() * list.length)]; }

  // Lage der Bahnen auf einer Achse: Abstand 2 (ein freies Feld) oder 3 (zwei freie Felder)
  function axis(rng) {
    for (;;) {
      var xs = [rng() < 0.5 ? 0 : 1];
      for (;;) {
        var nx = xs[xs.length - 1] + (rng() < 0.35 ? 3 : 2);
        if (nx > N - 1) break;
        xs.push(nx);
      }
      if (xs.length >= 5) return xs;
    }
  }

  var DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // rechts, unten, links, oben
  var STYLES = {
    frei: { minCorners: 5 },
    gerade: { minCorners: 4 },
    kurvig: { minCorners: 10 },
    schnecke: { minCorners: 5 }
  };
  var STYLE_KEYS = ['frei', 'gerade', 'kurvig', 'schnecke'];

  var MIN_LEN = 36, MAX_LEN = 80;   // Weglänge in Feldern (vom Rand bis zur Basis)

  /* Weg: Pfad auf dem groben Gitter aus xs × ys, von einer Wand zur Basis an einer Wand.
     Zwischen zwei Bahnen liegt immer mindestens ein freies Feld. Kreuzungen sind selten erlaubt
     (meist keine, manchmal eine, selten zwei) und immer rechtwinklig mitten durch eine Gerade. */
  function randomWay(rng, style) {
    var rc = rng();
    // ergibt etwa: drei Viertel ohne Kreuzung, gut jede fünfte mit einer, etwa jede 20. mit zwei
    var maxCross = rc < 0.65 ? 0 : (rc < 0.8 ? 1 : 2);
    for (var attempt = 0; attempt < 400; attempt++) {
      var xs = axis(rng), ys = axis(rng), MX = xs.length, MY = ys.length;
      var side = Math.floor(rng() * 4);   // 0 links, 1 rechts, 2 oben, 3 unten
      var start, inward;
      if (side === 0) { start = [0, Math.floor(rng() * MY)]; inward = 0; }
      else if (side === 1) { start = [MX - 1, Math.floor(rng() * MY)]; inward = 2; }
      else if (side === 2) { start = [Math.floor(rng() * MX), 0]; inward = 1; }
      else { start = [Math.floor(rng() * MX), MY - 1]; inward = 3; }
      var entryLen = side === 0 ? xs[start[0]] + 1 : side === 1 ? N - xs[start[0]] : side === 2 ? ys[start[1]] + 1 : N - ys[start[1]];
      var target = MIN_LEN + Math.floor(rng() * (MAX_LEN - MIN_LEN - 8));
      var idx = {}, crossAt = {}, path = [start], cross = 0, budget = 6000, turnSide = rng() < 0.5 ? 1 : 3;
      var key = function (n) { return n[0] + ',' + n[1]; };
      idx[key(start)] = 0;
      var stepLen = function (a, b) { return Math.abs(xs[b[0]] - xs[a[0]]) + Math.abs(ys[b[1]] - ys[a[1]]); };
      var onBorder = function (n) { return n[0] === 0 || n[1] === 0 || n[0] === MX - 1 || n[1] === MY - 1; };
      var inside = function (n) { return n[0] >= 0 && n[1] >= 0 && n[0] < MX && n[1] < MY; };
      // Knoten j wird geradeaus durchlaufen, und zwar quer zu Richtung d
      var straightAcross = function (j, d) {
        if (j <= 0 || j >= path.length - 1) return false;
        var a = path[j - 1], n = path[j], b = path[j + 1];
        var horiz = a[1] === n[1] && b[1] === n[1], vert = a[0] === n[0] && b[0] === n[0];
        var dHoriz = DIRS[d][1] === 0;
        return (horiz && !dHoriz) || (vert && dHoriz);
      };
      var ok = (function dfs(prevDir, len) {
        var cur = path[path.length - 1];
        if (len >= target && path.length > 3 && onBorder(cur) && !crossAt[key(cur)]) return true;
        if (len > MAX_LEN - 3) return false;
        if (--budget <= 0) return false;
        var order;
        if (prevDir < 0) order = [inward];
        else if (style === 'gerade') order = rng() < 0.8 ? [prevDir, (prevDir + 1) % 4, (prevDir + 3) % 4] : [(prevDir + 1) % 4, prevDir, (prevDir + 3) % 4];
        else if (style === 'kurvig') order = rng() < 0.85 ? [(prevDir + 1) % 4, (prevDir + 3) % 4, prevDir] : [prevDir, (prevDir + 1) % 4, (prevDir + 3) % 4];
        else if (style === 'schnecke') order = [prevDir, (prevDir + turnSide) % 4, (prevDir + 4 - turnSide) % 4];
        else order = rng() < 0.45 ? [prevDir, (prevDir + 1) % 4, (prevDir + 3) % 4] : [(prevDir + 1) % 4, (prevDir + 3) % 4, prevDir];
        if (style !== 'schnecke' && prevDir >= 0 && order.length === 3 && rng() < 0.5) { var tmp = order[1]; order[1] = order[2]; order[2] = tmp; }
        for (var k = 0; k < order.length; k++) {
          var dI = order[k], n = [cur[0] + DIRS[dI][0], cur[1] + DIRS[dI][1]];
          if (!inside(n)) continue;
          var j = idx[key(n)];
          if (j === undefined) {
            idx[key(n)] = path.length;
            path.push(n);
            if (dfs(dI, len + stepLen(cur, n))) return true;
            path.pop();
            delete idx[key(n)];
            continue;
          }
          // Kreuzung: nur wenn noch erlaubt, quer durch eine gerade Strecke und gerade weiter
          if (cross >= maxCross || crossAt[key(n)] || !straightAcross(j, dI) || rng() < 0.4) continue;
          var n2 = [n[0] + DIRS[dI][0], n[1] + DIRS[dI][1]];
          if (!inside(n2) || idx[key(n2)] !== undefined) continue;
          cross++; crossAt[key(n)] = true;
          path.push(n); path.push(n2); idx[key(n2)] = path.length - 1;
          if (dfs(dI, len + stepLen(cur, n) + stepLen(n, n2))) return true;
          path.pop(); path.pop(); delete idx[key(n2)]; delete crossAt[key(n)]; cross--;
        }
        return false;
      })(-1, entryLen);
      if (!ok) continue;

      var cells = path.map(function (p) { return [xs[p[0]], ys[p[1]]]; });
      var c0 = cells[0];
      var entry = side === 0 ? [-1, c0[1]] : side === 1 ? [N, c0[1]] : side === 2 ? [c0[0], -1] : [c0[0], N];
      // Ende: vom letzten Randknoten geradeaus bis an die Wand, dort steht die Basis
      var last = path[path.length - 1], lc = cells[cells.length - 1], walls = [];
      if (last[0] === 0) walls.push([0, lc[1]]);
      if (last[0] === MX - 1) walls.push([N - 1, lc[1]]);
      if (last[1] === 0) walls.push([lc[0], 0]);
      if (last[1] === MY - 1) walls.push([lc[0], N - 1]);
      var base = walls[Math.floor(rng() * walls.length)];
      if (base[0] !== lc[0] || base[1] !== lc[1]) cells.push(base);

      var way = [entry];
      for (var i = 0; i < cells.length; i++) {
        var prev = way[way.length - 1], next = cells[i + 1];
        if (next && ((prev[0] === cells[i][0] && cells[i][0] === next[0]) || (prev[1] === cells[i][1] && cells[i][1] === next[1]))) continue;
        way.push(cells[i]);
      }
      var corners = way.length - 2, len = 0;
      for (var m = 1; m < way.length; m++) len += Math.abs(way[m][0] - way[m - 1][0]) + Math.abs(way[m][1] - way[m - 1][1]);
      if (corners < STYLES[style].minCorners || len < MIN_LEN || len > MAX_LEN) continue;
      return way;
    }
    return MAPS.schlange.way; // Notfall, praktisch nie
  }

  /* Gelände: See, Hindernisse, Hügel und Deko, nur abhängig vom Seed */
  function makeTerrain(rng, path, biomeKey) {
    var B = BIOMES[biomeKey];
    var blocked = {}, i, c, r, tries;
    function key(cc, rr) { return cc + ',' + rr; }
    function free(cc, rr) {
      return cc >= 0 && rr >= 0 && cc < N && rr < N && !path.cells[rr * N + cc] && !blocked[key(cc, rr)] &&
        !(cc === path.base.c && rr === path.base.r);
    }
    var water = [], obstacles = [], hills = [], deco = [];

    // ein See (bzw. Lavapool) mit 3–7 Feldern, nicht immer
    if (rng() < 0.65) {
      for (tries = 0; tries < 40 && !water.length; tries++) {
        c = Math.floor(rng() * N); r = Math.floor(rng() * N);
        if (!free(c, r)) continue;
        var size = 3 + Math.floor(rng() * 5), lake = [[c, r]];
        blocked[key(c, r)] = true;
        for (var g = 0; g < 30 && lake.length < size; g++) {
          var from = lake[Math.floor(rng() * lake.length)], d = DIRS[Math.floor(rng() * 4)];
          var nc = from[0] + d[0], nr = from[1] + d[1];
          if (!free(nc, nr)) continue;
          blocked[key(nc, nr)] = true;
          lake.push([nc, nr]);
        }
        water = lake;
      }
    }

    // Hügel: freie Felder in sinnvoller Entfernung zum Weg, nicht zu dicht beieinander
    var wantHills = 3 + Math.floor(rng() * 3);
    for (var pass = 0; pass < 2 && hills.length < wantHills; pass++) {
      for (tries = 0; tries < 400 && hills.length < wantHills; tries++) {
        c = Math.floor(rng() * N); r = Math.floor(rng() * N);
        if (!free(c, r)) continue;
        var dp = distToPath(path, c + 0.5, r + 0.5);
        if (dp < 1 || dp > (pass ? 4.5 : 3.2)) continue;
        var near = false;
        for (i = 0; i < hills.length; i++) {
          var hx = hills[i].x - (c + 0.5), hy = hills[i].y - (r + 0.5);
          if (hx * hx + hy * hy < (pass ? 2.2 : 3.2) * (pass ? 2.2 : 3.2)) near = true;
        }
        if (near) continue;
        blocked[key(c, r)] = true;
        hills.push({ x: c + 0.5, y: r + 0.5, r: 0.58 });
      }
    }

    // Hindernisse: Bäume, Felsen, Kakteen … (blockieren das Bauen)
    var wantObst = 7 + Math.floor(rng() * 7);
    for (tries = 0; tries < 300 && obstacles.length < wantObst; tries++) {
      c = Math.floor(rng() * N); r = Math.floor(rng() * N);
      if (!free(c, r)) continue;
      // nicht direkt neben einen Hügel, sonst ist er kaum erreichbar zu sehen
      blocked[key(c, r)] = true;
      obstacles.push({
        x: c + 0.5 + (rng() - 0.5) * 0.3, y: r + 0.5 + (rng() - 0.5) * 0.3,
        r: 0.34 + rng() * 0.1, kind: pick(rng, B.obst), s: rng()
      });
    }

    // Deko: blockiert nichts
    var wantDeco = 30 + Math.floor(rng() * 20);
    for (i = 0; i < wantDeco; i++) {
      var x = rng() * N, y = rng() * N;
      if (path.cells[Math.min(N - 1, Math.floor(y)) * N + Math.min(N - 1, Math.floor(x))]) continue;
      deco.push({ x: x, y: y, s: rng(), t: rng() * 6.28 });
    }
    // Bodenflecken für eine lebendige Fläche
    var blots = [];
    for (i = 0; i < 26; i++) blots.push({ x: rng() * N, y: rng() * N, r: 0.6 + rng() * 1.6, dark: rng() < 0.5 });

    growHills(hills, path, water, obstacles);
    return { water: water, obstacles: obstacles, hills: hills, deco: deco, blots: blots };
  }

  /* Hügel zu kleinen Flächen (Plateaus) erweitern, auf denen Hügel-Truppen frei stehen.
     Bewusst ohne Zufallszahlen: Größe und Form hängen nur von der Lage ab. So bleiben Weg,
     Hindernisse und Wasser bestehender Karten-Codes exakt gleich, nur die Hügel wachsen. */
  function growHills(hills, path, water, obstacles) {
    var used = {}, i, k;
    function key(c, r) { return c + ',' + r; }
    for (i = 0; i < water.length; i++) used[key(water[i][0], water[i][1])] = true;
    for (i = 0; i < obstacles.length; i++) used[key(Math.floor(obstacles[i].x), Math.floor(obstacles[i].y))] = true;
    for (i = 0; i < hills.length; i++) used[key(hills[i].x - 0.5, hills[i].y - 0.5)] = true;
    var NB = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (i = 0; i < hills.length; i++) {
      var h = hills[i], c0 = h.x - 0.5, r0 = h.y - 0.5;
      var size = 2 + ((c0 * 7 + r0 * 13 + c0 * r0) % 4);     // 2–5 Felder
      h.cells = [[c0, r0]];
      for (var grow = 0; grow < 3 && h.cells.length < size; grow++) {
        for (k = 0; k < NB.length && h.cells.length < size; k++) {
          // reihum von den bisherigen Feldern aus wachsen, erst gerade Nachbarn, dann diagonale
          var from = h.cells[(k + grow) % h.cells.length];
          var c = from[0] + NB[(k + c0 + r0) % 4 + (k >= 4 ? 4 : 0)][0], r = from[1] + NB[(k + c0 + r0) % 4 + (k >= 4 ? 4 : 0)][1];
          if (c < 0 || r < 0 || c >= N || r >= N || used[key(c, r)] || path.cells[r * N + c]) continue;
          if (c === path.base.c && r === path.base.r) continue;
          if (distToPath(path, c + 0.5, r + 0.5) < 1) continue;
          // diagonale Felder nur, wenn sie an ein gerades Nachbarfeld der Fläche grenzen (keine Ecken-Brücken)
          var touches = false;
          for (var q = 0; q < h.cells.length; q++) if (Math.abs(h.cells[q][0] - c) + Math.abs(h.cells[q][1] - r) === 1) touches = true;
          if (!touches) continue;
          used[key(c, r)] = true;
          h.cells.push([c, r]);
        }
      }
      // Mittelpunkt der Fläche (für Markierungen)
      var sx = 0, sy = 0;
      for (k = 0; k < h.cells.length; k++) { sx += h.cells[k][0] + 0.5; sy += h.cells[k][1] + 0.5; }
      h.cx = sx / h.cells.length; h.cy = sy / h.cells.length;
      h.set = {};
      for (k = 0; k < h.cells.length; k++) h.set[key(h.cells[k][0], h.cells[k][1])] = true;
    }
  }

  function mapName(rng, biomeKey) {
    var B = BIOMES[biomeKey];
    return pick(rng, B.adj) + ' ' + pick(rng, B.noun);
  }

  // Zufallskarte: Seed festlegen (neu würfeln oder aus Code)
  function setRandomSeed(seed) {
    MAPS.zufall.seed = seed;
    A.lsSet('arcade-td-seed', seed);
    delete pathCache.zufall;
  }
  function rerollRandom() { setRandomSeed(Math.floor(Math.random() * SEED_MAX)); }

  /* Aus den Eckpunkten (Feldmitten) eine weiche Linie machen:
     - jede Ecke wird zu einem Bogen (Bézier mit der Ecke als Kontrollpunkt), Radius bis 1 Feld,
       höchstens die halbe Länge der angrenzenden Strecken, damit Bögen sich nie überlappen
     - lange Geraden schlängeln sich leicht (Ausschlag max. 0,18 Felder, damit zwischen zwei Bahnen
       weiterhin Türme passen); Geraden mit einer Kreuzung bleiben gerade */
  function smoothPath(way, round, wiggle) {
    var P = way.map(function (w) { return { x: w[0] + 0.5, y: w[1] + 0.5 }; });
    var n = P.length, i, j;
    // Felder, über die der Weg zweimal läuft (Kreuzungen)
    var count = {}, crossSeg = [];
    function cellsOf(a, b, fn) {
      var sx = Math.sign(b[0] - a[0]), sy = Math.sign(b[1] - a[1]), x = a[0], y = a[1];
      for (;;) { fn(x + ',' + y); if (x === b[0] && y === b[1]) break; x += sx; y += sy; }
    }
    for (i = 1; i < n; i++) cellsOf(way[i - 1], way[i], function (k) { count[k] = (count[k] || 0) + 1; });
    for (i = 1; i < n; i++) {
      var hasCross = false;
      cellsOf(way[i - 1], way[i], function (k) { if (count[k] > 2 || (count[k] > 1 && k !== way[i - 1].join(',') && k !== way[i].join(','))) hasCross = true; });
      crossSeg[i - 1] = hasCross;
    }
    function len(a, b) { return Math.abs(b.x - a.x) + Math.abs(b.y - a.y); }
    var r = [0];
    for (j = 1; j < n - 1; j++) r[j] = round * Math.min(1, len(P[j - 1], P[j]) / 2, len(P[j], P[j + 1]) / 2);
    r[n - 1] = 0;

    var out = [{ x: P[0].x, y: P[0].y }];
    for (i = 0; i < n - 1; i++) {
      var A = P[i], B = P[i + 1], L = len(A, B);
      var ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
      var s0 = r[i], s1 = L - r[i + 1];
      var S = { x: A.x + ux * s0, y: A.y + uy * s0 }, E = { x: A.x + ux * s1, y: A.y + uy * s1 };
      if (i > 0) out.push(S);
      var straight = s1 - s0;
      if (wiggle > 0 && straight >= 4 && !crossSeg[i]) {
        // ganze Zahl Halbwellen, damit die Welle an beiden Enden bei 0 ist
        var half = Math.max(1, Math.round(straight / 2.6));
        var steps = Math.ceil(straight / 0.2);
        for (j = 1; j < steps; j++) {
          var s = straight * j / steps, off = wiggle * Math.sin(Math.PI * half * s / straight);
          out.push({ x: S.x + ux * s - uy * off, y: S.y + uy * s + ux * off });
        }
      }
      if (i + 1 < n - 1) {
        // Bogen um die Ecke B, vom Ende dieser Strecke zum Anfang der nächsten
        out.push(E);
        var C = P[i + 2], L2 = len(B, C), vx = (C.x - B.x) / L2, vy = (C.y - B.y) / L2;
        var S2 = { x: B.x + vx * r[i + 1], y: B.y + vy * r[i + 1] };
        for (j = 1; j < 10; j++) {
          var t = j / 10, a1 = (1 - t) * (1 - t), b1 = 2 * (1 - t) * t, c1 = t * t;
          out.push({ x: a1 * E.x + b1 * B.x + c1 * S2.x, y: a1 * E.y + b1 * B.y + c1 * S2.y });
        }
      } else {
        out.push({ x: B.x, y: B.y });
      }
    }
    // doppelte Punkte entfernen (Strecke 0 würde die Richtung verfälschen)
    var clean = [out[0]];
    for (i = 1; i < out.length; i++) {
      var q = clean[clean.length - 1];
      if (Math.abs(out[i].x - q.x) + Math.abs(out[i].y - q.y) > 1e-6) clean.push(out[i]);
    }
    return clean;
  }

  function buildPath(key) {
    if (key === 'zufall' && MAPS.zufall.seed === null) {
      var saved = A.lsGet('arcade-td-seed', null);
      if (typeof saved === 'number' && saved >= 0 && saved < SEED_MAX) MAPS.zufall.seed = saved; else rerollRandom();
    }
    if (pathCache[key]) return pathCache[key];
    var M = MAPS[key];
    var rng = rngFrom(M.seed);
    var biome, style, way, name;
    if (key === 'zufall') {
      biome = pick(rng, BIOME_KEYS);
      style = pick(rng, STYLE_KEYS);
      way = randomWay(rng, style);
      name = mapName(rng, biome);
    } else {
      biome = M.biome; way = M.way; name = M.name; style = null;
    }
    // Form: wie rund die Kurven sind und ob lange Geraden sich schlängeln
    var round = key === 'zufall' ? 0.55 + 0.45 * rng() : 0.85;
    var wiggle = key === 'zufall' ? (rng() < 0.4 ? 0 : 0.1 + 0.08 * rng()) : 0;
    var pts = smoothPath(way, round, wiggle);
    var cum = [0], ang = [], i;
    for (i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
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
    var p = {
      pts: pts, cum: cum, ang: ang, total: cum[cum.length - 1], cells: cells, base: { c: last[0], r: last[1] },
      biome: biome, style: style, name: name, code: key === 'zufall' ? codeFromSeed(M.seed) : null
    };
    p.terrain = makeTerrain(rng, p, biome);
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

  /* ---------- Türme und Gegner ----------
     Jeder Turm beantwortet bei jedem Gegner drei Fragen (siehe canTarget):
       1. Erreiche ich ihn?  air     – trifft Flieger (alle Hügel-Truppen tun das automatisch)
       2. Sehe ich ihn?      thermal – Thermalsicht, nur damit sieht man Geister
       3. Schade ich ihm?    dmgType – 'normal' (Geschosse) oder 'blast' (Explosion/chemisch);
                             gepanzerte Gegner nehmen nur 'blast'-Schaden */

  /* lv: Stufen des Turms (unterschiedlich viele je Turm). Jede Stufe enthält alle Werte; gain sagt,
     was das Upgrade bringt. Fähigkeiten pro Stufe:
       thermal  Thermalsicht (sieht Geister)
       pierce   Durchschuss: trifft zusätzlich den nächsten Gegner hinter dem Ziel
       burn     Brandfläche nach der Explosion { dps, t, r } – Feuer zählt als chemisch (trifft Gepanzerte)
       nova     Frostwelle: bremst alle Gegner in Reichweite auf einmal statt einem Ziel
       blast    Sprenggeschosse: der Schaden zählt als Explosion (trifft Gepanzerte) */
  var TOWERS = {
    arrow: {
      name: 'Pfeilturm', short: 'Pfeil', color: '#3ddbc0', cost: 50, info: 'Schnell und günstig', dmgType: 'normal', air: true,
      lv: [
        { dmg: 7, rate: 0.5, range: 2.3 },
        { dmg: 11, rate: 0.45, range: 2.6, cost: 55, gain: 'Mehr Schaden und Reichweite' },
        { dmg: 14, rate: 0.36, range: 2.7, cost: 90, thermal: true, gain: 'Thermalsicht und schneller' },
        { dmg: 22, rate: 0.34, range: 2.9, cost: 150, thermal: true, pierce: 1, gain: 'Durchschuss: trifft auch den Gegner dahinter, mehr Schaden' }
      ]
    },
    cannon: {
      name: 'Kanone', short: 'Kanone', color: '#ffb84d', cost: 100, info: 'Explosion trifft mehrere Gegner, auch gepanzerte', dmgType: 'blast',
      lv: [
        { dmg: 24, rate: 1.5, range: 2.3, splash: 0.85 },
        { dmg: 40, rate: 1.4, range: 2.5, splash: 1.0, cost: 90, gain: 'Mehr Schaden und größere Explosion' },
        { dmg: 58, rate: 1.3, range: 2.7, splash: 1.1, cost: 140, gain: 'Schneller und mehr Schaden' },
        { dmg: 80, rate: 1.25, range: 2.8, splash: 1.2, cost: 200, burn: { dps: 12, t: 2.5, r: 0.75 }, gain: 'Brandbombe: hinterlässt kurz eine Feuerfläche' }
      ]
    },
    frost: {
      name: 'Frostturm', short: 'Frost', color: '#8ceeff', cost: 75, info: 'Bremst Gegner aus', dmgType: 'normal',
      lv: [
        { dmg: 3, rate: 0.9, range: 2.0, slow: 0.35, slowT: 1.2 },
        { dmg: 5, rate: 0.8, range: 2.2, slow: 0.45, slowT: 1.5, cost: 60, gain: 'Bremst stärker und länger, mehr Reichweite' },
        { dmg: 6, rate: 2.0, range: 2.2, slow: 0.4, slowT: 1.1, cost: 130, nova: true, gain: 'Frostwelle: bremst alle Gegner in Reichweite auf einmal – auch gepanzerte' }
      ]
    },
    sniper: {
      name: 'Scharfschütze', short: 'Sniper', color: '#ff5d73', cost: 180, info: 'Weit und stark, aber teuer. Nur auf Hügeln', dmgType: 'normal', hill: true,
      lv: [
        { dmg: 55, rate: 2.2, range: 4.0 },
        { dmg: 90, rate: 2.0, range: 4.4, cost: 160, gain: 'Mehr Schaden und Reichweite' },
        { dmg: 130, rate: 1.7, range: 4.7, cost: 230, gain: 'Lädt schneller nach, mehr Schaden' },
        { dmg: 180, rate: 1.7, range: 5.0, cost: 320, blast: true, gain: 'Sprenggeschosse: trifft auch gepanzerte Gegner' }
      ]
    }
  };
  /* Aufklärer: Hilfs-Truppe ohne eigenen Angriff (support). Türme in seinem Radius bekommen
     Thermalsicht. max = wie viele davon auf einer Karte stehen dürfen. */
  TOWERS.scout = {
    name: 'Aufklärer', short: 'Aufklärer', color: '#b98cff', cost: 120, info: 'Gibt Türmen in seinem Radius Thermalsicht, greift selbst nicht an. Nur einer pro Karte, nur auf Hügeln',
    hill: true, support: true, max: 1,
    lv: [
      { range: 1.8 },
      { range: 2.4, cost: 90, gain: 'Größerer Radius' }
    ]
  };
  var TOWER_KEYS = ['arrow', 'cannon', 'frost', 'sniper', 'scout'];
  TOWER_KEYS.forEach(function (k) { if (TOWERS[k].hill && !TOWERS[k].support) TOWERS[k].air = true; });
  // Fähigkeiten für das Turm-Menü (Name + Erklärung)
  var ABIL = {
    air:     { name: 'Luftabwehr',      text: 'trifft auch Flieger' },
    blast:   { name: 'Explosiv',        text: 'schadet auch Gepanzerten' },
    thermal: { name: 'Thermalsicht',    text: 'sieht und trifft Geister' },
    pierce:  { name: 'Durchschuss',     text: 'trifft auch den Gegner dahinter' },
    burn:    { name: 'Brandbombe',      text: 'hinterlässt kurz eine Feuerfläche' },
    nova:    { name: 'Frostwelle',      text: 'bremst alle Gegner in Reichweite, auch gepanzerte' },
    splash:  { name: 'Flächenschaden',  text: 'die Explosion trifft mehrere Gegner' },
    slow:    { name: 'Verlangsamen',    text: 'bremst getroffene Gegner' },
    hill:    { name: 'Hügel-Truppe',    text: 'steht nur auf Hügeln' },
    support: { name: 'Aufklärung',      text: 'Türme im Radius bekommen Thermalsicht' },
    single:  { name: 'Einzelstück',     text: 'nur einer pro Karte' },
    scouted: { name: 'Thermalsicht',    text: 'durch den Aufklärer' }
  };
  // Liste der Fähigkeiten eines Turms auf einer Stufe
  function towerAbils(type, lv) {
    var d = TOWERS[type], st = d.lv[lv], a = [];
    if (d.support) return ['support', 'hill', 'single'];
    if (d.air) a.push('air');
    if (d.hill) a.push('hill');
    if (st.splash) a.push('splash');
    if (st.slow && !st.nova) a.push('slow');
    if (d.dmgType === 'blast' || st.blast) a.push('blast');
    if (d.thermal || st.thermal) a.push('thermal');
    if (st.pierce) a.push('pierce');
    if (st.burn) a.push('burn');
    if (st.nova) a.push('nova');
    return a;
  }
  // was ein Turm auf einer Stufe kann, als kurzer Text für die Info-Zeile
  function towerTraits(type, lv) {
    var d = TOWERS[type], st = d.lv[lv || 0], a = [];
    if (d.support) return 'Hilfs-Truppe · gibt Thermalsicht';
    if (d.air) a.push('trifft Flieger');
    if (d.dmgType === 'blast' || st.blast) a.push('trifft Gepanzerte');
    if (d.thermal || st.thermal) a.push('Thermalsicht');
    if (st.pierce) a.push('Durchschuss');
    if (st.burn) a.push('Feuerfläche');
    if (st.nova) a.push('Frostwelle');
    return a.join(' · ');
  }
  var TARGETS = ['first', 'strong', 'weak'];
  var TARGET_LABEL = { first: 'Erster', strong: 'Stärkster', weak: 'Schwächster' };

  /* ---------- Gegner ----------
     Alle Gegner folgen demselben Bauplan (Körper mit Umriss, Augen in Laufrichtung, Lebensleiste)
     und haben eine eigene Silhouette (shape). Fähigkeiten kommen aus dem Skill-Baukasten SKILLS
     (skills: [...] am Gegner, split: Anzahl der Brut). cost = Bedrohung für den Wellen-Generator. */
  var SKILLS = {
    fly:   { name: 'Flug',      text: 'schwebt über der Bahn – nur Türme mit Luftabwehr treffen' },
    ghost: { name: 'Geist',     text: 'unsichtbar – nur Türme mit Thermalsicht sehen ihn' },
    armor: { name: 'Panzerung', text: 'normale Geschosse prallen ab – nur Explosionen schaden' },
    heal:  { name: 'Heiler',    text: 'heilt Gegner in der Nähe' },
    split: { name: 'Teilt sich', text: 'zerfällt beim Tod in kleine Brut' },
    shield: { name: 'Schild',   text: 'ein Schild schluckt den ersten Schaden – egal welcher Art' },
    icy:   { name: 'Eisfest',   text: 'lässt sich nicht verlangsamen' }
  };
  var SKILL_KEYS = ['fly', 'ghost', 'armor', 'heal', 'split', 'shield', 'icy'];
  var ENEMIES = {
    bug:      { name: 'Krabbler',  hp: 20,  speed: 1.15, gold: 5,   pts: 10,  r: 0.27, color: '#e8556b', leak: 1,  cost: 1,   gap: 0.6,  shape: 'round' },
    runner:   { name: 'Flitzer',   hp: 13,  speed: 2.1,  gold: 5,   pts: 12,  r: 0.23, color: '#ffb84d', leak: 1,  cost: 1,   gap: 0.4,  shape: 'dart' },
    swarm:    { name: 'Schwärmer', hp: 7,   speed: 1.55, gold: 2,   pts: 4,   r: 0.17, color: '#6fd35b', leak: 1,  cost: 0.4, gap: 0.22, shape: 'round' },
    tank:     { name: 'Panzer',    hp: 95,  speed: 0.78, gold: 16,  pts: 35,  r: 0.36, color: '#7a6cf0', leak: 2,  cost: 5,   gap: 1.6,  shape: 'shell', skills: ['armor'] },
    splitter: { name: 'Brüter',    hp: 45,  speed: 0.95, gold: 9,   pts: 20,  r: 0.32, color: '#b96ee0', leak: 1,  cost: 3,   gap: 1.1,  shape: 'sac', skills: ['split'], split: 3 },
    mite:     { name: 'Brut',      hp: 6,   speed: 1.5,  gold: 1,   pts: 3,   r: 0.15, color: '#d89cf2', leak: 1,  cost: 0,   gap: 0.2,  shape: 'round' },
    healer:   { name: 'Heiler',    hp: 40,  speed: 0.95, gold: 10,  pts: 22,  r: 0.29, color: '#3fd1a0', leak: 1,  cost: 3,   gap: 1.2,  shape: 'round', skills: ['heal'] },
    flyer:    { name: 'Flieger',   hp: 24,  speed: 1.15, gold: 7,   pts: 16,  r: 0.25, color: '#5fb6ff', leak: 1,  cost: 2,   gap: 0.7,  shape: 'wing', skills: ['fly'] },
    stealth:  { name: 'Geist',     hp: 30,  speed: 1.35, gold: 8,   pts: 20,  r: 0.26, color: '#a99ee0', leak: 1,  cost: 2.5, gap: 0.7,  shape: 'ghost', skills: ['ghost'] },
    frostling:{ name: 'Frostling', hp: 26,  speed: 1.6,  gold: 7,   pts: 16,  r: 0.25, color: '#bfe9ff', leak: 1,  cost: 2,   gap: 0.6,  shape: 'dart', skills: ['icy'] },
    guard:    { name: 'Schildträger', hp: 50, speed: 0.9, gold: 12, pts: 26,  r: 0.31, color: '#4fa3ff', leak: 1,  cost: 3.5, gap: 1.2,  shape: 'round', skills: ['shield'], shieldPct: 0.8 },
    golem:    { name: 'Golem',     hp: 110, speed: 0.7,  gold: 18,  pts: 40,  r: 0.37, color: '#9aa0a8', leak: 2,  cost: 6,   gap: 2.0,  shape: 'block', skills: ['armor'] },
    phantom:  { name: 'Phantom',   hp: 34,  speed: 1.3,  gold: 12,  pts: 30,  r: 0.26, color: '#c4b5ff', leak: 2,  cost: 4,   gap: 1.0,  shape: 'wing', skills: ['fly', 'ghost'] },
    boss:     { name: 'Koloss',    hp: 480, speed: 0.62, gold: 150, pts: 400, r: 0.47, color: '#ff3df0', leak: 10, cost: 0,   gap: 4,    shape: 'boss', skills: ['armor'] },
    // Endbosse der Kampagne, einer je Stufe: riesig und langsam, NIE gepanzert, fliegend oder
    // dauerhaft getarnt – jeder Turm kann sie treffen. marks = Lebensgrenzen, an denen etwas passiert
    brood:    { name: 'Brutmutter',    hp: 2000, speed: 0.38, gold: 0, pts: 2500, r: 0.6,  color: '#d9a441', leak: 0, cost: 0, gap: 4, shape: 'brood', final: true, marks: [0.25, 0.5, 0.75] },
    titan:    { name: 'Lavatitan',     hp: 2500, speed: 0.35, gold: 0, pts: 3000, r: 0.62, color: '#ff8a3d', leak: 0, cost: 0, gap: 4, shape: 'titan', final: true, marks: [0.33, 0.66] },
    giant:    { name: 'Frostriese',    hp: 2600, speed: 0.33, gold: 0, pts: 3500, r: 0.64, color: '#9fd8ff', leak: 0, cost: 0, gap: 4, shape: 'giant', final: true, marks: [0.5], skills: ['icy'] },
    hydra:    { name: 'Schattenhydra', hp: 2400, speed: 0.3,  gold: 0, pts: 4000, r: 0.6,  color: '#6b46b8', leak: 0, cost: 0, gap: 4, shape: 'hydra', final: true, marks: [0.33, 0.66] }
  };
  // dunklere Umrissfarbe je Gegner
  (function () {
    Object.keys(ENEMIES).forEach(function (k) {
      var c = ENEMIES[k].color, n = parseInt(c.slice(1), 16);
      var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      ENEMIES[k].edge = 'rgb(' + Math.round(r * 0.42) + ',' + Math.round(g * 0.42) + ',' + Math.round(b * 0.42) + ')';
      // Skills auch als Schalter am Gegner (def.fly, def.ghost …), damit Abfragen kurz bleiben
      var sk = ENEMIES[k].skills = ENEMIES[k].skills || [];
      SKILL_KEYS.forEach(function (s) { if (s !== 'split') ENEMIES[k][s] = sk.indexOf(s) >= 0; });
    });
  })();
  function isBoss(t) { return t === 'boss' || !!ENEMIES[t].final; }
  function abilityText(t) {
    return ENEMIES[t].skills.map(function (s) { return SKILLS[s].name; }).join(', ');
  }
  // kurze Erklärung, wenn ein Gegner mit Fähigkeit zum ersten Mal auftaucht
  var INTRO = {
    tank: SKILLS.armor.text,
    splitter: SKILLS.split.text,
    healer: SKILLS.heal.text,
    flyer: SKILLS.fly.text,
    stealth: SKILLS.ghost.text,
    frostling: SKILLS.icy.text,
    guard: SKILLS.shield.text,
    golem: SKILLS.armor.text,
    phantom: 'fliegt und ist ein Geist',
    brood: 'Endboss! Wirft bei 3/4, 1/2 und 1/4 Leben Brut ab',
    titan: 'Endboss! Magmakruste bei 2/3, Verstärkung bei 1/3',
    giant: 'Endboss! Friert alle 8 s Türme in seiner Nähe ein',
    hydra: 'Endboss! Drei Köpfe, heilt sich ohne Beschuss, ruft am Ende Geister'
  };

  /* ---------- Schwierigkeitsstufen ----------
     unlock: ab welcher Welle ein Gegner auftauchen kann. Die Stufen überschneiden sich,
     jede höhere bringt eigene Gegner dazu. hp = Lebenszuwachs pro Welle. */
  var DIFFS = {
    leicht: {
      name: 'Leicht', boss: 'brood', rounds: 30, final: 6, gold: 260, hp: 1.12, budget: 0.85, speed: 0.95, coins: 0.5, summon: false,
      unlock: { bug: 1, runner: 2, swarm: 4, tank: 8 },
      text: 'Nur einfache Gegner und viel Gold. Münzen ×0,5.'
    },
    normal: {
      name: 'Normal', boss: 'titan', rounds: 40, final: 9, gold: 200, hp: 1.15, budget: 1, speed: 1, coins: 1, summon: false,
      unlock: { bug: 1, runner: 2, swarm: 4, tank: 6, splitter: 7, flyer: 9, frostling: 11, healer: 12, guard: 13 },
      text: 'Dazu Brüter, Flieger, Frostlinge, Heiler und Schildträger.'
    },
    schwer: {
      name: 'Schwer', boss: 'giant', rounds: 50, final: 12, gold: 180, hp: 1.17, budget: 1.2, speed: 1.05, coins: 1.5, summon: true,
      unlock: { bug: 1, runner: 2, swarm: 3, tank: 5, splitter: 6, flyer: 7, frostling: 7, stealth: 8, healer: 9, golem: 11, guard: 12 },
      text: 'Dazu Geister (nur mit Thermalsicht zu sehen) und gepanzerte Golems, der Koloss ruft Verstärkung. Münzen ×1,5.'
    },
    albtraum: {
      name: 'Albtraum', boss: 'hydra', rounds: 60, final: 16, gold: 170, hp: 1.19, budget: 1.4, speed: 1.1, coins: 2, summon: true,
      unlock: { bug: 1, runner: 1, swarm: 2, tank: 4, splitter: 4, flyer: 5, frostling: 5, stealth: 6, healer: 7, golem: 8, guard: 8, phantom: 12 },
      text: 'Alle Gegner, dazu Phantome (fliegende Geister). Münzen ×2.'
    }
  };
  var DIFF_KEYS = ['leicht', 'normal', 'schwer', 'albtraum'];

  // Lebenspunkte der Basis; ein durchgekommener Gegner zieht sein restliches Leben ab
  var BASE_HP = 100;

  /* Spielmodi. Kampagne: feste Rundenzahl je Stufe (rounds), am Ende der Titan.
     Gegner werden dort langsamer stärker (bis final-fach in der letzten Welle).
     Endlos: wie bisher, Leben wächst pro Welle um den Faktor hp, ohne Ende. */
  var MODES = { kampagne: { name: 'Kampagne' }, endlos: { name: 'Endlos' } };
  var MODE_KEYS = ['kampagne', 'endlos'];

  // Lebens-Faktor der Gegner in Welle w
  function hpMul(w, diff, mode) {
    var Dd = DIFFS[diff];
    if (mode !== 'kampagne') return Math.pow(Dd.hp, w - 1);
    var f = Math.min(1, Math.max(0, (w - 1) / (Dd.rounds - 1)));
    return Math.pow(Dd.final, Math.pow(f, 0.8));
  }

  // die Wege sind auf dem 14er-Feld rund 1,5-mal so lang wie auf dem alten 10er-Feld;
  // etwas schnellere Gegner halten die Schwierigkeit ungefähr gleich
  var SPEED_MUL = 1.25;

  /* Wellen-Themen: welche Gegner in welcher Welle bevorzugt vorkommen (Gewichte).
     Gezogen wird nur aus Gegnern, die auf der Stufe schon freigeschaltet sind. */
  var THEMES = [
    { bug: 3, runner: 2, swarm: 1, tank: 1, splitter: 1, healer: 1, flyer: 1, stealth: 1, golem: 1, phantom: 1, frostling: 1, guard: 1 },  // gemischt
    { runner: 4, bug: 2, flyer: 2, stealth: 2, phantom: 1, frostling: 2 },                                                       // Ansturm
    { tank: 3, golem: 3, healer: 2, bug: 1, splitter: 1, guard: 2 },                                                             // schwer
    { swarm: 5, bug: 1, splitter: 2, flyer: 2 },                                                                                 // Schwarm
    { splitter: 2, healer: 2, flyer: 2, stealth: 2, golem: 2, phantom: 2, bug: 1, guard: 2, frostling: 1 }                       // Spezial
  ];

  /* Zusammensetzung einer Welle: Liste von { t: Typ, at: Sekunden nach Wellenbeginn }.
     Feste Zufallszahlen je Welle und Stufe: dieselbe Welle ist in jeder Runde gleich. */
  var waveCache = {};
  function makeWave(w, diffKey, mode) {
    var ck = mode + ':' + diffKey + ':' + w;
    if (waveCache[ck]) return waveCache[ck].map(function (s) { return { t: s.t, at: s.at }; });
    var Dd = DIFFS[diffKey], rng = rngFrom(w * 7919 + DIFF_KEYS.indexOf(diffKey) * 104729 + 17);
    var q = [], at = 0;
    function add(t, n, gap) {
      for (var i = 0; i < n; i++) q.push({ t: t, at: at + i * gap });
      at += n * gap * 0.65 + 1.2;
    }
    function open(t) { return Dd.unlock[t] !== undefined && w >= Dd.unlock[t]; }
    var budget = (6 + 2.2 * (w - 1)) * Dd.budget;

    if (mode === 'kampagne' && w === Dd.rounds) {
      // letzte Welle: großes Gefolge, dann der Endboss der Stufe
      var guards = ['bug', 'tank', 'golem', 'healer', 'guard', 'runner'].filter(open);
      var per = budget * 0.7 / guards.length;
      guards.forEach(function (t) { add(t, Math.max(2, Math.round(per / ENEMIES[t].cost)), ENEMIES[t].gap); });
      add(Dd.boss, 1, 4);
    } else if (w % 10 === 0) {
      // Boss-Welle: Begleiter vorweg, dann der Koloss (später mehrere)
      var escort = ['bug', 'tank', 'golem', 'healer'].filter(open);
      var each = budget * 0.55 / escort.length;
      escort.forEach(function (t) { add(t, Math.max(2, Math.round(each / ENEMIES[t].cost)), ENEMIES[t].gap); });
      add('boss', 1 + Math.floor((w - 10) / 30), ENEMIES.boss.gap);
    } else {
      // Gegner, die genau jetzt neu dazukommen, werden einmal gezielt vorgestellt
      var fresh = Object.keys(Dd.unlock).filter(function (t) { return Dd.unlock[t] === w && ENEMIES[t].cost >= 2; });
      fresh.forEach(function (t) { var n = t === 'golem' || t === 'tank' ? 2 : 3; add(t, n, ENEMIES[t].gap); budget -= n * ENEMIES[t].cost; });
      var theme = THEMES[(w - 1) % THEMES.length];
      var cands = Object.keys(theme).filter(open);
      if (!cands.length) cands = ['bug'];
      var groups = Math.min(cands.length, 1 + Math.floor(rng() * 3));
      var used = {};
      for (var gI = 0; gI < groups && budget > 0.5; gI++) {
        var total = 0, k;
        for (k = 0; k < cands.length; k++) if (!used[cands[k]]) total += theme[cands[k]];
        var roll = rng() * total, pickT = null;
        for (k = 0; k < cands.length; k++) {
          if (used[cands[k]]) continue;
          roll -= theme[cands[k]];
          if (roll <= 0) { pickT = cands[k]; break; }
        }
        if (!pickT) break;
        used[pickT] = true;
        var share = gI === groups - 1 ? budget : budget * (0.4 + 0.3 * rng());
        var n = Math.max(pickT === 'swarm' ? 6 : 2, Math.round(share / ENEMIES[pickT].cost));
        add(pickT, n, ENEMIES[pickT].gap * (0.85 + 0.3 * rng()));
        budget -= n * ENEMIES[pickT].cost;
      }
    }
    q.sort(function (a, b) { return a.at - b.at; });
    waveCache[ck] = q;
    return q.map(function (s) { return { t: s.t, at: s.at }; });
  }

  // Vorschau als Chips: Farbpunkt des Gegners, Name, Anzahl, Fähigkeit in Lila
  var chipCache = {};
  function waveChips(w) {
    var key = S.mode + ':' + S.diff + ':' + w;
    if (chipCache[key]) return chipCache[key];
    var count = {}, order = [];
    makeWave(w, S.diff, S.mode).forEach(function (s) {
      if (!count[s.t]) { count[s.t] = 0; order.push(s.t); }
      count[s.t]++;
    });
    return (chipCache[key] = order.map(function (t) {
      var a = abilityText(t);
      return '<span class="td-chip"><i style="background:' + ENEMIES[t].color + '"></i>' + ENEMIES[t].name +
        ' <b>×' + count[t] + '</b>' + (a ? ' <em>' + a + '</em>' : '') + '</span>';
    }).join(''));
  }

  /* ---------- Zustand ---------- */

  var S = null;
  var state = 'ready';        // ready | playing | paused | over
  var mapKey = A.lsGet('arcade-td-map', 'schlange');
  if (!MAPS[mapKey]) mapKey = 'schlange';
  var diffKey = A.lsGet('arcade-td-diff', 'normal');
  if (!DIFFS[diffKey]) diffKey = 'normal';
  var modeKey = A.lsGet('arcade-td-mode', 'kampagne');
  if (!MODES[modeKey]) modeKey = 'kampagne';
  var speedMul = 1;
  var autoOn = false;
  var uid = 0;
  var hover = null;
  var peek = null;     // Mausposition über dem Feld (für die Gegner-Info beim Überfahren)
  var inspect = null;  // angetippter Gegner, dessen Info stehen bleibt
  var D = {};                 // Verweise auf Bedienelemente
  var cv, ctx, wrap;
  var raf = 0, lastT = 0, acc = 0, active = false;
  var C = {};

  function newGame() {
    var path = buildPath(mapKey), Dd = DIFFS[diffKey];
    S = {
      map: mapKey, path: path, diff: diffKey, mode: modeKey,
      gold: Dd.gold, lives: BASE_HP, wave: 0, waveTotal: 0, score: 0, kills: 0, bossKills: 0,
      towers: [], enemies: [], shots: [], beams: [], parts: [], texts: [], pulses: [], fires: [],
      queue: [], clock: 0, running: false, autoWait: 0, introduced: {},
      selected: null, armed: 'arrow', shake: 0, baseFlash: 0, time: 0
    };
  }
  // Highscore-Liste je Modus, Karte und Stufe (Endlos/Normal behält die alten Listen)
  function scoreKey(m, d, mo) { return 'td-' + (mo === 'kampagne' ? 'k-' : '') + m + (d === 'normal' ? '' : '-' + d); }

  /* Sterne der Kampagne je Karte und Stufe (3 = Basis hat mindestens 80 Leben übrig) */
  function starsOf(m, d) { var o = A.lsGet('arcade-td-stars', {}); return (o && o[m + ':' + d]) || 0; }
  function setStars(m, d, n) {
    var o = A.lsGet('arcade-td-stars', {}) || {};
    if ((o[m + ':' + d] || 0) < n) { o[m + ':' + d] = n; A.lsSet('arcade-td-stars', o); }
  }
  function starText(n) { return '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n); }

  /* Spielstand: wird vor und nach jeder Welle gespeichert (nur zwischen den Wellen,
     damit er immer zusammenpasst) und beim Neustart, Sieg oder Verlust gelöscht. */
  var SAVE_KEY = 'arcade-td-save';
  function saveGame() {
    if (!S) return;
    A.lsSet(SAVE_KEY, {
      v: 1, mode: S.mode, map: S.map, seed: S.map === 'zufall' ? MAPS.zufall.seed : null, diff: S.diff,
      gold: S.gold, lives: S.lives, wave: S.wave, score: S.score, kills: S.kills, bossKills: S.bossKills,
      introduced: S.introduced,
      towers: S.towers.map(function (t) {
        return { x: t.x, y: t.y, type: t.type, lv: t.lv, mode: t.mode, spent: t.spent, dmgDone: Math.round(t.dmgDone || 0), kills: t.kills || 0 };
      })
    });
  }
  function loadSave() {
    var v = A.lsGet(SAVE_KEY, null);
    if (!v || v.v !== 1 || !MAPS[v.map] || !DIFFS[v.diff] || !MODES[v.mode] || !Array.isArray(v.towers)) return null;
    if (v.map === 'zufall' && !(typeof v.seed === 'number' && v.seed >= 0 && v.seed < SEED_MAX)) return null;
    return v;
  }
  function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* egal */ } }
  function saveLabel(v) {
    return 'Welle ' + (v.wave + 1) + (v.mode === 'kampagne' ? '/' + DIFFS[v.diff].rounds : '') + ' · ' +
      (v.map === 'zufall' ? 'Zufall' : MAPS[v.map].name) + ' · ' + DIFFS[v.diff].name + ' · ' + MODES[v.mode].name;
  }

  /* Bauregeln. Türme stehen frei: im Feld, nicht auf dem Weg, nicht auf der Basis, nicht auf einem
     anderen Turm, nicht auf einem Hindernis oder im Wasser. Hügel sind Flächen nur für Hügel-Truppen
     (TOWERS[..].hill, z. B. der Sniper): dort frei platzierbar, auch mehrere; alle anderen nie. */
  /* Die erlaubte Fläche folgt genau der gezeichneten Hügelform (siehe hillShape: Kreise um jedes
     Hügelfeld plus Verbindungsstücke), nur um HILL_MARGIN nach innen geschrumpft. Dadurch kann man
     Hügel-Truppen überall dort hinstellen, wo der Hügel zu sehen ist – ohne Raster. */
  var HILL_MARGIN = 0.12;     // so weit muss die Turmmitte vom gezeichneten Hügelrand wegbleiben
  var HILL_RR = 0.5 + 0.05 - HILL_MARGIN;

  // Teilformen einer Hügelfläche: Kreise ('c') und Rechtecke ('r'), wie beim Zeichnen
  function hillParts(h, rr) {
    if (h.parts && h.partsRR === rr) return h.parts;
    var out = [];
    for (var k = 0; k < h.cells.length; k++) {
      var c = h.cells[k][0], r = h.cells[k][1], cx = c + 0.5, cy = r + 0.5;
      out.push({ k: 'c', x: cx, y: cy, rr: rr });
      if (h.set[(c + 1) + ',' + r]) out.push({ k: 'r', x0: cx, x1: cx + 1, y0: cy - rr, y1: cy + rr });
      if (h.set[c + ',' + (r + 1)]) out.push({ k: 'r', x0: cx - rr, x1: cx + rr, y0: cy, y1: cy + 1 });
      if (h.set[(c + 1) + ',' + r] && h.set[c + ',' + (r + 1)] && h.set[(c + 1) + ',' + (r + 1)]) out.push({ k: 'r', x0: cx, x1: cx + 1, y0: cy, y1: cy + 1 });
    }
    h.parts = out; h.partsRR = rr;
    return out;
  }
  // nächster Punkt einer Teilform zu (x, y) und der Abstand dorthin (0 = innen)
  function partNearest(p, x, y) {
    if (p.k === 'c') {
      var dx = x - p.x, dy = y - p.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d <= p.rr) return { d: 0, x: x, y: y };
      return { d: d - p.rr, x: p.x + dx / d * p.rr * 0.999, y: p.y + dy / d * p.rr * 0.999 };
    }
    var nx = Math.min(p.x1, Math.max(p.x0, x)), ny = Math.min(p.y1, Math.max(p.y0, y));
    var ex = x - nx, ey = y - ny;
    return { d: Math.sqrt(ex * ex + ey * ey), x: nx, y: ny };
  }
  // Hügelfläche unter dem Punkt (mit Abstand zum Rand), sonst null
  function hillOn(x, y) {
    var hs = S.path.terrain.hills;
    for (var i = 0; i < hs.length; i++) {
      var ps = hillParts(hs[i], HILL_RR);
      for (var k = 0; k < ps.length; k++) if (partNearest(ps[k], x, y).d === 0) return hs[i];
    }
    return null;
  }
  // Abstand zur nächsten Hügelfläche (0 = darauf), und das nächste Hügelfeld
  function hillNearest(x, y) {
    var hs = S.path.terrain.hills, best = Infinity, cell = null;
    for (var i = 0; i < hs.length; i++) {
      for (var k = 0; k < hs[i].cells.length; k++) {
        var c = hs[i].cells[k][0], r = hs[i].cells[k][1];
        var dx = Math.max(c - x, 0, x - (c + 1)), dy = Math.max(r - y, 0, y - (r + 1)), d = Math.sqrt(dx * dx + dy * dy);
        if (d < best) { best = d; cell = hs[i].cells[k]; }
      }
    }
    return { d: best, cell: cell };
  }
  // wo ein Turm dieses Typs landen würde: knapp neben einem Hügel rutschen Hügel-Truppen
  // auf den nächstgelegenen erlaubten Punkt (nicht auf die Feldmitte)
  function snapFor(type, x, y) {
    if (!TOWERS[type].hill || hillOn(x, y)) return { x: x, y: y };
    var hs = S.path.terrain.hills, best = null;
    for (var i = 0; i < hs.length; i++) {
      var ps = hillParts(hs[i], HILL_RR);
      for (var k = 0; k < ps.length; k++) {
        var n = partNearest(ps[k], x, y);
        if (!best || n.d < best.d) best = n;
      }
    }
    if (best && best.d < 0.9) return { x: best.x, y: best.y };
    return { x: x, y: y };
  }
  function buildProblem(type, x, y) {
    if (x < TOWER_R || y < TOWER_R || x > N - TOWER_R || y > N - TOWER_R) return 'Hier nicht';
    var T = S.path.terrain, i;
    if (TOWERS[type].max && countOf(type) >= TOWERS[type].max) return 'Nur ' + TOWERS[type].max + ' ' + TOWERS[type].name + ' pro Karte';
    if (TOWERS[type].hill) {
      if (!hillOn(x, y)) return 'Nur auf Hügeln';
      if (towerNear(x, y, TOWER_GAP)) return 'Zu nah an einem Turm';
      return null;
    }
    if (distToPath(S.path, x, y) < PATH_GAP) return 'Nicht auf den Weg';
    var b = S.path.base, bx = b.c + 0.5 - x, by = b.r + 0.5 - y;
    if (bx * bx + by * by < 0.9 * 0.9) return 'Hier nicht';
    for (i = 0; i < T.water.length; i++) {
      var wx = T.water[i][0] + 0.5 - x, wy = T.water[i][1] + 0.5 - y;
      if (Math.abs(wx) < 0.5 + TOWER_R * 0.75 && Math.abs(wy) < 0.5 + TOWER_R * 0.75) return 'Nicht ins Wasser';
    }
    for (i = 0; i < T.obstacles.length; i++) {
      var o = T.obstacles[i], ox = o.x - x, oy = o.y - y, lim = o.r + TOWER_R * 0.85;
      if (ox * ox + oy * oy < lim * lim) return 'Da ist ein Hindernis';
    }
    if (hillNearest(x, y).d < TOWER_R * 0.7) return 'Hügel sind für Hügel-Truppen';
    if (towerNear(x, y, TOWER_GAP)) return 'Zu nah an einem Turm';
    return null;
  }
  function countOf(type) {
    var n = 0;
    for (var i = 0; i < S.towers.length; i++) if (S.towers[i].type === type) n++;
    return n;
  }
  function canBuild(type, x, y) { return !buildProblem(type, x, y); }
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
    if (!canBuild(type, x, y)) return false;
    if (S.gold < def.cost) { popText(x, y - 0.2, 'Zu wenig Gold', '#ff5d73'); snd('tdNo'); return false; }
    S.gold -= def.cost;
    x = Math.round(x * 100) / 100; y = Math.round(y * 100) / 100;
    var t = { id: ++uid, x: x, y: y, type: type, lv: 0, cd: 0.25, mode: 'first', ang: -Math.PI / 2, spent: def.cost, age: 0, recoil: 0, dmgDone: 0, kills: 0 };
    S.towers.push(t);
    pulse(t.x, t.y, def.lv[0].range, 0.9, def.color);
    puff(t.x, t.y, def.color, 8);
    snd('tdBuild');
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
    if (S.gold < cost) { popText(t.x, t.y - 0.3, 'Zu wenig Gold', '#ff5d73'); snd('tdNo'); return; }
    S.gold -= cost;
    t.spent += cost;
    t.lv++;
    pulse(t.x, t.y, TOWERS[t.type].lv[t.lv].range, 0.9, TOWERS[t.type].color);
    puff(t.x, t.y, TOWERS[t.type].color, 14, 2);
    snd('tdUpgrade');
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
    snd('tdSell');
  }

  // Antippen eines Turms wählt ihn aus (bzw. ab); sonst wird gebaut, wenn ein Turm gewählt ist
  // Gegner unter einem Punkt (großzügig, damit man auch kleine trifft)
  function enemyAt(x, y) {
    var best = null, bd = Infinity;
    for (var i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.dead) continue;
      var dx = e.x - x, dy = e.y - (e.fly ? 0.26 : 0) - y, d = dx * dx + dy * dy, lim = e.r + 0.2;
      if (d <= lim * lim && d < bd) { bd = d; best = e; }
    }
    return best;
  }
  function tapTower(x, y) {
    var t = towerNear(x, y, 0.48);
    if (!t) return false;
    S.armed = null;
    S.selected = S.selected === t ? null : t;
    return true;
  }
  function tryPlace(x, y) {
    if (!S.armed) return false;
    var p = snapFor(S.armed, x, y);
    var why = buildProblem(S.armed, p.x, p.y);
    if (!why) { place(p.x, p.y, S.armed); return true; }
    popText(x, y - 0.3, why, '#ff5d73');
    snd('tdNo');
    return false;
  }

  /* ---------- Wellen ---------- */

  function startWave() {
    if (state !== 'playing' || S.running) return;
    saveGame();
    S.wave++;
    S.queue = makeWave(S.wave, S.diff, S.mode);
    S.waveTotal = S.queue.length;
    S.clock = 0;
    S.running = true;
    snd('tdWave');
    S.autoWait = 0;
    S.baseFlash = 0;
  }

  function waveBonus(w) { return 20 + 4 * w; }

  /* Welle früher rufen: sobald alle Gegner der laufenden Welle unterwegs sind, darf die nächste
     sofort starten. Dafür gibt es den Bonus der laufenden Welle gleich und einen Extra-Bonus,
     der umso größer ist, je mehr Gegner noch auf dem Feld sind (mehr Risiko = mehr Gold). */
  function canCallEarly() {
    return state === 'playing' && S.running && !S.queue.length && S.enemies.length > 0 &&
      !(S.mode === 'kampagne' && S.wave >= DIFFS[S.diff].rounds);
  }
  function earlyBonus() {
    return Math.max(5, Math.round(waveBonus(S.wave) * 0.5 * Math.min(1, S.enemies.length / Math.max(1, S.waveTotal))));
  }
  function callEarly() {
    if (!canCallEarly()) return;
    var got = waveBonus(S.wave) + earlyBonus();
    S.gold += got;
    S.score += 25 * S.wave;
    popText(N / 2, N / 2 - 0.4, 'Früh gerufen: +' + got + ' Gold', '#ffb84d');
    S.wave++;
    S.queue = makeWave(S.wave, S.diff, S.mode).map(function (q) { return { t: q.t, at: q.at + S.clock }; });
    S.waveTotal = S.queue.length + S.enemies.length;
    snd('tdWave');
  }

  function endWave() {
    S.running = false;
    if (S.mode === 'kampagne' && S.wave >= DIFFS[S.diff].rounds) { win(); return; }
    var bonus = waveBonus(S.wave);
    S.gold += bonus;
    S.score += 25 * S.wave;
    popText(N / 2, N / 2 - 0.4, 'Welle ' + S.wave + ' geschafft', '#3ddbc0');
    popText(N / 2, N / 2 + 0.2, '+' + bonus + ' Gold', '#ffb84d');
    snd('tdWaveDone');
    if (autoOn) S.autoWait = 2.5;
    saveGame();
  }

  // opts: { d, path } um Brut oder Verstärkung mitten auf dem Weg erscheinen zu lassen
  function spawnEnemy(type, opts) {
    var def = ENEMIES[type], w = Math.max(1, S.wave), Dd = DIFFS[S.diff];
    var hp = Math.round(def.hp * hpMul(w, S.diff, S.mode));
    var e = {
      type: type, hp: hp, max: hp, speed: def.speed * SPEED_MUL * Dd.speed * (0.95 + Math.random() * 0.1),
      d: 0, x: 0, y: 0, a: 0, r: def.r,
      gold: def.gold, pts: Math.round(def.pts * (1 + 0.05 * (w - 1))),
      leak: def.leak, slowT: 0, slowF: 0, flash: 0, dead: false, seed: Math.random() * 10,
      fly: def.fly, ghost: def.ghost, armor: def.armor, heal: def.heal, icy: def.icy, split: def.split || 0,
      shield: def.shield ? Math.round(hp * def.shieldPct) : 0, shieldMax: def.shield ? Math.round(hp * def.shieldPct) : 0,
      seen: false, healT: 1 + Math.random(), summonT: 6, immT: 0, phase: 0,
      path: S.path
    };
    if (opts) { e.d = opts.d; e.path = opts.path || e.path; }
    posAt(e.path, e.d, e);
    S.enemies.push(e);
    if (isBoss(type)) snd('tdBoss');
    if (def.final) { e.heads = 3; e.frostT = 8; e.hurtT = 0; }
    // neuer Gegner mit Fähigkeit: einmal pro Runde kurz erklären
    if (INTRO[type] && !S.introduced[type]) {
      S.introduced[type] = true;
      popText(N / 2, 1.1, 'Neu: ' + def.name + ' – ' + INTRO[type], def.color);
    }
    return e;
  }

  // blast = Explosions-/Chemieschaden; gepanzerte Gegner nehmen nur den
  // src = Turm, der den Schaden verursacht (für Gesamtschaden und Besiegte im Turm-Menü)
  function hit(e, dmg, blast, src) {
    if (e.dead) return;
    e.hurtT = 0;
    // Schild schluckt zuerst jeden Schaden
    if (e.shield > 0) {
      var absorb = Math.min(e.shield, dmg);
      e.shield -= absorb; dmg -= absorb;
      if (src) src.dmgDone = (src.dmgDone || 0) + absorb;
      e.flash = 0.1;
      if (e.shield <= 0) { e.shield = 0; popText(e.x, e.y - 0.35, 'Schild weg', '#8fc8ff'); puff(e.x, e.y, '#8fc8ff', 8, 1.6); }
      if (dmg <= 0) return;
    }
    if (e.armor && !blast) {
      if (e.immT <= 0) { popText(e.x, e.y - 0.35, 'prallt ab', '#c8ccd2'); e.immT = 1.2; }
      return;
    }
    if (src) src.dmgDone = (src.dmgDone || 0) + Math.min(dmg, Math.max(0, e.hp));
    e.hp -= dmg;
    e.flash = 0.1;
    if (e.hp <= 0) { kill(e); if (src) src.kills = (src.kills || 0) + 1; }
  }

  function kill(e) {
    e.dead = true;
    S.gold += e.gold;
    S.score += e.pts;
    S.kills++;
    if (isBoss(e.type)) {
      S.bossKills++;
      S.shake = 1;
      puff(e.x, e.y, ENEMIES[e.type].color, ENEMIES[e.type].final ? 80 : 40, 3.5);
      snd('tdBossDie');
    } else {
      puff(e.x, e.y, ENEMIES[e.type].color, 8, 1.8);
      snd('tdKill');
    }
    // Brüter zerfällt in kleine Brut, die vom selben Punkt aus weiterläuft
    for (var k = 0; k < e.split; k++) {
      spawnEnemy('mite', { d: Math.max(0, e.d - 0.12 - k * 0.22), path: e.path });
    }
    popText(e.x, e.y - 0.25, '+' + e.gold, '#ffb84d');
  }

  function leak(e) {
    e.dead = true;
    // Schaden an der Basis = Leben, das der Gegner noch hat; der Titan zerstört sie ganz
    var dmg = ENEMIES[e.type].final ? S.lives : Math.max(1, Math.ceil(e.hp));
    S.lives = Math.max(0, S.lives - dmg);
    S.shake = 0.5;
    S.baseFlash = 0.5;
    var b = S.path.base;
    popText(b.c + 0.5, b.r + 0.1, '−' + dmg, '#ff5d73');
    snd('tdLeak');
    if (S.lives <= 0) finish();
  }

  // Gegner, die auf dieser Stufe schon vorkommen können
  function openTypes(list) {
    var Dd = DIFFS[S.diff];
    var out = list.filter(function (t) { return Dd.unlock[t] !== undefined && S.wave >= Dd.unlock[t]; });
    return out.length ? out : ['bug'];
  }
  function spawnBehind(e, types, n, step) {
    for (var k = 0; k < n; k++) spawnEnemy(types[k % types.length], { d: Math.max(0, e.d - 0.5 - k * step), path: e.path });
  }

  /* Verhalten der Endbosse (jeden Schritt aufgerufen) */
  function bossTick(e, dt) {
    var f = e.hp / e.max, def = ENEMIES[e.type];
    if (e.type === 'brood') {
      // Brutmutter: bei 75 %, 50 % und 25 % platzt ein Eiersack
      while (e.phase < 3 && f <= 0.75 - e.phase * 0.25) {
        e.phase++;
        spawnBehind(e, ['mite'], 10, 0.18);
        spawnBehind(e, openTypes(['bug', 'runner']), 2, 0.4);
        popText(e.x, e.y - 0.6, 'Brut!', def.color);
        puff(e.x, e.y, '#f2e2b0', 16, 2);
      }
    } else if (e.type === 'titan') {
      // Lavatitan: Magmakruste (Schild) bei 2/3, Verstärkung bei 1/3
      if (e.phase < 1 && f <= 0.66) {
        e.phase = 1;
        e.shield = e.shieldMax = Math.round(e.max * 0.25);
        popText(e.x, e.y - 0.6, 'Magmakruste!', '#ffb84d');
        pulse(e.x, e.y, 1.4, 0.7, '#ff5a1f', false);
      }
      if (e.phase < 2 && f <= 0.33) {
        e.phase = 2;
        spawnBehind(e, openTypes(['bug', 'runner', 'guard', 'tank', 'healer']), 8, 0.35);
        popText(e.x, e.y - 0.6, 'Verstärkung!', def.color);
        pulse(e.x, e.y, 1.6, 0.7, def.color, false);
        S.shake = 0.6;
      }
    } else if (e.type === 'giant') {
      // Frostriese: alle 8 s friert er Türme in seiner Nähe für 2 s ein; bei 1/2 kommen Frostlinge
      if ((e.frostT -= dt) <= 0) {
        e.frostT = 8;
        var hitN = 0;
        for (var i = 0; i < S.towers.length; i++) {
          var t = S.towers[i], dx = t.x - e.x, dy = t.y - e.y;
          if (dx * dx + dy * dy <= GIANT_R * GIANT_R) { t.frozen = 2; hitN++; }
        }
        pulse(e.x, e.y, GIANT_R, 0.8, '#bfe9ff', true);
        if (hitN) popText(e.x, e.y - 0.6, 'Eiswelle!', '#bfe9ff');
        snd('tdFrost');
      }
      if (e.phase < 1 && f <= 0.5) {
        e.phase = 1;
        spawnBehind(e, openTypes(['frostling', 'runner']), 6, 0.35);
        popText(e.x, e.y - 0.6, 'Verstärkung!', def.color);
      }
    } else if (e.type === 'hydra') {
      // Schattenhydra: je verlorenem Drittel fällt ein Kopf ab (schneller); ohne Beschuss heilt
      // sie sich, aber nur bis zum Rand des aktuellen Kopfes; beim letzten Kopf ruft sie Geister
      var heads = Math.max(1, Math.min(3, Math.ceil(f * 3 - 1e-9)));
      if (heads < e.heads) {
        e.heads = heads;
        e.speed *= 1.25;
        popText(e.x, e.y - 0.6, 'Kopf ab!', '#b98cff');
        puff(e.x, e.y, def.color, 20, 2.2);
        S.shake = 0.5;
        if (heads === 1) {
          spawnBehind(e, openTypes(['phantom', 'stealth']), 8, 0.35);
          popText(e.x, e.y - 0.95, 'Geister!', '#c4b5ff');
        }
      }
      e.hurtT += dt;
      if (e.hurtT > 3) {
        var cap = e.max * e.heads / 3;
        if (e.hp < cap) {
          e.hp = Math.min(cap, e.hp + e.max * 0.015 * dt);
          if (Math.random() < dt * 3) puff(e.x, e.y, '#7dff6a', 1, 0.8);
        }
      }
    }
  }
  var GIANT_R = 2.6;   // Reichweite der Eiswelle des Frostriesen

  /* ---------- Schritt der Spiellogik ---------- */

  // Thermalsicht eines Turms (später auch per Upgrade oder Aufklärer)
  function hasThermal(t) { return ownThermal(t) || scoutedBy(t); }
  function ownThermal(t) { return !!(TOWERS[t.type].thermal || TOWERS[t.type].lv[t.lv].thermal); }
  // steht der Turm im Radius eines Aufklärers? (der Aufklärer selbst greift nicht an)
  function scoutedBy(t) {
    if (TOWERS[t.type].support) return null;
    for (var i = 0; i < S.towers.length; i++) {
      var o = S.towers[i];
      if (!TOWERS[o.type].support) continue;
      var dx = o.x - t.x, dy = o.y - t.y, r = TOWERS[o.type].lv[o.lv].range;
      if (dx * dx + dy * dy <= r * r) return o;
    }
    return null;
  }

  // die drei Fragen: erreichen – sehen – schaden
  function canReach(t, e) { return !e.fly || !!TOWERS[t.type].air; }
  function canSee(t, e) { return !e.ghost || hasThermal(t); }
  function canHurt(t, e) { return !e.armor || TOWERS[t.type].dmgType === 'blast' || !!TOWERS[t.type].lv[t.lv].blast; }
  function canTarget(t, e) { return canReach(t, e) && canSee(t, e) && canHurt(t, e); }

  function pickTarget(t, st) {
    var best = null, bv = 0, i;
    for (i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      // Frostwelle löst auch bei Gepanzerten aus (bremst sie, ohne zu schaden)
      if (e.dead || !(st.nova ? canReach(t, e) && canSee(t, e) : canTarget(t, e))) continue;
      var dx = e.x - t.x, dy = e.y - t.y, lim = st.range + e.r;
      if (dx * dx + dy * dy > lim * lim) continue;
      // "Erster" = wer am weitesten ist
      var v = t.mode === 'strong' ? e.hp : (t.mode === 'weak' ? -e.hp : e.d / e.path.total);
      if (best === null || v > bv) { best = e; bv = v; }
    }
    return best;
  }

  function fire(t, st, e) {
    var def = TOWERS[t.type];
    t.ang = Math.atan2(e.y - t.y, e.x - t.x);
    t.recoil = 1;
    var ox = t.x + Math.cos(t.ang) * 0.3, oy = t.y + Math.sin(t.ang) * 0.3;
    snd(t.type === 'arrow' ? 'tdArrow' : t.type === 'cannon' ? 'tdCannon' : t.type === 'frost' ? 'tdFrost' : 'tdSniper');
    if (t.type === 'arrow') {
      S.shots.push({ k: 'arrow', x: ox, y: oy, target: e, lx: e.x, ly: e.y, dmg: st.dmg, v: 11, color: def.color, pierce: st.pierce || 0, tower: t });
    } else if (t.type === 'frost' && st.nova) {
      frostNova(t, st);
    } else if (t.type === 'frost') {
      S.shots.push({ k: 'frost', x: ox, y: oy, target: e, lx: e.x, ly: e.y, dmg: st.dmg, v: 8, slow: st.slow, slowT: st.slowT, color: def.color, tower: t });
    } else if (t.type === 'cannon') {
      var dx = e.x - ox, dy = e.y - oy;
      var tt = Math.sqrt(dx * dx + dy * dy) / 6;
      var sp = e.speed * (e.slowT > 0 ? 1 - e.slowF : 1);
      var fut = posAt(e.path, Math.min(e.path.total, e.d + sp * tt), {});
      S.shots.push({ k: 'shell', x: ox, y: oy, tx: fut.x, ty: fut.y, dmg: st.dmg, splash: st.splash, v: 6, color: def.color, burn: st.burn || null, tower: t });
    } else {
      hit(e, st.dmg, !!st.blast, t);
      S.beams.push({ x1: ox, y1: oy, x2: e.x, y2: e.y, life: 0.16, color: def.color });
    }
  }

  // Frostwelle: alle erreichbaren, sichtbaren Gegner in Reichweite werden gebremst;
  // Schaden bekommen nur die, denen der Turm schaden kann
  function frostNova(t, st) {
    for (var i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.dead || !canReach(t, e) || !canSee(t, e)) continue;
      var dx = e.x - t.x, dy = e.y - t.y, lim = st.range + e.r;
      if (dx * dx + dy * dy > lim * lim) continue;
      if (canHurt(t, e)) hit(e, st.dmg, false, t);
      if (!e.dead) chill(e, st.slow, st.slowT);
    }
    pulse(t.x, t.y, st.range, 0.45, TOWERS.frost.color, true);
  }
  function chill(e, slow, time) {
    if (e.icy) {
      if (e.immT <= 0) { popText(e.x, e.y - 0.35, 'eisfest', '#bfe9ff'); e.immT = 1.2; }
      return;
    }
    var f = slow * (isBoss(e.type) ? 0.5 : 1);
    if (f >= e.slowF || e.slowT <= 0) { e.slowF = f; e.slowT = time; }
  }
  // Durchschuss: nächster Gegner hinter dem getroffenen, den der Turm angreifen darf
  function pierceNext(s, from) {
    var best = null, bd = 1.2 * 1.2;
    for (var i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.dead || e === from || e.d > from.d || !canTarget(s.tower, e)) continue;
      var dx = e.x - from.x, dy = e.y - from.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return;
    S.beams.push({ x1: from.x, y1: from.y, x2: best.x, y2: best.y, life: 0.12, color: s.color });
    hit(best, s.dmg, false, s.tower);
  }

  // Explosion am Boden: trifft alles in der Nähe außer Fliegern, zählt als Explosionsschaden
  function explode(s) {
    var i;
    for (i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.dead || e.fly) continue;
      var dx = e.x - s.tx, dy = e.y - s.ty, lim = s.splash + e.r;
      if (dx * dx + dy * dy <= lim * lim) hit(e, s.dmg, true, s.tower);
    }
    pulse(s.tx, s.ty, s.splash, 0.35, s.color, true);
    if (s.burn) S.fires.push({ tower: s.tower, x: s.tx, y: s.ty, r: s.burn.r, dps: s.burn.dps, life: s.burn.t, max: s.burn.t, seed: Math.random() * 10 });
    snd('tdBoom');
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

    // Geister sind nur für Türme mit Thermalsicht sichtbar; e.seen steuert nur die Darstellung
    var spotters = [];
    for (i = 0; i < S.towers.length; i++) {
      t = S.towers[i];
      if (!TOWERS[t.type].support && hasThermal(t)) spotters.push({ x: t.x, y: t.y, r: TOWERS[t.type].lv[t.lv].range });
    }

    // Gegner (die Liste kann während der Schleife wachsen: Brut, Verstärkung)
    var summon = DIFFS[S.diff].summon;
    for (i = 0; i < S.enemies.length; i++) {
      e = S.enemies[i];
      if (e.dead) continue;
      if (e.slowT > 0) e.slowT -= dt;
      if (e.flash > 0) e.flash -= dt;
      if (e.immT > 0) e.immT -= dt;
      e.d += e.speed * (e.slowT > 0 ? 1 - e.slowF : 1) * dt;
      if (e.d >= e.path.total) {
        leak(e);
        if (state !== 'playing') return;
        continue;
      }
      posAt(e.path, e.d, e);
      if (e.ghost) {
        e.seen = false;
        for (var sp = 0; sp < spotters.length && !e.seen; sp++) {
          var sx = e.x - spotters[sp].x, sy = e.y - spotters[sp].y, sr = spotters[sp].r + e.r;
          if (sx * sx + sy * sy <= sr * sr) e.seen = true;
        }
      }
      // Heiler: alle 1,2 s heilt er Gegner im Umkreis um 6 % ihres Lebens
      if (e.heal && (e.healT -= dt) <= 0) {
        e.healT = 1.2;
        var healed = false;
        for (var hI = 0; hI < S.enemies.length; hI++) {
          var o = S.enemies[hI];
          if (o.dead || o.hp >= o.max) continue;
          var hx = o.x - e.x, hy = o.y - e.y;
          if (hx * hx + hy * hy > 1.7 * 1.7) continue;
          o.hp = Math.min(o.max, o.hp + o.max * 0.06);
          healed = true;
        }
        if (healed) pulse(e.x, e.y, 1.7, 0.5, ENEMIES.healer.color, false);
      }
      // Koloss ruft auf höheren Stufen alle 6 s zwei Krabbler herbei
      if (ENEMIES[e.type].final) bossTick(e, dt);
      if (summon && e.type === 'boss' && (e.summonT -= dt) <= 0) {
        e.summonT = 6;
        spawnEnemy('bug', { d: Math.max(0, e.d - 0.4), path: e.path });
        spawnEnemy('bug', { d: Math.max(0, e.d - 0.8), path: e.path });
        pulse(e.x, e.y, 1, 0.5, ENEMIES.boss.color, false);
      }
    }

    // Türme
    for (i = 0; i < S.towers.length; i++) {
      t = S.towers[i];
      t.age += dt;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 6);
      if (t.frozen > 0) { t.frozen -= dt; continue; }   // vom Frostriesen eingefroren
      if (TOWERS[t.type].support) continue;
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
          hit(s.target, s.dmg, false, s.tower);
          if (s.pierce) pierceNext(s, s.target);
          if (s.k === 'frost' && !s.target.dead) chill(s.target, s.slow, s.slowT);
          puff(tx, ty, s.color, 3, 1.2);
        }
        S.shots.splice(i, 1);
      } else {
        s.x += dx / dist * mv;
        s.y += dy / dist * mv;
      }
    }

    // Feuerflächen: Schaden pro Sekunde an allen Bodengegnern darin (chemisch, trifft Gepanzerte)
    for (i = S.fires.length - 1; i >= 0; i--) {
      s = S.fires[i];
      s.life -= dt;
      if (s.life <= 0) { S.fires.splice(i, 1); continue; }
      for (var fI = 0; fI < S.enemies.length; fI++) {
        e = S.enemies[fI];
        if (e.dead || e.fly) continue;
        var fx = e.x - s.x, fy = e.y - s.y, fl = s.r + e.r * 0.5;
        if (fx * fx + fy * fy <= fl * fl) hit(e, s.dps * dt, true, s.tower);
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
    var lvF = lv / Math.max(1, TOWERS[type].lv.length - 1);
    g.lineWidth = 0.04 + 0.05 * lvF;
    g.strokeStyle = col;
    g.globalAlpha = 0.5 + 0.5 * lvF;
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
    } else if (type === 'scout') {
      // Auge mit kreisendem Radarstrahl
      var sw = now / 900;
      g.save(); g.rotate(sw);
      g.globalAlpha = 0.35;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 0.36, -0.5, 0.25); g.closePath(); g.fill();
      g.restore();
      g.globalAlpha = 1;
      g.beginPath(); g.moveTo(-0.27, 0); g.quadraticCurveTo(0, -0.24, 0.27, 0); g.quadraticCurveTo(0, 0.24, -0.27, 0); g.closePath();
      g.fillStyle = '#efe4ff'; g.fill();
      g.fillStyle = col; circ(g, 0, 0, 0.1); g.fill();
      g.fillStyle = '#10182a'; circ(g, 0, 0, 0.045); g.fill();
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

  /* Einheitlicher Bauplan für alle Gegner:
     Schatten am Boden → (Flieger schweben darüber) → Körper in eigener Silhouette mit dunklem Umriss
     → Merkmal der Fähigkeit → zwei Augen, die in Laufrichtung schauen → Lebensleiste.
     Geister sind nur schemenhaft zu sehen, solange kein Turm mit Thermalsicht sie erfasst. */
  function drawEnemy(g, e, now) {
    var def = ENEMIES[e.type], r = e.r, k;
    var col = e.flash > 0 ? '#ffffff' : def.color, edge = def.edge;
    var hidden = e.ghost && !e.seen;
    var alpha = hidden ? 0.22 + 0.1 * Math.sin(now / 180 + e.seed) : 1;
    var lift = e.fly ? 0.24 + 0.04 * Math.sin(now / 170 + e.seed) : 0;
    var bob = e.fly ? 0 : Math.abs(Math.sin(now / 110 + e.seed)) * 0.025;

    g.save();
    g.translate(e.x, e.y);
    // Schatten (bei Fliegern kleiner und blasser, weil sie höher sind)
    g.globalAlpha = alpha * (e.fly ? 0.45 : 1);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(0.03, 0.1, r * (e.fly ? 0.7 : 0.95), r * (e.fly ? 0.4 : 0.55), 0, 0, TAU); g.fill();
    g.globalAlpha = alpha;
    g.translate(0, -lift - bob);
    g.rotate(e.a);
    g.lineJoin = 'round';
    g.lineWidth = 0.045;
    g.strokeStyle = edge;
    g.fillStyle = col;

    var shape = def.shape;
    if (shape === 'round') {
      // kleine Beine, die beim Laufen zappeln
      var wig = Math.sin(now / 80 + e.seed) * 0.05;
      g.save(); g.strokeStyle = edge; g.lineWidth = 0.035;
      for (var l = -1; l <= 1; l += 2) for (k = -1; k <= 1; k++) {
        g.beginPath(); g.moveTo(k * r * 0.4, 0); g.lineTo(k * r * 0.4 + wig * l, l * (r + 0.08)); g.stroke();
      }
      g.restore();
      circ(g, 0, 0, r); g.fill(); g.stroke();
    } else if (shape === 'dart') {
      // spitz nach vorn: schnell
      g.beginPath();
      g.moveTo(r * 1.35, 0); g.quadraticCurveTo(0, -r * 1.15, -r, -r * 0.85); g.lineTo(-r * 0.45, 0);
      g.lineTo(-r, r * 0.85); g.quadraticCurveTo(0, r * 1.15, r * 1.35, 0);
      g.closePath(); g.fill(); g.stroke();
    } else if (shape === 'ghost') {
      // Geist: runder Kopf vorn, wehender Schleier mit Zipfeln hinten
      var wv = now / 140 + e.seed;
      g.globalAlpha = alpha * (hidden ? 1 : 0.82);
      g.beginPath();
      g.moveTo(r * 0.1, -r);
      g.arc(r * 0.1, 0, r, -Math.PI / 2, Math.PI / 2);
      g.lineTo(-r * 0.7, r * 0.95);
      for (k = 0; k < 3; k++) {
        var yA = r * 0.95 - (k + 0.5) * (1.9 * r / 3), yB = r * 0.95 - (k + 1) * (1.9 * r / 3);
        var tail = -r * (1.85 + 0.3 * Math.sin(wv + k * 1.7));
        g.quadraticCurveTo(tail, yA, k === 2 ? -r * 0.7 : -r * 1.05, yB);
      }
      g.closePath(); g.fill(); g.stroke();
      g.globalAlpha = alpha;
    } else if (shape === 'shell') {
      // gepanzerter Rücken aus Platten
      rrect(g, -r, -r * 0.88, r * 2, r * 1.76, r * 0.45); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 0.03;
      for (k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(k * r * 0.45, -r * 0.8); g.lineTo(k * r * 0.45, r * 0.8); g.stroke(); }
    } else if (shape === 'sac') {
      // Körper mit Eiersäcken hinten
      for (k = -1; k <= 1; k++) { circ(g, -r * 0.75, k * r * 0.55, r * 0.38); g.fill(); g.stroke(); }
      circ(g, r * 0.1, 0, r * 0.82); g.fill(); g.stroke();
    } else if (shape === 'wing') {
      // flatternde Flügel
      var flap = Math.sin(now / 60 + e.seed * 3);
      g.save(); g.globalAlpha = alpha * 0.75; g.fillStyle = 'rgba(255,255,255,0.55)'; g.strokeStyle = edge; g.lineWidth = 0.03;
      g.beginPath(); g.ellipse(-r * 0.1, -r * 0.85, r * 0.55, r * (0.45 + 0.25 * flap), -0.3, 0, TAU); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(-r * 0.1, r * 0.85, r * 0.55, r * (0.45 - 0.25 * flap), 0.3, 0, TAU); g.fill(); g.stroke();
      g.restore();
      g.beginPath(); g.ellipse(0, 0, r * 1.05, r * 0.7, 0, 0, TAU); g.fill(); g.stroke();
    } else if (shape === 'block') {
      // Golem: kantiger Stein mit Rissen
      g.beginPath();
      for (k = 0; k < 8; k++) {
        var ga = k / 8 * TAU + 0.39, gr = r * (k % 2 ? 0.92 : 1.04);
        if (k === 0) g.moveTo(Math.cos(ga) * gr, Math.sin(ga) * gr); else g.lineTo(Math.cos(ga) * gr, Math.sin(ga) * gr);
      }
      g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 0.03;
      g.beginPath(); g.moveTo(-r * 0.6, -r * 0.2); g.lineTo(-r * 0.15, r * 0.1); g.lineTo(-r * 0.3, r * 0.55); g.stroke();
      g.beginPath(); g.moveTo(r * 0.05, -r * 0.7); g.lineTo(r * 0.2, -r * 0.3); g.stroke();
    } else if (shape === 'brood') {
      // Brutmutter: dicker Leib mit drei Eiersäcken hinten (platzen nacheinander), kleiner Kopf vorn
      var throb = 0.04 * Math.sin(now / 200 + e.seed), wg = Math.sin(now / 120 + e.seed) * 0.06;
      g.save(); g.lineWidth = 0.05;
      for (var bl = -1; bl <= 1; bl += 2) for (k = -1; k <= 1; k++) {
        g.beginPath(); g.moveTo(k * r * 0.4, bl * r * 0.5); g.lineTo(k * r * 0.4 + wg * bl, bl * (r + 0.12)); g.stroke();
      }
      g.restore();
      for (k = 0; k < 3; k++) {
        g.save(); g.globalAlpha = alpha * (k < 3 - (e.phase || 0) ? 1 : 0.2);
        g.fillStyle = '#f2e2b0'; circ(g, -r * 0.85, (k - 1) * r * 0.55, r * (0.3 + throb)); g.fill(); g.stroke();
        g.restore();
      }
      g.beginPath(); g.ellipse(-r * 0.1, 0, r * 0.85, r * 0.72, 0, 0, TAU); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.04;
      for (k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(-r * 0.1 + k * r * 0.3, -r * 0.6); g.quadraticCurveTo(-r * 0.25 + k * r * 0.3, 0, -r * 0.1 + k * r * 0.3, r * 0.6); g.stroke(); }
      g.strokeStyle = edge; g.lineWidth = 0.045;
      circ(g, r * 0.72, 0, r * 0.36); g.fill(); g.stroke();
    } else if (shape === 'giant') {
      // Frostriese: breite Schultern mit Eiszacken, Fäuste vorn, Kopf in der Mitte
      g.beginPath(); g.ellipse(-r * 0.05, 0, r * 0.75, r * 1.0, 0, 0, TAU); g.fill(); g.stroke();
      g.fillStyle = '#eef9ff';
      for (var gl = -1; gl <= 1; gl += 2) for (k = 0; k < 3; k++) {
        var spx = -r * 0.45 + k * r * 0.3, spy = gl * r * 0.72;
        g.beginPath(); g.moveTo(spx - r * 0.11, spy); g.lineTo(spx - r * 0.02, spy + gl * r * 0.42); g.lineTo(spx + r * 0.11, spy); g.closePath(); g.fill(); g.stroke();
      }
      g.fillStyle = col;
      circ(g, r * 0.6, -r * 0.72, r * 0.26); g.fill(); g.stroke();
      circ(g, r * 0.6, r * 0.72, r * 0.26); g.fill(); g.stroke();
      circ(g, r * 0.3, 0, r * 0.42); g.fill(); g.stroke();
    } else if (shape === 'hydra') {
      // Schattenhydra: dunkler Leib mit Schwanz, je Kopf ein schwankender Hals nach vorn
      var sway = now / 260 + e.seed, nh = e.heads || 3;
      var angs = nh === 3 ? [-0.65, 0, 0.65] : nh === 2 ? [-0.35, 0.35] : [0];
      g.beginPath(); g.moveTo(-r * 0.55, -r * 0.25);
      g.quadraticCurveTo(-r * 1.5, Math.sin(sway) * r * 0.5, -r * 1.35, r * 0.05);
      g.quadraticCurveTo(-r * 1.15, r * 0.1, -r * 0.55, r * 0.25); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.ellipse(-r * 0.15, 0, r * 0.75, r * 0.65, 0, 0, TAU); g.fill(); g.stroke();
      for (k = 0; k < angs.length; k++) {
        var ha = angs[k] + Math.sin(sway * 1.3 + k * 1.7) * 0.15;
        var hx = Math.cos(ha) * r * 1.05, hy = Math.sin(ha) * r * 1.05;
        g.save(); g.lineCap = 'round';
        g.strokeStyle = edge; g.lineWidth = r * 0.34;
        g.beginPath(); g.moveTo(r * 0.2, hy * 0.25); g.quadraticCurveTo(r * 0.6, hy * 0.4, hx, hy); g.stroke();
        g.strokeStyle = col; g.lineWidth = r * 0.24; g.stroke();
        g.restore();
        circ(g, hx, hy, r * 0.27); g.fill(); g.stroke();
        g.fillStyle = '#7dff6a';
        circ(g, hx + r * 0.1, hy - r * 0.1, r * 0.06); g.fill();
        circ(g, hx + r * 0.1, hy + r * 0.1, r * 0.06); g.fill();
        g.fillStyle = col;
      }
    } else if (shape === 'titan') {
      // Titan: schwerer Panzerleib mit Hörnern und glühenden Rissen
      var glow = 0.5 + 0.5 * Math.sin(now / 300);
      g.fillStyle = edge;
      for (k = -1; k <= 1; k += 2) {
        g.beginPath(); g.moveTo(r * 0.35, k * r * 0.55); g.quadraticCurveTo(r * 1.1, k * r * 1.05, r * 1.25, k * r * 0.55);
        g.lineTo(r * 0.6, k * r * 0.35); g.closePath(); g.fill();
      }
      g.fillStyle = col;
      g.beginPath();
      for (k = 0; k < 10; k++) {
        var ta = k / 10 * TAU, tr = r * (k % 2 ? 0.9 : 1.02);
        if (k === 0) g.moveTo(Math.cos(ta) * tr, Math.sin(ta) * tr); else g.lineTo(Math.cos(ta) * tr, Math.sin(ta) * tr);
      }
      g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = 'hsl(40,100%,' + (55 + 20 * glow) + '%)'; g.lineWidth = 0.04;
      g.beginPath(); g.moveTo(-r * 0.7, -r * 0.3); g.lineTo(-r * 0.25, -r * 0.05); g.lineTo(-r * 0.4, r * 0.4); g.stroke();
      g.beginPath(); g.moveTo(-r * 0.1, r * 0.75); g.lineTo(r * 0.05, r * 0.35); g.stroke();
      g.beginPath(); g.moveTo(-r * 0.2, -r * 0.8); g.lineTo(0, -r * 0.45); g.stroke();
    } else {
      // Koloss: großer Körper mit rotierenden Zacken und glühendem Kern
      var pulse = 0.5 + 0.5 * Math.sin(now / 240);
      g.beginPath();
      for (k = 0; k < 14; k++) {
        var rr = k % 2 ? r * 0.82 : r * 1.12, aa = now / 3000 + k / 14 * TAU;
        if (k === 0) g.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr); else g.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
      }
      g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#2a0d33'; circ(g, -r * 0.1, 0, r * 0.5); g.fill();
      g.fillStyle = 'hsl(300,100%,' + (60 + 20 * pulse) + '%)';
      circ(g, -r * 0.1, 0, r * (0.22 + 0.05 * pulse)); g.fill();
    }

    // Merkmal der Fähigkeit auf dem Rücken
    if (def.heal) {
      g.fillStyle = '#ffffff';
      g.fillRect(-r * 0.42, -r * 0.1, r * 0.5, r * 0.2);
      g.fillRect(-r * 0.27, -r * 0.25, r * 0.2, r * 0.5);
    }
    if (def.armor && shape !== 'boss') {
      g.fillStyle = 'rgba(255,255,255,0.25)';
      rrect(g, -r * 0.6, -r * 0.55, r * 0.5, r * 1.1, r * 0.15); g.fill();
    }
    if (def.icy) {
      // Eiskristall auf dem Rücken
      g.save(); g.translate(-r * 0.25, 0); g.strokeStyle = '#ffffff'; g.lineWidth = 0.03;
      for (k = 0; k < 3; k++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-r * 0.32, 0); g.lineTo(r * 0.32, 0); g.stroke(); }
      g.restore();
    }

    // Augen: immer gleich gebaut, schauen nach vorn (Laufrichtung); die Hydra hat sie an den Köpfen
    if (shape !== 'hydra') {
      var er = Math.max(0.045, r * (shape === 'brood' ? 0.13 : shape === 'giant' ? 0.14 : 0.24));
      var ex = r * (shape === 'dart' || shape === 'boss' || shape === 'titan' ? 0.55 : shape === 'brood' ? 0.82 : shape === 'giant' ? 0.5 : 0.42);
      var ey = r * (shape === 'brood' ? 0.17 : shape === 'giant' ? 0.17 : 0.36);
      g.fillStyle = '#ffffff';
      circ(g, ex, -ey, er); g.fill();
      circ(g, ex, ey, er); g.fill();
      g.fillStyle = shape === 'boss' ? '#ff3df0' : shape === 'titan' ? '#ff3b1f' : shape === 'giant' ? '#1c6fff' : '#10182a';
      circ(g, ex + er * 0.35, -ey, er * 0.5); g.fill();
      circ(g, ex + er * 0.35, ey, er * 0.5); g.fill();
    }
    g.restore();

    // Frostriese: Warnring kurz vor der Eiswelle
    if (e.type === 'giant' && e.frostT < 1.5) {
      g.save();
      g.globalAlpha = 0.3 + 0.5 * (1 - e.frostT / 1.5);
      g.strokeStyle = '#bfe9ff'; g.lineWidth = 0.05; g.setLineDash([0.15, 0.12]);
      circ(g, e.x, e.y, GIANT_R); g.stroke();
      g.restore();
    }

    // Geist: gestrichelter Umriss, solange niemand ihn sieht; erfasst ein lila Ring
    if (e.ghost) {
      g.save();
      g.strokeStyle = hidden ? 'rgba(200,190,255,0.5)' : 'rgba(190,150,255,0.9)';
      g.lineWidth = 0.035;
      if (hidden) g.setLineDash([0.08, 0.08]);
      circ(g, e.x, e.y - lift, r + 0.08); g.stroke();
      g.restore();
    }
    if (hidden) return; // keine Lebensleiste, solange getarnt

    if (e.shield > 0) {
      // Schild-Blase, wird mit dem Schild dünner
      var sf = e.shield / e.shieldMax, lava = e.type === 'titan';
      g.save();
      g.globalAlpha = 0.18 + 0.2 * sf; g.fillStyle = lava ? '#ff7a2f' : '#8fc8ff';
      circ(g, e.x, e.y - lift, r + 0.13); g.fill();
      g.globalAlpha = 0.5 + 0.4 * sf; g.strokeStyle = lava ? '#ffd28a' : '#cfe6ff'; g.lineWidth = 0.035;
      g.beginPath(); g.arc(e.x, e.y - lift, r + 0.13, -2.4 + now / 600, -2.4 + now / 600 + 4.2); g.stroke();
      g.restore();
    }

    var top = e.y - lift - r - 0.2;
    if (e.shieldMax && e.shield < e.shieldMax && e.shield > 0) {
      var sbw = Math.max(0.5, r * 2.2), sbx = e.x - sbw / 2;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(sbx - 0.02, top - 0.12, sbw + 0.04, 0.09);
      g.fillStyle = '#8fc8ff'; g.fillRect(sbx, top - 0.1, sbw * e.shield / e.shieldMax, 0.05);
    }
    if (e.hp < e.max) {
      var bw = Math.max(0.5, r * 2.2), bx = e.x - bw / 2;
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(bx - 0.02, top - 0.02, bw + 0.04, 0.1);
      g.fillStyle = e.hp / e.max > 0.5 ? '#46e36a' : (e.hp / e.max > 0.25 ? '#ffb84d' : '#ff5d73');
      g.fillRect(bx, top, bw * Math.max(0, e.hp / e.max), 0.06);
    }
    if (e.armor) {
      // kleines Schild-Symbol: nur Explosionen helfen
      g.fillStyle = '#c8ccd2'; g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 0.02;
      var sx = e.x + r * 0.9, sy = top - 0.02;
      g.beginPath(); g.moveTo(sx - 0.08, sy - 0.07); g.lineTo(sx + 0.08, sy - 0.07); g.lineTo(sx + 0.08, sy + 0.02);
      g.quadraticCurveTo(sx, sy + 0.12, sx - 0.08, sy + 0.02); g.closePath(); g.fill(); g.stroke();
    }
    if (e.slowT > 0) {
      g.strokeStyle = 'rgba(140,238,255,0.85)'; g.lineWidth = 0.04;
      circ(g, e.x, e.y - lift, r + 0.07); g.stroke();
    }
  }

  /* ---------- Gelände zeichnen ----------
     Alles, was sich nicht bewegt, wird einmal pro Karte und Größe in ein Zwischenbild gemalt. */

  var LIGHT = { wueste: true, schnee: true };
  function isLight() { return !!LIGHT[S.path.biome]; }

  function drawObstacle(g, o, biome) {
    var x = o.x, y = o.y, r = o.r, s = o.s, i;
    g.save();
    g.translate(x, y);
    // Schatten
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.beginPath(); g.ellipse(r * 0.15, r * 0.35, r * 0.95, r * 0.55, 0, 0, TAU); g.fill();
    if (o.kind === 'tree') {
      var greens = biome === 'nacht' ? ['#1f3b2e', '#28503b', '#33644a'] : ['#2f5d2a', '#3d7a35', '#4f9444'];
      g.fillStyle = '#5b3b22'; g.fillRect(-0.05, 0.05, 0.1, r * 0.6);
      g.fillStyle = greens[0]; circ(g, -r * 0.35, 0, r * 0.62); g.fill();
      g.fillStyle = greens[1]; circ(g, r * 0.3, -r * 0.05, r * 0.66); g.fill();
      g.fillStyle = greens[2]; circ(g, 0, -r * 0.4, r * 0.6); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.14)'; circ(g, -r * 0.15, -r * 0.6, r * 0.25); g.fill();
    } else if (o.kind === 'bush') {
      g.fillStyle = '#3a6e31'; circ(g, -r * 0.4, r * 0.1, r * 0.5); g.fill();
      g.fillStyle = '#4c8a3f'; circ(g, r * 0.35, r * 0.05, r * 0.52); g.fill();
      g.fillStyle = '#5ea24e'; circ(g, 0, -r * 0.3, r * 0.5); g.fill();
      g.fillStyle = '#e86a8a'; circ(g, r * 0.2, -r * 0.35, 0.04); g.fill(); circ(g, -r * 0.3, 0, 0.035); g.fill();
    } else if (o.kind === 'pine') {
      g.fillStyle = '#5b3b22'; g.fillRect(-0.04, r * 0.45, 0.08, r * 0.4);
      for (i = 0; i < 3; i++) {
        var yy = r * (0.5 - i * 0.45), w = r * (0.95 - i * 0.22);
        g.fillStyle = i % 2 ? '#2e6048' : '#25523c';
        g.beginPath(); g.moveTo(-w, yy); g.lineTo(0, yy - r * 0.75); g.lineTo(w, yy); g.closePath(); g.fill();
        g.fillStyle = '#f4f8fb';
        g.beginPath(); g.moveTo(-w * 0.35, yy - r * 0.48); g.lineTo(0, yy - r * 0.75); g.lineTo(w * 0.35, yy - r * 0.48); g.closePath(); g.fill();
      }
    } else if (o.kind === 'cactus') {
      g.fillStyle = '#4f8f3a';
      rrect(g, -r * 0.2, -r * 0.85, r * 0.4, r * 1.6, r * 0.2); g.fill();
      rrect(g, -r * 0.7, -r * 0.35, r * 0.28, r * 0.7, r * 0.14); g.fill();
      rrect(g, r * 0.42, -r * 0.6, r * 0.28, r * 0.6, r * 0.14); g.fill();
      g.fillRect(-r * 0.6, r * 0.1, r * 0.5, r * 0.2);
      g.fillRect(r * 0.1, -r * 0.2, r * 0.45, r * 0.2);
      g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 0.02;
      g.beginPath(); g.moveTo(0, -r * 0.75); g.lineTo(0, r * 0.7); g.stroke();
      if (s > 0.6) { g.fillStyle = '#ff7aa8'; circ(g, 0, -r * 0.85, 0.05); g.fill(); }
    } else if (o.kind === 'ice') {
      g.fillStyle = '#9fd3f2';
      g.beginPath(); g.moveTo(-r * 0.8, r * 0.5); g.lineTo(-r * 0.4, -r * 0.7); g.lineTo(0, r * 0.1); g.lineTo(r * 0.35, -r * 0.9); g.lineTo(r * 0.85, r * 0.5); g.closePath(); g.fill();
      g.fillStyle = '#dff2fd';
      g.beginPath(); g.moveTo(-r * 0.4, -r * 0.7); g.lineTo(-r * 0.15, r * 0.4); g.lineTo(-r * 0.6, r * 0.5); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 0.025;
      g.beginPath(); g.moveTo(r * 0.35, -r * 0.9); g.lineTo(r * 0.5, r * 0.4); g.stroke();
    } else if (o.kind === 'crystal') {
      var cols = ['#c45cff', '#ff9a3c'];
      for (i = 0; i < 3; i++) {
        var a = -0.5 + i * 0.5, len = r * (1 - Math.abs(i - 1) * 0.3);
        g.save(); g.rotate(a);
        g.fillStyle = cols[i % 2];
        g.beginPath(); g.moveTo(-r * 0.15, r * 0.4); g.lineTo(0, -len); g.lineTo(r * 0.15, r * 0.4); g.closePath(); g.fill();
        g.restore();
      }
    } else if (o.kind === 'ruin') {
      g.fillStyle = '#4c566e'; g.fillRect(-r * 0.8, -r * 0.2, r * 0.6, r * 0.75);
      g.fillStyle = '#5b6680'; g.fillRect(-r * 0.1, -r * 0.75, r * 0.45, r * 1.3);
      g.fillStyle = '#3f485d'; g.fillRect(r * 0.45, r * 0.05, r * 0.4, r * 0.5);
      g.fillStyle = 'rgba(90,160,110,0.6)'; g.fillRect(-r * 0.1, -r * 0.75, r * 0.45, r * 0.12);
    } else if (o.kind === 'mushroom') {
      g.fillStyle = '#d8d2e8'; g.fillRect(-r * 0.12, -r * 0.1, r * 0.24, r * 0.6);
      g.fillStyle = '#9b6bff';
      g.beginPath(); g.ellipse(0, -r * 0.15, r * 0.7, r * 0.45, 0, Math.PI, 0); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.7)'; circ(g, -r * 0.25, -r * 0.35, 0.04); g.fill(); circ(g, r * 0.2, -r * 0.4, 0.035); g.fill();
    } else {
      // Fels (auch Lavagestein)
      var lava = o.kind === 'lavarock';
      var base = lava ? '#1b1210' : (biome === 'wueste' ? '#a9825a' : biome === 'schnee' ? '#7f8c99' : '#7d8288');
      var top = lava ? '#2c1d19' : (biome === 'wueste' ? '#c9a274' : biome === 'schnee' ? '#a6b3bf' : '#a3a8ae');
      g.fillStyle = base;
      g.beginPath();
      for (i = 0; i < 7; i++) {
        var aa = i / 7 * TAU + s, rr = r * (0.75 + 0.25 * Math.abs(Math.sin(i * 2.3 + s * 9)));
        if (i === 0) g.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr * 0.85); else g.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr * 0.85);
      }
      g.closePath(); g.fill();
      g.fillStyle = top;
      g.beginPath(); g.ellipse(-r * 0.15, -r * 0.2, r * 0.5, r * 0.32, -0.3, 0, TAU); g.fill();
      if (lava) {
        g.strokeStyle = '#ff7a1a'; g.lineWidth = 0.03;
        g.beginPath(); g.moveTo(-r * 0.5, 0); g.lineTo(-r * 0.1, r * 0.15); g.lineTo(r * 0.3, -r * 0.1); g.lineTo(r * 0.6, r * 0.1); g.stroke();
      }
      if (biome === 'schnee') { g.fillStyle = '#f4f8fb'; g.beginPath(); g.ellipse(-r * 0.1, -r * 0.45, r * 0.45, r * 0.16, -0.2, 0, TAU); g.fill(); }
    }
    g.restore();
  }

  // Umriss einer Hügelfläche als ein Pfad (Kreise je Feld + Brücken zu Nachbarfeldern), pad = größer/kleiner
  function hillShape(g, h, pad, ox, oy) {
    var rr = 0.5 + pad;
    g.beginPath();
    for (var k = 0; k < h.cells.length; k++) {
      var c = h.cells[k][0], r = h.cells[k][1], cx = c + 0.5 + (ox || 0), cy = r + 0.5 + (oy || 0);
      g.moveTo(cx + rr, cy); g.arc(cx, cy, rr, 0, TAU);
      if (h.set[(c + 1) + ',' + r]) g.rect(cx, cy - rr, 1, 2 * rr);
      if (h.set[c + ',' + (r + 1)]) g.rect(cx - rr, cy, 2 * rr, 1);
      if (h.set[(c + 1) + ',' + r] && h.set[c + ',' + (r + 1)] && h.set[(c + 1) + ',' + (r + 1)]) g.rect(cx, cy, 1, 1);
    }
  }
  function drawHill(g, h, B) {
    g.fillStyle = 'rgba(0,0,0,0.22)'; hillShape(g, h, 0.14, 0.06, 0.1); g.fill('nonzero');
    g.fillStyle = B.hillEdge; hillShape(g, h, 0.14); g.fill('nonzero');
    g.fillStyle = B.hill; hillShape(g, h, 0.05); g.fill('nonzero');
    // obere Terrasse etwas heller, dadurch wirkt die Fläche erhöht
    g.fillStyle = 'rgba(255,255,255,0.12)'; hillShape(g, h, -0.16); g.fill('nonzero');
    g.fillStyle = 'rgba(255,255,255,0.08)'; hillShape(g, h, -0.32); g.fill('nonzero');
  }

  function drawDeco(g, d, kind) {
    if (kind === 'grass') {
      g.strokeStyle = 'rgba(30,70,25,0.55)'; g.lineWidth = 0.025;
      g.beginPath();
      g.moveTo(d.x - 0.06, d.y); g.lineTo(d.x - 0.09, d.y - 0.12);
      g.moveTo(d.x, d.y); g.lineTo(d.x, d.y - 0.16);
      g.moveTo(d.x + 0.06, d.y); g.lineTo(d.x + 0.1, d.y - 0.11);
      g.stroke();
      if (d.s > 0.85) { g.fillStyle = d.s > 0.93 ? '#ffe566' : '#ffffff'; circ(g, d.x, d.y - 0.17, 0.035); g.fill(); }
    } else if (kind === 'pebble') {
      g.fillStyle = 'rgba(120,85,45,0.45)';
      g.beginPath(); g.ellipse(d.x, d.y, 0.05 + d.s * 0.05, 0.035 + d.s * 0.03, d.t, 0, TAU); g.fill();
    } else if (kind === 'flake') {
      g.strokeStyle = 'rgba(140,165,190,0.55)'; g.lineWidth = 0.018;
      g.beginPath();
      for (var i = 0; i < 3; i++) {
        var a = d.t + i * Math.PI / 3, l = 0.05 + d.s * 0.05;
        g.moveTo(d.x - Math.cos(a) * l, d.y - Math.sin(a) * l); g.lineTo(d.x + Math.cos(a) * l, d.y + Math.sin(a) * l);
      }
      g.stroke();
    }
    // ember und firefly sind bewegt und werden pro Bild gezeichnet
  }

  var groundCache = null, groundKey = '';
  function groundImage() {
    var key = S.path.name + '|' + (S.path.code || '') + '|' + cv.width;
    if (groundCache && groundKey === key) return groundCache;
    var c = groundCache || document.createElement('canvas');
    c.width = cv.width; c.height = cv.height;
    var g = c.getContext('2d'), k = cv.width / N, B = BIOMES[S.path.biome], T = S.path.terrain, i;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.fillStyle = B.ground; g.fillRect(0, 0, N, N);
    for (i = 0; i < T.blots.length; i++) {
      var b = T.blots[i];
      g.fillStyle = b.dark ? B.ground3 : B.ground2;
      g.globalAlpha = 0.55;
      circ(g, b.x, b.y, b.r); g.fill();
    }
    g.globalAlpha = 1;
    // Wasser / Lava
    // Wasser als zusammenhängende Fläche: Kreise je Feld plus Brücken zu Nachbarfeldern
    var wset = {};
    for (i = 0; i < T.water.length; i++) wset[T.water[i][0] + ',' + T.water[i][1]] = true;
    // one single path, filled once: overlapping parts do not get darker
    function lakeShape(pad) {
      g.beginPath();
      for (var w = 0; w < T.water.length; w++) {
        var cx = T.water[w][0] + 0.5, cy = T.water[w][1] + 0.5, rr = 0.5 + pad;
        g.moveTo(cx + rr, cy); g.arc(cx, cy, rr, 0, TAU);
        if (wset[(T.water[w][0] + 1) + ',' + T.water[w][1]]) g.rect(cx, cy - rr, 1, 2 * rr);
        if (wset[T.water[w][0] + ',' + (T.water[w][1] + 1)]) g.rect(cx - rr, cy, 2 * rr, 1);
      }
      g.fill('nonzero');
    }
    g.fillStyle = B.edge; g.globalAlpha = 0.35; lakeShape(0.2);
    g.globalAlpha = 1; g.fillStyle = B.water; lakeShape(0.12);
    g.fillStyle = B.water2; g.globalAlpha = 0.45; lakeShape(-0.18);
    g.globalAlpha = 1;
    // Weg: Rand und Bahn
    var pts = S.path.pts;
    function trace() { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (var j = 1; j < pts.length; j++) g.lineTo(pts[j].x, pts[j].y); }
    g.lineJoin = 'round'; g.lineCap = 'butt';
    g.strokeStyle = B.edge; g.lineWidth = 0.94; trace(); g.stroke();
    g.strokeStyle = B.path; g.lineWidth = 0.8; trace(); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.06)'; g.lineWidth = 0.5; trace(); g.stroke();
    for (i = 0; i < T.hills.length; i++) drawHill(g, T.hills[i], B);
    for (i = 0; i < T.deco.length; i++) drawDeco(g, T.deco[i], B.deco);
    var obs = T.obstacles.slice().sort(function (a, b2) { return a.y - b2.y; });
    for (i = 0; i < obs.length; i++) drawObstacle(g, obs[i], S.path.biome);
    groundCache = c; groundKey = key;
    return c;
  }

  function drawGround(g, now) {
    g.drawImage(groundImage(), 0, 0, N, N);
    var B = BIOMES[S.path.biome], T = S.path.terrain, i;
    // laufende Striche in Gehrichtung
    var pts = S.path.pts;
    g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.setLineDash([0.12, 0.38]);
    g.lineDashOffset = -(now / 1000) * 0.6;
    g.strokeStyle = B.dash; g.lineWidth = 0.045; g.lineJoin = 'round'; g.stroke();
    g.setLineDash([]);
    // Wasser glitzert, Lava glüht
    if (T.water.length) {
      var pulse = 0.5 + 0.5 * Math.sin(now / 700);
      g.globalAlpha = S.path.biome === 'lava' ? 0.25 + 0.3 * pulse : 0.18 + 0.15 * pulse;
      g.fillStyle = S.path.biome === 'lava' ? '#ffe08a' : '#ffffff';
      for (i = 0; i < T.water.length; i++) {
        var wc = T.water[i];
        g.fillRect(wc[0] + 0.2 + 0.2 * Math.sin(now / 900 + i), wc[1] + 0.45, 0.3, 0.04);
      }
      g.globalAlpha = 1;
    }
    // bewegte Deko: Glut steigt auf, Glühwürmchen blinken
    if (B.deco === 'ember' || B.deco === 'firefly') {
      for (i = 0; i < T.deco.length; i += 2) {
        var d = T.deco[i];
        if (B.deco === 'ember') {
          var ph = ((now / 2600) + d.s) % 1;
          g.globalAlpha = (1 - ph) * 0.8;
          g.fillStyle = ph < 0.5 ? '#ffb84d' : '#ff6a1a';
          circ(g, d.x + Math.sin(now / 500 + d.t) * 0.08, d.y - ph * 0.7, 0.035); g.fill();
        } else {
          var bl = 0.5 + 0.5 * Math.sin(now / 400 + d.t * 3);
          g.globalAlpha = bl * bl * 0.9;
          g.fillStyle = '#e8ff8a';
          circ(g, d.x + Math.sin(now / 1300 + d.t) * 0.2, d.y + Math.cos(now / 1700 + d.t) * 0.15, 0.04); g.fill();
        }
      }
      g.globalAlpha = 1;
    }
    // Hügel hervorheben, wenn ein Hügel-Turm gewählt ist
    if (S.armed && TOWERS[S.armed].hill && state === 'playing') {
      // die Flächen pulsieren leicht, damit man sieht, wo Hügel-Truppen hindürfen
      var hp = 0.5 + 0.5 * Math.sin(now / 250);
      g.fillStyle = (isLight() ? 'rgba(20,30,50,' : 'rgba(255,255,255,') + (0.12 + 0.16 * hp) + ')';
      for (i = 0; i < T.hills.length; i++) { hillShape(g, T.hills[i], 0.05); g.fill('nonzero'); }
    }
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

    // Reichweite: gewählter Turm bzw. Vorschau unter der Maus (auf hellem Boden dunkel, sonst hell)
    var light = isLight();
    var rangeFill = light ? 'rgba(20,30,50,0.1)' : 'rgba(255,255,255,0.09)';
    var rangeLine = light ? 'rgba(20,30,50,0.5)' : 'rgba(255,255,255,0.45)';
    var show = S.selected;
    if (show) {
      g.fillStyle = rangeFill;
      g.strokeStyle = rangeLine;
      g.lineWidth = 0.03;
      circ(g, show.x, show.y, TOWERS[show.type].lv[show.lv].range); g.fill(); g.stroke();
    }
    if (S.armed && hover && state === 'playing') {
      var sp = snapFor(S.armed, hover.x, hover.y);
      var hx = sp.x, hy = sp.y;
      var ok = canBuild(S.armed, hx, hy), def = TOWERS[S.armed];
      if (hx >= 0 && hy >= 0 && hx <= N && hy <= N) {
        g.fillStyle = ok ? rangeFill : 'rgba(255,93,115,0.15)';
        g.strokeStyle = ok ? rangeLine : 'rgba(255,93,115,0.7)';
        g.lineWidth = 0.03;
        circ(g, hx, hy, ok ? def.lv[0].range : TOWER_R + 0.05); g.fill(); g.stroke();
        g.globalAlpha = ok ? 0.65 : 0.35;
        drawTowerShape(g, S.armed, 0, hx, hy, -Math.PI / 2, now, 0);
        g.globalAlpha = 1;
      }
    }

    // gewählter Aufklärer: Linien zu den Türmen, denen er Thermalsicht gibt
    if (S.selected && TOWERS[S.selected.type].support) {
      g.strokeStyle = 'rgba(185,140,255,0.7)'; g.lineWidth = 0.03; g.setLineDash([0.08, 0.08]);
      for (i = 0; i < S.towers.length; i++) {
        var lt = S.towers[i];
        if (scoutedBy(lt) === S.selected) { g.beginPath(); g.moveTo(S.selected.x, S.selected.y); g.lineTo(lt.x, lt.y); g.stroke(); }
      }
      g.setLineDash([]);
    }
    for (i = 0; i < S.towers.length; i++) {
      var t = S.towers[i];
      drawTowerShape(g, t.type, t.lv, t.x, t.y, t.ang, now, t.recoil);
      if (t.frozen > 0) {
        // Eisschicht über dem Turm
        g.save();
        g.globalAlpha = Math.min(1, t.frozen * 2) * 0.75;
        g.fillStyle = '#d6f1ff'; circ(g, t.x, t.y, 0.44); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = 0.035;
        for (var fz = 0; fz < 3; fz++) {
          var fa = fz * Math.PI / 3;
          g.beginPath(); g.moveTo(t.x - Math.cos(fa) * 0.26, t.y - Math.sin(fa) * 0.26); g.lineTo(t.x + Math.cos(fa) * 0.26, t.y + Math.sin(fa) * 0.26); g.stroke();
        }
        g.restore();
      }
      if (!ownThermal(t) && scoutedBy(t)) {
        // kleines lila Auge oben rechts: sieht Geister dank Aufklärer
        g.fillStyle = '#10182a'; circ(g, t.x + 0.3, t.y - 0.3, 0.1); g.fill();
        g.fillStyle = '#b98cff'; circ(g, t.x + 0.3, t.y - 0.3, 0.07); g.fill();
        g.fillStyle = '#10182a'; circ(g, t.x + 0.3, t.y - 0.3, 0.03); g.fill();
      }
    }
    if (S.selected) {
      g.strokeStyle = light ? '#1b2740' : '#ffffff'; g.lineWidth = 0.05;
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

    // Feuerflächen (unter den Gegnern)
    for (i = 0; i < S.fires.length; i++) {
      s = S.fires[i];
      var fa = Math.min(1, s.life / 0.4) * (0.75 + 0.25 * Math.sin(now / 90 + s.seed));
      g.globalAlpha = 0.35 * fa; g.fillStyle = '#ff6a1a'; circ(g, s.x, s.y, s.r); g.fill();
      g.globalAlpha = 0.5 * fa; g.fillStyle = '#ffc14d'; circ(g, s.x, s.y, s.r * 0.55); g.fill();
      for (var fk = 0; fk < 5; fk++) {
        var fang = s.seed + fk * 1.26 + now / 700, fr = s.r * (0.3 + 0.5 * ((fk * 0.37 + now / 900) % 1));
        g.globalAlpha = 0.7 * fa; g.fillStyle = fk % 2 ? '#ffe08a' : '#ff8a3d';
        circ(g, s.x + Math.cos(fang) * fr, s.y + Math.sin(fang) * fr - 0.05, 0.05); g.fill();
      }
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

    // Endboss: großer Lebensbalken unten
    for (i = 0; i < S.enemies.length; i++) {
      var ti = S.enemies[i];
      var tdef = ENEMIES[ti.type];
      if (!tdef.final || ti.dead) continue;
      var bw2 = cv.width * 0.7, bx2 = (cv.width - bw2) / 2, bh2 = Math.max(8, k * 0.28), by2 = cv.height - k * 0.3 - bh2;
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(bx2 - 3, by2 - 3, bw2 + 6, bh2 + 6);
      g.fillStyle = tdef.color;
      g.fillRect(bx2, by2, bw2 * Math.max(0, ti.hp / ti.max), bh2);
      if (ti.shield > 0) { g.fillStyle = ti.type === 'titan' ? 'rgba(255,210,138,0.9)' : 'rgba(143,200,255,0.85)'; g.fillRect(bx2, by2, bw2 * Math.min(1, ti.shield / ti.max), bh2 * 0.45); }
      g.fillStyle = 'rgba(255,255,255,0.5)';
      tdef.marks.forEach(function (m) { g.fillRect(bx2 + bw2 * m, by2, 2, bh2); });
      g.font = '800 ' + Math.round(k * 0.3) + 'px ' + C.font;
      g.lineWidth = Math.max(2, k * 0.08);
      g.strokeStyle = C.bg; g.fillStyle = '#ffffff';
      var tl = tdef.name.toUpperCase() + ' · ' + Math.ceil(Math.max(0, ti.hp)) + (ti.shield > 0 ? (ti.type === 'titan' ? ' + Kruste ' : ' + Schild ') + Math.ceil(ti.shield) : '');
      g.strokeText(tl, cv.width / 2, by2 - k * 0.28);
      g.fillText(tl, cv.width / 2, by2 - k * 0.28);
      break;
    }

    // Gegner-Info: beim Überfahren mit der Maus oder nach Antippen
    if (inspect && (inspect.dead || S.enemies.indexOf(inspect) < 0)) inspect = null;
    var tipE = (peek && state === 'playing' && enemyAt(peek.x, peek.y)) || inspect;
    if (tipE) drawEnemyTip(g, k, tipE);
  }

  // Info-Kasten über einem Gegner: Name, genaues Leben, Skills mit Erklärung (in Pixeln)
  function drawEnemyTip(g, k, e) {
    var def = ENEMIES[e.type], lift = e.fly ? 0.26 : 0;
    var fs = Math.max(11, Math.round(k * 0.27)), lh = Math.round(fs * 1.3), pad = Math.round(fs * 0.6);
    var maxW = Math.min(N * k - 2 * pad, Math.round(k * 5.2));
    var lines = [];  // { t, font, color }
    var bold = '700 ' + fs + 'px ' + C.font, norm = '400 ' + fs + 'px ' + C.font;
    function wrapText(txt, font, color, indent) {
      g.font = font;
      var words = txt.split(' '), cur = '';
      for (var i = 0; i < words.length; i++) {
        var test = cur ? cur + ' ' + words[i] : words[i];
        if (cur && g.measureText(test).width > maxW - 2 * pad - (indent || 0)) { lines.push({ t: cur, font: font, color: color, ind: indent || 0 }); cur = words[i]; }
        else cur = test;
      }
      if (cur) lines.push({ t: cur, font: font, color: color, ind: indent || 0 });
    }
    lines.push({ t: def.name, font: '800 ' + Math.round(fs * 1.12) + 'px ' + C.font, color: def.color, ind: 0 });
    lines.push({ t: 'Leben ' + Math.max(0, Math.ceil(e.hp)) + ' / ' + e.max, font: bold, color: '#eef2f8', ind: 0 });
    if (e.shieldMax) lines.push({ t: 'Schild ' + Math.ceil(e.shield) + ' / ' + e.shieldMax, font: bold, color: '#8fc8ff', ind: 0 });
    def.skills.forEach(function (sk) {
      var name = SKILLS[sk].name + (sk === 'split' ? ' (' + def.split + ')' : '');
      lines.push({ t: name, font: bold, color: '#eef2f8', ind: 0 });
      wrapText(SKILLS[sk].text, norm, '#a9b4c6', Math.round(fs * 0.6));
    });
    if (e.slowT > 0) lines.push({ t: 'verlangsamt', font: bold, color: '#8ceeff', ind: 0 });
    var w = 0;
    lines.forEach(function (l) { g.font = l.font; w = Math.max(w, g.measureText(l.t).width + l.ind); });
    w = Math.ceil(w + 2 * pad);
    var h = lines.length * lh + 2 * pad - Math.round(lh - fs);
    var ex = e.x * k, ey = (e.y - lift) * k, gap = (e.r + 0.25) * k;
    var x = Math.round(Math.min(N * k - w - 4, Math.max(4, ex - w / 2)));
    var y = Math.round(ey - gap - h);
    if (y < 4) y = Math.round(Math.min(N * k - h - 4, ey + gap));
    // Ring um den Gegner
    g.strokeStyle = def.color; g.lineWidth = Math.max(2, k * 0.05);
    g.beginPath(); g.arc(ex, ey, (e.r + 0.1) * k, 0, TAU); g.stroke();
    // Kasten
    g.fillStyle = 'rgba(10,14,24,0.92)';
    g.strokeStyle = def.color; g.lineWidth = Math.max(1, k * 0.025);
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, Math.round(fs * 0.5)); else g.rect(x, y, w, h);
    g.fill(); g.stroke();
    g.textAlign = 'left'; g.textBaseline = 'top';
    for (var i = 0; i < lines.length; i++) {
      g.font = lines[i].font; g.fillStyle = lines[i].color;
      g.fillText(lines[i].t, x + pad + lines[i].ind, y + pad + i * lh);
    }
  }

  /* ---------- Oberfläche ---------- */

  A.addStyle(
    '#game-td{gap:12px}' +
    '#game-td.playing .top,#game-td.playing #tdMaps,#game-td.playing #tdRun,#game-td.playing #tdDiff{display:none}' +
    '.modes.c2{grid-template-columns:1fr 1fr}' +
    '#tdRun .mode span{min-height:38px;font-size:.875rem}' +
    '#tdResume{background:var(--food);color:#1a1206}' +
    '.td-stars{color:var(--food);letter-spacing:.1em}' +
    '.modes.c4{grid-template-columns:repeat(4,minmax(0,1fr))}' +
    '#tdDiff .mode span{min-height:38px;font-size:.875rem}' +
    /* Karten: jede Gruppe hat ihren eigenen Kasten mit Überschrift */
    '.td-card{display:grid;align-content:start;gap:8px;padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:14px}' +
    '.td-sec{display:flex;align-items:center;justify-content:space-between;gap:8px;font:700 .6875rem var(--font-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}' +
    /* Statusleiste: Basis-Leben als Balken, Gold groß, Welle und Punkte klein */
    '.td-hud{display:grid;gap:8px;padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:14px}' +
    '.td-base{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:10px}' +
    '.td-base .td-lbl{font:700 .6875rem var(--font-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}' +
    '.td-bar{position:relative;height:12px;border-radius:6px;background:var(--bg);overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}' +
    '.td-bar i{position:absolute;inset:0 auto 0 0;width:100%;border-radius:6px;background:#46e36a;transition:width .25s,background-color .25s}' +
    '.td-base b{font:700 1rem var(--font-mono);font-variant-numeric:tabular-nums;min-width:4.6em;text-align:right}' +
    '.td-base b small{color:var(--muted);font-size:.75rem;font-weight:600}' +
    '.td-base .hs-btn{min-height:32px;padding:0 10px;font-size:.8125rem}' +
    '.td-base .hs-btn:disabled{opacity:.45;cursor:not-allowed}' +
    '.td-res{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:8px}' +
    '.td-res>div{display:grid;gap:1px;padding:6px 10px;border-radius:10px;background:var(--bg)}' +
    '.td-res span{font:700 .625rem var(--font-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}' +
    '.td-res b{font:700 1.125rem/1.15 var(--font-mono);font-variant-numeric:tabular-nums}' +
    '.td-res .gold{background:rgba(255,184,77,.12);box-shadow:inset 0 0 0 1px rgba(255,184,77,.35)}' +
    '.td-res .gold span,.td-res .gold b{color:var(--food)}.td-res .gold b{font-size:1.375rem}' +
    /* Wellen-Kasten */
    '.td-act{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px}' +
    '.td-act .btn,.td-act .hs-btn{min-height:44px;padding:0 12px;white-space:nowrap}' +
    '.td-act .btn{font-size:1rem;overflow:hidden;text-overflow:ellipsis}' +
    '.td-act .hs-btn[aria-pressed=true]{background:var(--snake);color:var(--on-snake);border-color:transparent;font-weight:700}' +
    '.td-prog{height:6px;border-radius:3px;background:var(--bg);overflow:hidden}.td-prog i{display:block;height:100%;width:0;background:var(--snake);transition:width .2s}' +
    '.td-next{display:flex;flex-wrap:wrap;gap:4px 6px;min-height:1.6em;font-size:.8125rem;color:var(--muted)}' +
    '.td-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px 2px 6px;border-radius:999px;background:var(--bg);color:var(--fg);white-space:nowrap}' +
    '.td-chip i{width:9px;height:9px;border-radius:50%;flex:none}.td-chip b{font:700 .75rem var(--font-mono)}.td-chip em{font-style:normal;color:#b98cff;font-size:.75rem}' +
    /* Bauleiste */
    '.td-build{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}' +
    '.tw-btn span:not(.tw-cost){max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.6875rem}' +
    '.tw-btn{display:grid;justify-items:center;gap:1px;min-width:0;padding:7px 2px 6px;background:var(--bg);border:1px solid var(--line);border-radius:12px;color:var(--fg);font:500 .8125rem var(--font-display);cursor:pointer;touch-action:manipulation}' +
    '.tw-btn:hover{border-color:var(--muted)}' +
    '.tw-btn[aria-pressed=true]{border-color:var(--snake);box-shadow:inset 0 0 0 1px var(--snake);background:rgba(61,219,192,.08)}' +
    '.tw-btn:focus-visible{outline:2px solid var(--fg);outline-offset:2px}' +
    '.tw-ico{width:44px;height:44px;display:block}' +
    '.tw-cost{font:700 .8125rem var(--font-mono);color:var(--food)}' +
    '.tw-btn.poor{opacity:.55}.tw-btn.poor .tw-cost{color:var(--tongue)}' +
    '.td-hint{margin:0;min-height:2.8em;color:var(--muted);font-size:.8125rem;line-height:1.4}' +
    '.td-hint b{color:var(--fg)}' +
    /* gewählter Turm: farbiger Rand in Turmfarbe */
    '.td-sel{border-color:var(--tc,var(--line));box-shadow:inset 3px 0 0 var(--tc,transparent)}' +
    '.td-sel-head{display:flex;align-items:center;gap:8px}' +
    '.td-sel-head b{flex:1;min-width:0;font:700 1.0625rem var(--font-display)}' +
    '.td-pips{display:inline-flex;gap:3px;margin-left:8px;vertical-align:middle}.td-pips i{width:8px;height:8px;border-radius:50%;background:var(--line)}.td-pips i.on{background:var(--tc,var(--snake))}' +
    '.td-x{width:32px;height:32px;display:grid;place-items:center;border:0;border-radius:8px;background:transparent;color:var(--muted);font-size:1.1rem;cursor:pointer}.td-x:hover{background:var(--line);color:var(--fg)}' +
    '.td-info{display:grid;gap:10px;font-size:.8125rem;line-height:1.35}' +
    '.td-tbl{display:grid;grid-template-columns:auto 1fr auto;column-gap:10px;row-gap:3px;align-items:baseline}' +
    '.td-tbl .k{color:var(--muted)}.td-tbl .v{font:600 .8125rem var(--font-mono);text-align:right}' +
    '.td-tbl .n{font:700 .8125rem var(--font-mono);color:#3fcf6a;min-width:4.2em}' +
    '.td-tbl .n.down{color:var(--tongue)}.td-tbl .n:empty{min-width:0}' +
    '.td-info .td-sec{margin-bottom:4px}' +
    '.td-abl{display:grid;gap:3px}' +
    '.td-ab{display:flex;gap:6px;align-items:baseline}.td-ab b{font-weight:700;white-space:nowrap}.td-ab span{color:var(--muted)}' +
    '.td-ab.new b{color:#b98cff}.td-ab.new::before{content:"NEU";font:800 .625rem var(--font-display);color:#fff;background:#8a5cf0;border-radius:4px;padding:1px 4px;align-self:center}' +
    '.td-ab.off b{color:var(--muted);font-weight:500}' +
    '.td-sum{display:flex;justify-content:space-between;gap:8px;padding-top:6px;border-top:1px solid var(--line);color:var(--muted)}.td-sum b{color:var(--fg);font-family:var(--font-mono)}' +
    '.td-btns{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.td-btns .btn,.td-btns .hs-btn{min-height:40px;padding:0 10px;font-size:.9375rem}' +
    '.td-btns #tdUp{grid-column:1/-1;min-height:44px}' +
    '.td-btns #tdUp:disabled{opacity:.5;cursor:not-allowed}' +
    '.td-btns #tdMode[hidden]+#tdSell{grid-column:1/-1}' +
    /* Kartenname mit Code unter dem Spielfeld */
    '.td-mapname{margin:-4px 0 0;color:var(--muted);font-size:.8125rem;text-align:center}' +
    '.td-mapname b{color:var(--fg);font-family:var(--font-display)}' +
    '.td-mapname code{font:700 .8125rem var(--font-mono);color:var(--food);letter-spacing:.08em;user-select:all;-webkit-user-select:all}' +
    /* Code-Eingabe im Startfenster */
    '.td-code{display:flex;gap:6px;width:100%;max-width:280px}' +
    '#tdReroll{min-width:44px;padding:0 8px;font-size:1.15rem}' +
    '.td-code input{flex:1;min-width:0;min-height:40px;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--fg);font:700 1rem var(--font-mono);letter-spacing:.12em;text-transform:uppercase;text-align:center}' +
    '.td-code input:focus{outline:2px solid var(--snake);outline-offset:1px}' +
    '.td-code input.bad{outline:2px solid var(--tongue)}' +
    '.td-code .hs-btn{min-height:40px}' +
    '#tdWrap{border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.35)}' +
    '#tdOv{gap:8px;padding:14px;overflow:auto;justify-content:safe center}' +
    '#tdOv .ov-text{max-width:36ch}' +
    /* breiter Bildschirm: großes Spielfeld links, Bedienung rechts von oben nach unten:
       Status, Welle, Bauen, gewählter Turm */
    '.app.wide-td{max-width:1180px}' +
    '@media (min-width:900px){' +
      '#game-td{grid-template-columns:minmax(0,1fr) 340px;grid-template-rows:auto auto auto auto auto auto auto 1fr auto;grid-template-areas:"board top" "board maps" "board run" "board diff" "board hud" "board wave" "board dock" "board sel" "name .";column-gap:24px;align-items:start}' +
      '#game-td>.top{grid-area:top}#tdMaps{grid-area:maps}#tdRun{grid-area:run}#tdDiff{grid-area:diff}#tdHud{grid-area:hud}#tdWaveBox{grid-area:wave}#tdDock{grid-area:dock}#tdSel{grid-area:sel}' +
      '#tdWrap{grid-area:board;width:100%;max-width:calc(100vh - 120px);justify-self:center}' +
      '#tdMapName{grid-area:name}' +
      '#game-td.playing{grid-template-rows:auto auto auto 1fr auto;grid-template-areas:"board hud" "board wave" "board dock" "board sel" "name ."}' +
    '}'
  );

  var HTML =
    '<header class="top"><h1>Tower Defense</h1></header>' +
    '<fieldset class="modes" id="tdMaps"><legend class="sr">Karte</legend></fieldset>' +
    '<fieldset class="modes c2" id="tdRun"><legend class="sr">Modus</legend></fieldset>' +
    '<fieldset class="modes c4" id="tdDiff"><legend class="sr">Schwierigkeit</legend></fieldset>' +
    '<section class="td-hud" id="tdHud" aria-label="Spielstand">' +
      '<div class="td-base"><span class="td-lbl">Basis</span>' +
        '<div class="td-bar" role="img" id="tdHpBox" aria-label="Leben der Basis"><i id="tdHpBar"></i></div>' +
        '<b id="tdLives">100</b>' +
        '<button class="hs-btn" id="tdPause" type="button" disabled>Pause</button></div>' +
      '<div class="td-res">' +
        '<div class="gold"><span>Gold</span><b id="tdGold">0</b></div>' +
        '<div><span>Welle</span><b id="tdWave">0</b></div>' +
        '<div><span>Punkte</span><b id="tdScore">0</b></div>' +
      '</div>' +
    '</section>' +
    '<div class="board-wrap" id="tdWrap">' +
      '<canvas class="cv" id="tdCv" role="img" aria-label="Spielfeld mit 14 mal 14 Feldern"></canvas>' +
      '<div class="overlay" id="tdOv"><p class="ov-title" id="tdOvTitle">Bereit?</p><p class="ov-text" id="tdOvText"></p>' +
      '<button class="btn" id="tdResume" type="button" hidden></button>' +
      '<button class="btn" id="tdOvBtn" type="button">Spiel starten</button>' +
      '<div class="td-code" id="tdCode" hidden>' +
      '<button class="hs-btn" id="tdReroll" type="button" aria-label="Neue Zufallskarte" title="Neue Zufallskarte">🎲</button>' +
      '<input id="tdCodeIn" maxlength="5" placeholder="CODE" autocomplete="off" spellcheck="false" aria-label="Karten-Code">' +
      '<button class="hs-btn" id="tdCodeGo" type="button">Laden</button></div>' +
      '<button class="hs-btn" id="tdQuit" type="button" hidden>Runde aufgeben</button>' +
      '<button class="hs-btn" id="tdScores" type="button">Highscores</button></div>' +
    '</div>' +
    '<p class="td-mapname" id="tdMapName"></p>' +
    '<section class="td-card" id="tdWaveBox" aria-label="Wellen">' +
      '<div class="td-act">' +
        '<button class="btn" id="tdWaveBtn" type="button">▶ Welle 1</button>' +
        '<button class="hs-btn" id="tdSpeed" type="button" aria-label="Spielgeschwindigkeit">×1</button>' +
        '<button class="hs-btn" id="tdAuto" type="button" aria-pressed="false" aria-label="Wellen automatisch starten">Auto</button>' +
      '</div>' +
      '<div class="td-prog" id="tdProg" hidden><i id="tdProgBar"></i></div>' +
      '<div class="td-next" id="tdNext"></div>' +
    '</section>' +
    '<section class="td-card" id="tdDock" aria-label="Türme bauen">' +
      '<div class="td-sec">Türme bauen</div>' +
      '<div class="td-build" id="tdBuild"></div><p class="td-hint" id="tdHint"></p>' +
    '</section>' +
    '<section class="td-card td-sel" id="tdSel" hidden aria-label="Gewählter Turm">' +
      '<div class="td-sel-head"><b id="tdIH"></b><button class="td-x" type="button" data-act="close" aria-label="Turm abwählen">✕</button></div>' +
      '<div class="td-btns"><button class="btn" id="tdUp" type="button" data-act="up"></button>' +
      '<button class="hs-btn" id="tdMode" type="button" data-act="mode"></button>' +
      '<button class="hs-btn" id="tdSell" type="button" data-act="sell"></button></div>' +
      '<div class="td-info" id="tdIP"></div>' +
    '</section>';

  var cache = {};
  function setText(key, el, val) {
    if (cache[key] !== val) { cache[key] = val; el.textContent = val; }
  }
  function setHTML(key, el, val) {
    if (cache[key] !== val) { cache[key] = val; el.innerHTML = val; }
  }
  function esc(x) { return String(x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* Turm-Menü: Werte untereinander (grün = wird durch das nächste Upgrade besser),
     Fähigkeiten (lila „NEU“ = kommt mit dem nächsten Upgrade) und Bilanz des Turms */
  function towerPanel(t) {
    var def = TOWERS[t.type], st = def.lv[t.lv], nx = def.lv[t.lv + 1] || null;
    var rows = [];
    function row(label, cur, nxt, fmt, lowerIsBetter) {
      if (cur == null && nxt == null) return;
      var c = cur == null ? '–' : fmt(cur), n = '';
      if (nx && nxt != null && fmt(nxt) !== c) {
        var better = lowerIsBetter ? nxt < (cur || Infinity) : nxt > (cur || 0);
        n = '<span class="n' + (better ? '' : ' down') + '">→ ' + fmt(nxt) + '</span>';
      } else n = '<span class="n"></span>';
      rows.push('<span class="k">' + label + '</span><span class="v">' + c + '</span>' + n);
    }
    function f0(v) { return String(Math.round(v)); }
    function f1(v) { return v.toFixed(1); }
    function pct(v) { return Math.round(v * 100) + ' %'; }
    function sec(v) { return v.toFixed(1) + ' s'; }
    if (def.support) row('Radius', st.range, nx && nx.range, f1);
    else {
      row('Schaden', st.dmg, nx && nx.dmg, f0);
      row('Schüsse/s', 1 / st.rate, nx && 1 / nx.rate, f1);
      row('Schaden/s', st.dmg / st.rate, nx && nx.dmg / nx.rate, f0);
      row('Reichweite', st.range, nx && nx.range, f1);
    }
    if (st.splash) row('Explosion', st.splash, nx && nx.splash, function (v) { return v.toFixed(2); });
    if (st.slow) { row('Bremst', st.slow, nx && nx.slow, pct); row('Bremsdauer', st.slowT, nx && nx.slowT, sec); }
    if (st.burn || (nx && nx.burn)) row('Feuer/s', st.burn ? st.burn.dps : null, nx && nx.burn ? nx.burn.dps : null, f0);
    var have = towerAbils(t.type, t.lv), next = nx ? towerAbils(t.type, t.lv + 1) : have;
    if (!ownThermal(t) && scoutedBy(t)) { have = have.concat('scouted'); next = next.concat('scouted'); }
    var ab = have.map(function (k) { return '<div class="td-ab"><b>' + ABIL[k].name + '</b><span>' + ABIL[k].text + '</span></div>'; });
    next.forEach(function (k) { if (have.indexOf(k) < 0) ab.push('<div class="td-ab new"><b>' + ABIL[k].name + '</b><span>' + ABIL[k].text + '</span></div>'); });
    // Fähigkeiten, die erst auf späteren Stufen kommen (ausgegraut)
    for (var L = t.lv + 2; L < def.lv.length; L++) {
      towerAbils(t.type, L).forEach(function (k) {
        if (next.indexOf(k) < 0 && ab.join('').indexOf('>' + ABIL[k].name + '<') < 0) ab.push('<div class="td-ab off"><b>' + ABIL[k].name + '</b><span>ab Stufe ' + (L + 1) + '</span></div>');
      });
    }
    return '<div><div class="td-sec">Werte' + (nx ? ' · nächste Stufe' : '') + '</div><div class="td-tbl">' + rows.join('') + '</div></div>' +
      '<div><div class="td-sec">Fähigkeiten</div><div class="td-abl">' + ab.join('') + '</div></div>' +
      (def.support
        ? '<div class="td-sum"><span>Türme mit Thermalsicht <b>' + S.towers.filter(function (o) { return scoutedBy(o) === t; }).length + '</b></span></div>'
        : '<div class="td-sum"><span>Gesamtschaden <b>' + Math.round(t.dmgDone || 0) + '</b></span><span>Besiegt <b>' + (t.kills || 0) + '</b></span></div>');
  }

  function refreshUI() {
    if (!S) return;
    setText('wave', D.wave, S.mode === 'kampagne' ? S.wave + '/' + DIFFS[S.diff].rounds : String(S.wave));
    setHTML('lives', D.lives, Math.ceil(S.lives) + '<small> / ' + BASE_HP + '</small>');
    setText('gold', D.gold, S.gold);
    setText('score', D.score, S.score);
    var hpf = Math.max(0, S.lives / BASE_HP);
    if (cache.hpf !== hpf) {
      cache.hpf = hpf;
      D.hpBar.style.width = (hpf * 100) + '%';
      D.hpBar.style.backgroundColor = hpf > 0.5 ? '#46e36a' : (hpf > 0.25 ? '#ffb84d' : '#ff5d73');
      D.hpBox.setAttribute('aria-label', 'Basis ' + Math.ceil(S.lives) + ' von ' + BASE_HP + ' Leben');
    }

    var i, b;
    for (i = 0; i < TOWER_KEYS.length; i++) {
      b = D.tw[i];
      var key = TOWER_KEYS[i];
      var on = S.armed === key ? 'true' : 'false';
      if (cache['tw' + i] !== on) { cache['tw' + i] = on; b.setAttribute('aria-pressed', on); }
      var poor = S.gold < TOWERS[key].cost || (TOWERS[key].max && countOf(key) >= TOWERS[key].max);
      if (cache['twp' + i] !== poor) { cache['twp' + i] = poor; b.classList.toggle('poor', poor); }
    }

    // Dock: gewählter Turm (Werte und Knöpfe) oder Bauleiste mit Hinweis
    var t = S.selected;
    if (cache.selShown !== !!t) { cache.selShown = !!t; D.sel.hidden = !t; }
    if (t) {
      var def = TOWERS[t.type], st = def.lv[t.lv], uc = upgradeCost(t);
      var next = uc ? def.lv[t.lv + 1] : null;
      if (cache.tc !== def.color) { cache.tc = def.color; D.sel.style.setProperty('--tc', def.color); }
      var pips = '';
      for (var p = 0; p < def.lv.length; p++) pips += '<i' + (p <= t.lv ? ' class="on"' : '') + '></i>';
      setHTML('ih', D.ih, esc(def.name) + '<span class="td-pips" title="Stufe ' + (t.lv + 1) + ' von ' + def.lv.length + '">' + pips + '</span>');
      setHTML('ip', D.ip, towerPanel(t));
      setText('upTxt', D.up, uc ? '▲ Verbessern · ' + uc + ' Gold' : 'Höchste Stufe erreicht');
      var upOff = !uc || S.gold < uc;
      if (cache.upOff !== upOff) { cache.upOff = upOff; D.up.disabled = upOff; }
      setText('sellTxt', D.sell, 'Verkaufen · +' + refundOf(t));
      setText('modeTxt', D.mode, 'Ziel: ' + TARGET_LABEL[t.mode]);
      var noMode = !!def.support;
      if (cache.noMode !== noMode) { cache.noMode = noMode; D.mode.hidden = noMode; }
    }
    // Info zum gewählten Bau-Turm (nur wenn einer gewählt ist und kein gebauter Turm offen ist)
    var a = S.armed && !t ? TOWERS[S.armed] : null;
    if (cache.hintShown !== !!a) { cache.hintShown = !!a; D.hint.hidden = !a; }
    if (a) {
      var tr = towerTraits(S.armed, 0);
      setHTML('hint', D.hint, '<b>' + esc(a.name) + '</b> · ' + esc(a.info) + (tr ? ' (' + esc(tr) + ')' : '') + '. ' + esc(statLine(S.armed, a.lv[0], null)));
    }

    // Wellen-Knopf
    var label, dis = false, nextTxt, left = S.queue.length + S.enemies.length;
    if (state !== 'playing') { label = '▶ Welle ' + (S.wave + 1) + ' starten'; dis = true; }
    else if (S.running && canCallEarly()) label = '⏩ Welle ' + (S.wave + 1) + ' früher rufen · +' + (waveBonus(S.wave) + earlyBonus());
    else if (S.running) { label = 'Welle ' + S.wave + ' läuft …'; dis = true; }
    else label = '▶ Welle ' + (S.wave + 1) + ' starten';
    if (!S.running && S.mode === 'kampagne' && S.wave + 1 === DIFFS[S.diff].rounds && state === 'playing') label = '▶ Endkampf starten';
    if (S.running) nextTxt = '<span>Noch ' + left + ' Gegner</span>';
    else nextTxt = '<span>Als Nächstes:</span>' + waveChips(S.wave + 1);
    setText('waveBtn', D.waveBtn, label);
    if (cache.waveDis !== dis) { cache.waveDis = dis; D.waveBtn.disabled = dis; }
    setHTML('next', D.next, nextTxt);
    if (cache.prog !== S.running) { cache.prog = S.running; D.prog.hidden = !S.running; }
    if (S.running) {
      var pf = Math.round(100 * (1 - left / Math.max(left, S.waveTotal || 1)));
      if (cache.pf !== pf) { cache.pf = pf; D.progBar.style.width = pf + '%'; }
    }
  }

  function statLine(type, st, next) {
    if (TOWERS[type].support) return 'Radius ' + st.range.toFixed(1) + (next ? ' → ' + next.range.toFixed(1) : '') + '.';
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
    // dice and code entry only for the random map, and not while a round is paused
    var rnd = mapKey === 'zufall' && state !== 'paused';
    D.quit.hidden = state !== 'paused';
    D.reroll.hidden = !rnd;
    D.code.hidden = !rnd;
    var sv = state === 'ready' || state === 'over' ? loadSave() : null;
    D.resume.hidden = !sv;
    if (sv) D.resume.textContent = '▶ Weiterspielen: ' + saveLabel(sv);
    D.ov.hidden = false;
  }

  function renderMapName() {
    var p = S.path;
    D.mapName.textContent = '';
    var b = document.createElement('b');
    b.textContent = p.name;
    D.mapName.appendChild(b);
    if (p.code) {
      D.mapName.appendChild(document.createTextNode(' · Code '));
      var c = document.createElement('code');
      c.textContent = p.code;
      D.mapName.appendChild(c);
    }
  }

  function loadCode() {
    var seed = seedFromCode(D.codeIn.value);
    if (seed === null) {
      D.codeIn.classList.add('bad');
      D.codeIn.focus();
      return;
    }
    D.codeIn.classList.remove('bad');
    D.codeIn.value = '';
    setRandomSeed(seed);
    toReady(false);
  }

  function setLocked(lock) {
    D.root.classList.toggle('playing', lock);
    var inputs = D.root.querySelectorAll('#tdMaps input, #tdRun input, #tdDiff input');
    for (var i = 0; i < inputs.length; i++) inputs[i].disabled = lock;
  }

  function bestScore() { return A.scores.best(scoreKey(mapKey, diffKey, modeKey)); }

  function toReady(reroll) {
    state = 'ready';
    if (reroll && mapKey === 'zufall') rerollRandom();
    newGame();
    renderMapName();
    var intro = mapKey === 'zufall'
      ? '„' + S.path.name + '“.'
      : MAPS[mapKey].text;
    var Dd = DIFFS[diffKey];
    var modeTxt = modeKey === 'kampagne'
      ? ' Kampagne: ' + Dd.rounds + ' Wellen, am Ende kommt ' + (Dd.boss === 'brood' || Dd.boss === 'hydra' ? 'die ' : 'der ') + ENEMIES[Dd.boss].name + '. Sterne bisher: ' + starText(starsOf(mapKey, diffKey)) + '.'
      : ' Endlos: Die Wellen hören nie auf.';
    showOv('Bereit?', intro + ' Stufe ' + Dd.name + '. ' + Dd.text + modeTxt + ' Rekord: ' + (bestScore() || '–') + '.', 'Spiel starten');
    D.pause.disabled = true;
    setLocked(false);
    cache = {};
  }
  function start() {
    var old = loadSave();
    if (old && !confirm('Gespeichertes Spiel (' + saveLabel(old) + ') wird gelöscht. Neues Spiel starten?')) return;
    clearSave();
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
      showOv('Pause', '', 'Weiter');
    } else if (state === 'paused') {
      state = 'playing';
      D.pause.textContent = 'Pause';
      D.ov.hidden = true;
      acc = 0;
    }
  }

  function finish(gaveUp) {
    if (state === 'over') return;
    state = 'over';
    var done = S.running ? S.wave - 1 : S.wave;
    var text = 'Welle ' + S.wave + ' erreicht, ' + S.score + ' Punkte.';
    clearSave();
    if (A.scores.qualifies(scoreKey(S.map, S.diff, S.mode), S.score)) {
      A.scores.add(scoreKey(S.map, S.diff, S.mode), A.playerName(), S.score);
      text += ' Neuer Highscore für ' + A.playerName() + '!';
    }
    var coins = Math.round((Math.max(0, done) + 5 * S.bossKills) * DIFFS[S.diff].coins);
    if (coins > 0) {
      A.addCoins(coins);
      text += ' +' + coins + ' Münzen.';
    }
    showOv(gaveUp ? 'Aufgegeben' : 'Basis gefallen', text, 'Nochmal');
    if (!gaveUp) snd('death');
    D.pause.disabled = true;
    D.pause.textContent = 'Pause';
    setLocked(false);
  }

  // Kampagne gewonnen: Sterne nach Basis-Leben, Bonuspunkte und Münzen
  function win() {
    if (state === 'over') return;
    state = 'over';
    clearSave();
    var Dd = DIFFS[S.diff];
    var stars = S.lives >= 80 ? 3 : S.lives >= 40 ? 2 : 1;
    setStars(S.map, S.diff, stars);
    S.score += Math.ceil(S.lives) * 50 + stars * 500;
    var text = 'Alle ' + Dd.rounds + ' Wellen geschafft und ' + ENEMIES[Dd.boss].name + ' besiegt! Basis: ' + Math.ceil(S.lives) + ' Leben übrig, ' + S.score + ' Punkte.';
    if (A.scores.qualifies(scoreKey(S.map, S.diff, S.mode), S.score)) {
      A.scores.add(scoreKey(S.map, S.diff, S.mode), A.playerName(), S.score);
      text += ' Neuer Highscore für ' + A.playerName() + '!';
    }
    var coins = Math.round((S.wave + 5 * S.bossKills + 25 * stars) * Dd.coins);
    if (coins > 0) { A.addCoins(coins); text += ' +' + coins + ' Münzen.'; }
    showOv('Gewonnen! ' + starText(stars), text, 'Nochmal');
    snd('tdBossDie');
    D.pause.disabled = true;
    D.pause.textContent = 'Pause';
    setLocked(false);
  }

  // gespeichertes Spiel laden: Karte, Stufe und Modus übernehmen, Türme wieder aufstellen
  function resume() {
    var v = loadSave();
    if (!v) return;
    modeKey = v.mode; diffKey = v.diff; mapKey = v.map;
    if (v.map === 'zufall') setRandomSeed(v.seed);
    A.lsSet('arcade-td-mode', modeKey); A.lsSet('arcade-td-diff', diffKey); A.lsSet('arcade-td-map', mapKey);
    syncChoices();
    newGame();
    S.gold = +v.gold || 0; S.lives = Math.min(BASE_HP, +v.lives || BASE_HP); S.wave = +v.wave || 0;
    S.score = +v.score || 0; S.kills = +v.kills || 0; S.bossKills = +v.bossKills || 0;
    S.introduced = v.introduced && typeof v.introduced === 'object' ? v.introduced : {};
    v.towers.forEach(function (o) {
      var def = TOWERS[o.type];
      if (!def || typeof o.x !== 'number' || typeof o.y !== 'number') return;
      var lv = Math.max(0, Math.min(def.lv.length - 1, o.lv | 0));
      S.towers.push({ id: ++uid, x: o.x, y: o.y, type: o.type, lv: lv, cd: 0.25, mode: TARGETS.indexOf(o.mode) >= 0 ? o.mode : 'first',
        ang: -Math.PI / 2, spent: +o.spent || def.cost, age: 99, recoil: 0, dmgDone: +o.dmgDone || 0, kills: +o.kills || 0 });
    });
    S.armed = null;
    renderMapName();
    state = 'playing';
    D.ov.hidden = true;
    setLocked(true);
    window.scrollTo(0, 0);
    D.pause.disabled = false;
    D.pause.textContent = 'Pause';
    acc = 0;
    cache = {};
  }

  // Auswahlknöpfe (Karte, Modus, Stufe) an die aktuellen Werte anpassen
  function syncChoices() {
    var list = D.root.querySelectorAll('#tdMaps input, #tdRun input, #tdDiff input');
    for (var i = 0; i < list.length; i++) {
      var inp = list[i];
      inp.checked = inp.name === 'td-map' ? inp.value === mapKey : inp.name === 'td-run' ? inp.value === modeKey : inp.value === diffKey;
    }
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
    D.maps = q('tdMaps'); D.wave = q('tdWave'); D.lives = q('tdLives'); D.hpBar = q('tdHpBar'); D.hpBox = q('tdHpBox'); D.prog = q('tdProg'); D.progBar = q('tdProgBar'); D.gold = q('tdGold'); D.score = q('tdScore');
    D.ov = q('tdOv'); D.ovTitle = q('tdOvTitle'); D.ovText = q('tdOvText'); D.ovBtn = q('tdOvBtn');
    D.sel = q('tdSel'); D.ih = q('tdIH'); D.ip = q('tdIP'); D.hint = q('tdHint');
    D.up = q('tdUp'); D.sell = q('tdSell'); D.mode = q('tdMode'); D.waveBtn = q('tdWaveBtn'); D.next = q('tdNext');
    D.speed = q('tdSpeed'); D.auto = q('tdAuto'); D.pause = q('tdPause'); D.build = q('tdBuild');
    wrap = q('tdWrap'); cv = q('tdCv'); ctx = cv.getContext('2d');

    var css = getComputedStyle(document.documentElement);
    var tok = function (n) { return css.getPropertyValue(n).trim(); };
    C.bg = tok('--bg'); C.surface = tok('--surface'); C.line = tok('--line');
    C.font = tok('--font-display') || 'sans-serif';

    // Schwierigkeitswahl
    D.diff = q('tdDiff');
    DIFF_KEYS.forEach(function (k) {
      var label = document.createElement('label');
      label.className = 'mode';
      label.innerHTML = '<input type="radio" name="td-diff"><span></span>';
      label.querySelector('input').value = k;
      label.querySelector('input').checked = k === diffKey;
      label.querySelector('span').textContent = DIFFS[k].name;
      D.diff.appendChild(label);
    });
    D.diff.addEventListener('change', function (e) {
      if (!e.target.checked) return;
      diffKey = e.target.value;
      A.lsSet('arcade-td-diff', diffKey);
      if (state === 'ready' || state === 'over') toReady(false);
    });


    // Moduswahl: Kampagne oder Endlos
    D.run = q('tdRun');
    MODE_KEYS.forEach(function (k) {
      var label = document.createElement('label');
      label.className = 'mode';
      label.innerHTML = '<input type="radio" name="td-run"><span></span>';
      label.querySelector('input').value = k;
      label.querySelector('input').checked = k === modeKey;
      label.querySelector('span').textContent = MODES[k].name;
      D.run.appendChild(label);
    });
    D.run.addEventListener('change', function (e) {
      if (!e.target.checked) return;
      modeKey = e.target.value;
      A.lsSet('arcade-td-mode', modeKey);
      if (state === 'ready' || state === 'over') toReady(false);
    });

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
      if (state === 'ready' || state === 'over') toReady(false);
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
      if (act === 'close') S.selected = null;
      else if (act === 'up') upgrade(S.selected);
      else if (act === 'sell') sell(S.selected);
      else if (act === 'mode') S.selected.mode = TARGETS[(TARGETS.indexOf(S.selected.mode) + 1) % TARGETS.length];
    });

    D.waveBtn.addEventListener('click', function () { if (S && S.running) callEarly(); else startWave(); });
    D.resume = q('tdResume');
    D.resume.addEventListener('click', resume);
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
    D.quit = q('tdQuit');
    D.quit.addEventListener('click', function () {
      if (state !== 'paused') return;
      if (!confirm('Runde wirklich aufgeben? Punkte und Münzen bis hierhin werden gewertet.')) return;
      finish(true);
    });
    D.reroll = q('tdReroll');
    D.reroll.addEventListener('click', function () { toReady(true); });
    D.code = q('tdCode'); D.codeIn = q('tdCodeIn'); D.mapName = q('tdMapName');
    q('tdCodeGo').addEventListener('click', loadCode);
    D.codeIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); loadCode(); }
      e.stopPropagation(); // tippen soll kein Spiel starten
    });
    D.codeIn.addEventListener('input', function () { D.codeIn.classList.remove('bad'); });
    D.scores = q('tdScores');
    D.scores.addEventListener('click', function () {
      pauseForPanel();
      A.showScores('Highscores · Tower Defense · ' + MODES[modeKey].name + ' · ' + DIFFS[diffKey].name, MAP_KEYS.map(function (k) { return { label: MAPS[k].name, id: scoreKey(k, diffKey, modeKey) }; }), scoreKey(mapKey, diffKey, modeKey));
    });

    // nach einem Mausklick den Fokus vom Knopf nehmen, sonst löst die Leertaste ihn noch einmal aus
    root.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button');
      if (b && e.detail) b.blur();
    });

    // Eingabe auf dem Spielfeld: Turm antippen = auswählen; mit gewähltem Bau-Turm drücken,
    // an die gewünschte Stelle ziehen und loslassen = bauen
    var placing = null;
    // Rechtsklick beendet den Bau-Modus (statt zu bauen)
    function cancelBuild() {
      placing = null; hover = null;
      if (S) S.armed = null;
    }
    wrap.addEventListener('contextmenu', function (e) {
      if (S && state === 'playing') e.preventDefault();
    });
    wrap.addEventListener('pointerdown', function (e) {
      if (!S || state !== 'playing') return;
      if (e.target.closest && e.target.closest('.overlay')) return;
      if (e.button === 2) { cancelBuild(); return; }
      var raw = pointAt({ clientX: e.clientX, clientY: e.clientY, pointerType: 'mouse' });
      if (raw.x < 0 || raw.y < 0 || raw.x > N || raw.y > N) return;
      if (tapTower(raw.x, raw.y)) return;
      var en = enemyAt(raw.x, raw.y);
      inspect = en && inspect !== en ? en : null;
      if (en) return;
      if (!S.armed) { S.selected = null; return; }
      placing = e.pointerId;
      hover = pointAt(e);
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* not available: moves still arrive while over the board */ }
    });
    wrap.addEventListener('pointermove', function (e) {
      if (placing === e.pointerId && (e.buttons & 2)) { cancelBuild(); return; } // Rechtsklick während des Ziehens
      if (placing === e.pointerId || e.pointerType === 'mouse') hover = pointAt(e);
      if (e.pointerType === 'mouse') peek = pointAt({ clientX: e.clientX, clientY: e.clientY, pointerType: 'mouse' });
    });
    wrap.addEventListener('pointerup', function (e) {
      if (placing !== e.pointerId) return;
      placing = null;
      var p = pointAt(e);
      if (S && state === 'playing') tryPlace(p.x, p.y);
      if (e.pointerType !== 'mouse') hover = null;
    });
    wrap.addEventListener('pointercancel', function () { placing = null; hover = null; });
    wrap.addEventListener('pointerleave', function (e) { peek = null; if (e.pointerType === 'mouse' && placing === null) hover = null; });
    document.addEventListener('pointerup', function () {
      setTimeout(function () {
        var a = document.activeElement;
        if (a && (a.name === 'td-map' || a.name === 'td-diff')) a.blur();
      }, 30);
    });

    document.addEventListener('keydown', function (e) {
      if (!A.is('td') || e.ctrlKey || e.metaKey || e.altKey) return;
      var tg = e.target;
      if (tg && (tg.type === 'text' || tg.type === 'range')) return;
      if (anyPanelOpen()) return;
      var code = e.code;
      var m = /^(Digit|Numpad)([1-5])$/.exec(code);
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
    var app = document.querySelector('main.app');
    if (app) app.classList.add('wide-td');
    resize();
    if (!active) {
      active = true;
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function leave() {
    var app = document.querySelector('main.app');
    if (app) app.classList.remove('wide-td');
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
      MAP_KEYS.forEach(function (k) { DIFF_KEYS.forEach(function (d) { MODE_KEYS.forEach(function (mo) { top = Math.max(top, A.scores.best(scoreKey(k, d, mo))); }); }); });
      return top;
    },
    init: init,
    enter: enter,
    leave: leave,
    pause: pauseForPanel
  });
})();
