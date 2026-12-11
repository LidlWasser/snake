/* Spielauswahl und gemeinsame Helfer für alle Spiele.

   Ein neues Spiel ist eine eigene Datei in games/ und meldet sich so an:

     Arcade.register({
       id: 'meinspiel',            // kurz, nur Kleinbuchstaben
       title: 'Mein Spiel',
       blurb: 'Eine Zeile für die Auswahl',
       icon: '<svg ...>',          // 48x48-Symbol für die Karte
       record: function () { return 0; },   // Rekord, der auf der Karte steht
       init: function (root) {},   // einmal, beim ersten Öffnen: baut die Oberfläche in root
       enter: function () {},      // jedes Mal, wenn das Spiel geöffnet wird
       leave: function () {},      // wenn man zur Auswahl zurückgeht (Spiel anhalten!)
       pause: function () {}       // wenn Einstellungen o. Ä. aufgehen
     });

   Danach die Datei in index.html einbinden und in sw.js in die Liste CORE eintragen. */
(function () {
  'use strict';

  var games = {};
  var order = [];
  var current = 'hub';

  var app = document.querySelector('main.app');
  var hub = document.getElementById('hub');
  var hubList = document.getElementById('hubList');
  var backBtn = document.getElementById('backBtn');

  /* ---------- Speicher ---------- */

  function lsGet(k, fallback) {
    try {
      var v = localStorage.getItem(k);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ }
  }

  /* ---------- Top-5-Listen der neuen Spiele ----------
     Schlüssel beginnen mit "arcade-", damit Export und Import im Spiel sie mitnehmen. */

  function listKey(id) { return 'arcade-scores-' + id; }
  var scores = {
    list: function (id) {
      var a = lsGet(listKey(id), []);
      return Array.isArray(a) ? a.slice(0, 5) : [];
    },
    best: function (id) {
      var l = scores.list(id);
      return l.length ? (l[0].score | 0) : 0;
    },
    qualifies: function (id, sc) {
      if (sc <= 0) return false;
      var l = scores.list(id);
      return l.length < 5 || sc > l[l.length - 1].score;
    },
    add: function (id, name, sc) {
      var l = scores.list(id);
      l.push({ name: String(name || 'Spieler').slice(0, 16), score: sc });
      l.sort(function (a, b) { return b.score - a.score; });
      l = l.slice(0, 5);
      lsSet(listKey(id), l);
      return l;
    }
  };

  function addStyle(css) {
    var s = document.createElement('style');
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* ---------- Highscore-Fenster (gemeinsam für die neuen Spiele) ---------- */

  var panel = document.createElement('div');
  panel.className = 'hs-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'arcPanelTitle');
  panel.innerHTML = '<div class="hs-card"><h2 id="arcPanelTitle">Highscores</h2>' +
    '<div class="hs-tabs"></div><ol class="hs-list"></ol>' +
    '<button class="btn hs-close" type="button">Schließen</button></div>';
  app.appendChild(panel);
  var panelTitle = panel.querySelector('h2');
  var panelTabs = panel.querySelector('.hs-tabs');
  var panelList = panel.querySelector('.hs-list');
  panel.querySelector('.hs-close').addEventListener('click', function () { panel.hidden = true; });
  panel.addEventListener('click', function (e) { if (e.target === panel) panel.hidden = true; });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Escape' && !panel.hidden) panel.hidden = true;
  });

  function renderScores(tabs, activeId) {
    panelTabs.innerHTML = '';
    tabs.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'hs-tab' + (t.id === activeId ? ' active' : '');
      b.textContent = t.label;
      b.addEventListener('click', function () { renderScores(tabs, t.id); });
      panelTabs.appendChild(b);
    });
    panelTabs.hidden = tabs.length < 2;
    panelList.innerHTML = '';
    var list = scores.list(activeId);
    if (!list.length) {
      var empty = document.createElement('p');
      empty.className = 'hs-empty';
      empty.textContent = 'Noch keine Einträge';
      panelList.appendChild(empty);
      return;
    }
    list.forEach(function (entry, idx) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="hs-rank">' + (idx + 1) + '.</span><span class="hs-name"></span><span class="hs-score"></span>';
      li.querySelector('.hs-name').textContent = entry.name;
      li.querySelector('.hs-score').textContent = entry.score;
      panelList.appendChild(li);
    });
  }

  // tabs: [{ label: 'Schlange', id: 'td-schlange' }, ...], activeId: welcher Tab zuerst offen ist
  function showScores(title, tabs, activeId) {
    panelTitle.textContent = title;
    renderScores(tabs, activeId || tabs[0].id);
    panel.hidden = false;
  }

  /* ---------- Auswahl-Bildschirm ---------- */

  function renderHub() {
    hubList.innerHTML = '';
    order.forEach(function (id) {
      var g = games[id];
      var rec = g.record ? g.record() : 0;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'game-card';
      btn.setAttribute('data-game', id);
      btn.innerHTML = '<span class="gc-ico" aria-hidden="true">' + g.icon + '</span>' +
        '<span><b class="gc-title"></b><span class="gc-desc"></span></span>' +
        '<span class="gc-rec"><span class="label">Rekord</span><span class="gc-val"></span></span>';
      btn.querySelector('.gc-title').textContent = g.title;
      btn.querySelector('.gc-desc').textContent = g.blurb;
      btn.querySelector('.gc-val').textContent = rec > 0 ? rec : '–';
      btn.addEventListener('click', function () { open(id); });
      hubList.appendChild(btn);
    });
  }

  function register(def) {
    if (!def || !def.id || games[def.id]) return;
    if (!def.root) {
      def.root = document.createElement('section');
      def.root.className = 'game';
      def.root.id = 'game-' + def.id;
      def.root.hidden = true;
      app.appendChild(def.root);
    }
    games[def.id] = def;
    order.push(def.id);
    renderHub();
  }

  function open(id, fromPop) {
    if (id !== 'hub' && !games[id]) id = 'hub';
    if (id === current) return;
    var prev = games[current];
    if (prev && prev.leave) prev.leave();
    current = id;
    hub.hidden = id !== 'hub';
    backBtn.hidden = id === 'hub';
    order.forEach(function (gid) { games[gid].root.hidden = gid !== id; });
    if (id === 'hub') {
      renderHub();
    } else {
      var g = games[id];
      if (!g.ready) {
        g.ready = true;
        if (g.init) g.init(g.root);
      }
      if (g.enter) g.enter();
    }
    // Zurück-Taste des Handys führt so zur Auswahl statt aus der App
    if (!fromPop && id !== 'hub') {
      try { history.pushState({ g: id }, ''); } catch (e) { /* ignore */ }
    }
    window.scrollTo(0, 0);
  }

  function back() {
    var st = null;
    try { st = history.state; } catch (e) { /* ignore */ }
    if (st && st.g) history.back();
    else open('hub', true);
  }

  backBtn.addEventListener('click', back);
  window.addEventListener('popstate', function (e) {
    var g = e.state && e.state.g;
    open(g && games[g] ? g : 'hub', true);
  });
  try { history.replaceState({ g: null }, ''); } catch (e) { /* ignore */ }

  window.Arcade = {
    register: register,
    open: open,
    is: function (id) { return current === id; },
    current: function () { return current; },
    pause: function () {
      var g = games[current];
      if (g && g.pause) g.pause();
    },
    lsGet: lsGet,
    lsSet: lsSet,
    scores: scores,
    showScores: showScores,
    addStyle: addStyle,
    // Münzen, Hinweise und Spielername gehören zum Snake-Teil und werden dort eingesetzt
    addCoins: function () {},
    toast: function () {},
    playerName: function () { return 'Spieler'; }
  };
})();
