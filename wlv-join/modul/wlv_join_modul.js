/* ===== WLV-JOIN-MODUL (Spieler-Kameras per VDO.Ninja direkt in die Kacheln) =====
   Einbau: NACH dem Haupt-<script> des Overlays, direkt vor </body>.
   Aktiv nur, wenn die Overlay-Adresse &raum=SCHLUESSEL enthaelt. Ohne &raum passiert nichts.
   Parameter (an die Overlay-Adresse anhaengen):
     &raum=SCHLUESSEL   gleicher Schluessel wie in den Spieler-Links (?k=...)
     &latenz=1          Latenz-Anzeige pro Kachel (RTT, Puffer, geschaetzte Verzoegerung, P2P/Relay)
     &uhr=1             Millisekunden-Uhr unten rechts (fuer den Glas-zu-Glas-Test)
     &hostquelle=obs    (Standard) Host-Kachel kommt aus OBS (eigene Kamera, 0 ms) – Modul laesst sie in Ruhe
     &hostquelle=vdo    Host-Kachel ebenfalls ueber VDO.Ninja (Ton der Host-Kachel immer stumm)
     &wlvbitrate=2000   angeforderte Video-Bitrate pro Spieler in kbps
     &wlvcodec=h264     bevorzugter Codec (leer = VDO.Ninja-Standard)
     &wlvbuffer=0       Wiedergabepuffer in ms (0 = minimal; nur bei Rucklern z. B. 150)
     &wlvbreite=1280    interne Empfangsbreite (1280 = 720p; 854 spart Upload bei den Spielern)
     &wlvton=0          Spieler-Ton NICHT ueber das Overlay (z. B. wenn Ton anders kommt)
     &autoname=0        Namen NICHT automatisch aus der Beitrittsseite uebernehmen
     &vdo=URL           andere VDO.Ninja-Adresse (Standard https://vdo.ninja/), muss zur Beitrittsseite passen
*/
(function () {
  'use strict';
  var Q = new URLSearchParams(location.search);
  var KEY = (Q.get('raum') || '').trim();
  if (!KEY) return;

  var CFG = {
    vdo: Q.get('vdo') || 'https://vdo.ninja/',
    latenz: Q.get('latenz') === '1',
    uhr: Q.get('uhr') === '1',
    hostquelle: (Q.get('hostquelle') || 'obs').toLowerCase() === 'vdo' ? 'vdo' : 'obs',
    bitrate: Math.max(300, Math.min(12000, parseInt(Q.get('wlvbitrate') || '2000', 10) || 2000)),
    codec: (Q.get('wlvcodec') || '').replace(/[^a-z0-9,]/gi, ''),
    buffer: Math.max(0, Math.min(4000, parseInt(Q.get('wlvbuffer') || '0', 10) || 0)),
    ton: Q.get('wlvton') !== '0',
    autoname: Q.get('autoname') !== '0',
    basisBreite: Math.max(320, Math.min(1920, parseInt(Q.get('wlvbreite') || '1280', 10) || 1280)) // interne iframe-Breite; wird per CSS skaliert
  };
  var VDO_ORIGIN;
  try { VDO_ORIGIN = new URL(CFG.vdo, location.href).origin; } catch (e) { return; }

  /* identisch mit gemeinsam.js der Beitrittsseite */
  function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
  function wlvjIds(k) { var h = fnv('wlv|' + k) + fnv(k + '|gcg'); return { raum: 'wlvraum' + h, strom: function (p) { return p === 'host' ? 'wlv' + h + 'host' : p === 'show' ? 'wlv' + h + 'show' : 'wlv' + h + 'p' + parseInt(p, 10); } }; }
  var IDS = wlvjIds(KEY);

  function viewUrl(platz) {
    var e = encodeURIComponent, p = [
      'view=' + e(IDS.strom(platz)), 'room=' + e(IDS.raum), 'solo', 'password=' + e(KEY),
      'cleanoutput', 'transparent', 'cover', 'autostart',
      'buffer=' + CFG.buffer, 'noap', 'bitrate=' + CFG.bitrate
    ];
    if (CFG.codec) p.push('codec=' + e(CFG.codec));
    if (platz === 'host' || !CFG.ton) p.push('noaudio');
    return CFG.vdo + (CFG.vdo.indexOf('?') >= 0 ? '&' : '?') + p.join('&');
  }

  function entities(s) { return String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); }

  var stage, layer, hud, P = [], introZaehler = 0, aktIntro = null;

  function warteAufOverlay() {
    if (!window.WLV || !window.__ready || !document.getElementById('stage')) return setTimeout(warteAufOverlay, 60);
    init();
  }

  function init() {
    stage = document.getElementById('stage');
    hud = document.createElement('div'); hud.id = 'wlvj-hud'; stage.appendChild(hud);
    var n = (window.WLV.state && window.WLV.state.length) || 0;
    for (var i = 0; i < n; i++) P.push(neuerPlatz(String(i + 1), i));
    if (CFG.hostquelle === 'vdo') P.push(neuerPlatz('host', -1));
    beobachteIntro();
    if (CFG.uhr) uhrStart();
    requestAnimationFrame(rahmen);
    setInterval(statsAbfrage, CFG.latenz ? 1000 : 2500);
    setInterval(wachhund, 5000);
    window.addEventListener('message', nachricht);
    window.WLVJ = api();
    window.__wlvjReady = true;
  }

  function neuerPlatz(platz, idx) {
    var w = document.createElement('div');
    w.className = 'wlvj-cam'; w.dataset.platz = platz;
    var f = document.createElement('iframe');
    f.setAttribute('allow', 'autoplay; fullscreen');
    f.setAttribute('allowtransparency', 'true');
    f.setAttribute('scrolling', 'no');
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.title = 'Kamera ' + platz;
    f.src = viewUrl(platz);
    w.appendChild(f);
    stage.appendChild(w);
    var b = null;
    if (CFG.latenz) { b = document.createElement('div'); b.className = 'wlvj-lat'; b.innerHTML = '<b>' + (platz === 'host' ? 'HOST' : 'P' + platz) + '</b> <span>wartet…</span>'; hud.appendChild(b); }
    return { platz: platz, idx: idx, wrap: w, iframe: f, badge: b, id: IDS.strom(platz), verbunden: false, videoAus: false, jeVerbunden: false,
      letzteStats: 0, letzteDaten: 0, letzteOk: 0, getrenntSeit: 0, letzterReload: 0, label: '', stats: null, ziel: null, geo: '', live: false };
  }

  /* ---------- Intro-Karten zuordnen (Reihenfolge: Host, Spieler 1..N) ---------- */
  function beobachteIntro() {
    var mo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        Array.prototype.forEach.call(m.addedNodes, function (nd) {
          if (nd.nodeType !== 1) return;
          if (nd.id === 'intro') { introZaehler = 0; aktIntro = nd; }
          if (nd.classList && nd.classList.contains('ik')) {
            if (!nd.dataset.wlvjPlatz) nd.dataset.wlvjPlatz = nd.dataset.platz || (introZaehler === 0 ? 'host' : String(introZaehler));
            introZaehler++;
          }
        });
      });
    });
    mo.observe(stage, { childList: true, subtree: true });
  }

  function sichtbar(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    var r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }
  function kette(el) { // Deckkraft und Filter aller Vorfahren bis #stage
    var op = 1, fl = [], x = el;
    while (x && x !== stage && x.nodeType === 1) {
      var cs = getComputedStyle(x);
      op *= parseFloat(cs.opacity);
      if (cs.filter && cs.filter !== 'none') fl.unshift(cs.filter);
      if (cs.visibility === 'hidden') op = 0;
      x = x.parentElement;
    }
    return { op: op, filter: fl.join(' ') };
  }

  function zielFuer(p) {
    var intro = document.getElementById('intro');
    if (intro) {
      var karten = intro.querySelectorAll('.ik');
      for (var i = karten.length - 1; i >= 0; i--) {
        if (karten[i].dataset.wlvjPlatz === p.platz) { var ic = karten[i].querySelector('.ik-cam'); if (sichtbar(ic)) return { el: ic, z: 89, art: 'intro' }; }
      }
    }
    if (p.platz === 'host') {
      var pt = document.getElementById('pt');
      if (pt && getComputedStyle(pt).display !== 'none') { var pc = pt.querySelector('.pt-host .cam-in'); if (sichtbar(pc)) return { el: pc, z: 7, art: 'pretalk' }; }
      var hc = document.querySelector('#players .pl.hostpl .cam-in');
      if (sichtbar(hc)) return { el: hc, z: 9, art: 'kachel' };
      return null;
    }
    var tiles = document.querySelectorAll('#players .pl:not(.hostpl)');
    var t = tiles[p.idx], ci = t && t.querySelector('.cam-in');
    if (sichtbar(ci)) return { el: ci, z: 9, art: 'kachel' };
    return null;
  }

  function setzeZiel(p, z) {
    var alt = p.ziel && p.ziel.el, neu = z && z.el;
    if (alt !== neu) {
      if (alt) { alt.classList.remove('wlvj-live'); alt.classList.remove('wlvj-weg'); }
      p.ziel = z;
    }
    if (neu) { neu.classList.toggle('wlvj-live', p.live); neu.classList.toggle('wlvj-weg', !p.live && p.jeVerbunden); }
  }

  function rahmen() {
    var sr = stage.getBoundingClientRect();
    for (var i = 0; i < P.length; i++) {
      var p = P[i], z = zielFuer(p);
      p.live = p.verbunden && !p.videoAus;
      setzeZiel(p, z);
      var w = p.wrap;
      if (!z) { if (w.style.opacity !== '0') w.style.opacity = '0'; if (p.badge) p.badge.style.display = 'none'; continue; }
      var r = z.el.getBoundingClientRect(), k = kette(z.el);
      var L = Math.round(r.left - sr.left), T = Math.round(r.top - sr.top), Wd = Math.round(r.width), H = Math.round(r.height);
      var geo = L + ',' + T + ',' + Wd + ',' + H + ',' + z.z;
      if (geo !== p.geo) {
        p.geo = geo;
        w.style.left = L + 'px'; w.style.top = T + 'px'; w.style.width = Wd + 'px'; w.style.height = H + 'px'; w.style.zIndex = z.z;
        w.style.borderRadius = getComputedStyle(z.el).borderRadius || '15px';
        // iframe intern immer in fester Groesse (z. B. 1280 breit) und nur optisch skaliert:
        // VDO.Ninja fordert so konstant volle Aufloesung an, und Animationen loesen kein Neu-Layout im iframe aus.
        var bw = CFG.basisBreite, s = Wd / bw, bh = Math.max(1, Math.round(H / s));
        var f = p.iframe;
        if (f._bw !== bw || f._bh !== bh) { f.style.width = bw + 'px'; f.style.height = bh + 'px'; f._bw = bw; f._bh = bh; }
        f.style.transform = 'scale(' + s.toFixed(5) + ')';
      }
      var op = p.live ? k.op : 0;
      var ops = String(Math.round(op * 1000) / 1000);
      if (w.style.opacity !== ops) w.style.opacity = ops;
      if (w.style.filter !== k.filter) w.style.filter = k.filter;
      if (p.badge) { p.badge.style.display = k.op > 0.05 ? '' : 'none'; p.badge.style.left = (L + 10) + 'px'; p.badge.style.top = (T + 10) + 'px'; }
    }
    requestAnimationFrame(rahmen);
  }

  /* ---------- Nachrichten von VDO.Ninja ---------- */
  function platzVon(src) { for (var i = 0; i < P.length; i++) if (P[i].iframe.contentWindow === src) return P[i]; return null; }
  function nachricht(e) {
    if (e.origin !== VDO_ORIGIN) return;
    var p = platzVon(e.source); if (!p) return;
    var d = e.data; if (!d || typeof d !== 'object') return;
    p.letzteDaten = Date.now();
    if (d.action === 'view-connection') { setzeVerbunden(p, !!d.value); }
    else if (d.action === 'view-connection-info' && d.value && typeof d.value === 'object') { if (typeof d.value.label === 'string') neuesLabel(p, d.value.label); setzeVerbunden(p, true); }
    else if (d.action === 'remote-label-changed') { neuesLabel(p, d.value); }
    else if (d.action === 'remote-video-mute-state' || d.action === 'video-mute-state') { p.videoAus = !!d.value; }
    else if (d.action === 'end-view-connection' || d.action === 'hungup') { setzeVerbunden(p, false); }
    if ('stats' in d) verarbeiteStats(p, d.stats);
    if (d.detailedState) { for (var s in d.detailedState) { var it = d.detailedState[s]; if (it && it.streamID === p.id && it.label) neuesLabel(p, it.label); } }
  }
  function setzeVerbunden(p, v) {
    if (v) { if (!p.verbunden) p.letzteOk = Date.now(); p.verbunden = true; p.jeVerbunden = true; p.getrenntSeit = 0; }
    else { if (p.verbunden) p.getrenntSeit = Date.now(); p.verbunden = false; }
  }
  function neuesLabel(p, lab) {
    if (!CFG.autoname || p.platz === 'host' || typeof lab !== 'string') return;
    var n = entities(lab).replace(/\s+/g, ' ').trim().slice(0, 22);
    if (!n || n === p.label) return;
    p.label = n;
    try { var st = window.WLV.state[p.idx]; if (!st || st.name !== n) window.WLV.name(p.idx, n); } catch (e) {}
  }

  function zahl(v) { var n = parseFloat(v); return isFinite(n) ? n : null; }
  function verarbeiteStats(p, s) {
    p.letzteStats = Date.now();
    if (!s || typeof s !== 'object') { p.stats = null; if (p.verbunden && Date.now() - p.letzteOk > 6000) setzeVerbunden(p, false); malBadge(p); return; }
    p.letzteOk = Date.now(); p.roh = s;
    var c = s['Peer-to-Peer_Connection'] || {}, v = null, a = null;
    for (var k in s) { var t = s[k]; if (!t || typeof t !== 'object') continue; if (t._type === 'video' || t.type === 'Video Track') v = t; else if (t._type === 'audio' || t.type === 'Audio Track') a = t; }
    var rtt = zahl(c.Round_Trip_Time_ms), vjb = v ? zahl(v.Jitter_Buffer_ms) : null, ajb = a ? zahl(a.Jitter_Buffer_ms) : null;
    var relay = c.candidateType_local === 'relay' || c.candidateType_remote === 'relay';
    var kbps = v ? zahl(v.Bitrate_in_kbps) : null;
    p.stats = { rtt: rtt, vjb: vjb, ajb: ajb, relay: relay, kbps: kbps, res: v && v.Resolution || '', verlust: v ? zahl(v.packetLoss_in_percentage) : null };
    if ((kbps && kbps > 0) || rtt !== null) setzeVerbunden(p, true);
    malBadge(p);
  }
  function schaetzung(st) {
    if (!st || st.rtt === null) return null;
    var puffer = Math.max(st.vjb || 0, 0);
    return Math.round(st.rtt / 2 + puffer + 45); // 45 ms ~ Kodieren + Dekodieren + Anzeigen; Kamera-Eigenlatenz NICHT enthalten
  }
  function malBadge(p) {
    if (!p.badge) return;
    var st = p.stats, sp = p.badge.querySelector('span');
    if (!p.verbunden || !st) { p.badge.className = 'wlvj-lat'; sp.textContent = p.jeVerbunden ? 'getrennt – verbinde neu…' : 'wartet…'; return; }
    var est = schaetzung(st);
    p.badge.className = 'wlvj-lat ' + (est === null ? '' : est < 150 ? 'gut' : est < 300 ? 'mittel' : 'schlecht');
    sp.textContent = (est === null ? '≈ ? ms' : '≈ ' + est + ' ms') + ' · RTT ' + (st.rtt === null ? '?' : Math.round(st.rtt)) + ' · Puffer ' + (st.vjb === null ? '?' : Math.round(st.vjb)) +
      ' · ' + (st.relay ? 'RELAY' : 'P2P') + (st.kbps ? ' · ' + Math.round(st.kbps) + ' kbps' : '') + (st.verlust ? ' · Verlust ' + st.verlust + '%' : '');
  }
  function post(p, msg) { try { p.iframe.contentWindow.postMessage(msg, VDO_ORIGIN); } catch (e) {} }
  var zyklus = 0;
  function statsAbfrage() {
    zyklus++;
    P.forEach(function (p) {
      post(p, { getStats: true, streamID: p.id });
      if (zyklus % 4 === 1) post(p, { getDetailedState: true });
    });
  }
  function wachhund() {
    var jetzt = Date.now();
    P.forEach(function (p) {
      // VDO.Ninja verbindet sich normalerweise selbst neu. Nur wenn es nach 30 s immer noch haengt, Seite im iframe neu laden.
      if (p.jeVerbunden && !p.verbunden && p.getrenntSeit && jetzt - p.getrenntSeit > 30000 && jetzt - p.letzterReload > 60000) { neuLaden(p); }
    });
  }
  function neuLaden(p) { p.letzterReload = Date.now(); p.getrenntSeit = Date.now(); p.iframe.src = viewUrl(p.platz) + '&_r=' + Date.now(); }

  /* ---------- Uhr fuer den Glas-zu-Glas-Test ---------- */
  function uhrStart() {
    var u = document.createElement('div'); u.id = 'wlvj-uhr'; stage.appendChild(u);
    var pad = function (n, l) { n = String(n); while (n.length < l) n = '0' + n; return n; };
    (function t() { var d = new Date(); u.textContent = pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2) + '.' + pad(d.getMilliseconds(), 3); requestAnimationFrame(t); })();
  }

  function api() {
    return {
      version: '1.0',
      konfiguration: CFG,
      ids: function () { return { raum: IDS.raum, plaetze: P.map(function (p) { return { platz: p.platz, streamID: p.id }; }) }; },
      status: function () { return P.map(function (p) { return { platz: p.platz, verbunden: p.verbunden, live: p.live, name: p.label, ziel: p.ziel ? p.ziel.art : null, stats: p.stats, geschaetztMs: schaetzung(p.stats) }; }); },
      neuVerbinden: function (platz) { P.forEach(function (p) { if (platz == null || p.platz === String(platz)) neuLaden(p); }); },
      lautstaerke: function (platz, v) { P.forEach(function (p) { if (p.platz === String(platz)) post(p, { volume: Math.max(0, Math.min(1, +v || 0)) }); }); },
      _test: { viewUrl: viewUrl, plaetze: P, nachricht: nachricht, platzVon: platzVon, wlvjIds: wlvjIds }
    };
  }

  warteAufOverlay();
})();
