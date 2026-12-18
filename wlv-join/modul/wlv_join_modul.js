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
     &zeitlupe=0        Lacher-Clips NICHT abholen und kein Zeitlupen-Replay
     &buehne=0          Buehne und geteilte Videos NICHT ins Videofenster (Runde 2/4) legen
     &automute=0        OUT-Spieler NICHT automatisch in laufenden Runden stummschalten
   Befehle per Streamer.bot (CPH.WebsocketBroadcastJson):
     {"wlv":"buehne","spieler":2}   Spieler 2 gross ins Videofenster (nochmal = zurueck)
     {"wlv":"buehne_aus"}             Buehne zu
     {"wlv":"lacher"} / {"wlv":"lacher","spieler":2} / {"wlv":"lacher_stop"}   Zeitlupen-Replay
     {"wlv":"talk"}  Talkrunde an/aus   {"wlv":"talk_an"} / {"wlv":"talk_aus"}   (OUT-Spieler in Talkrunden hoerbar)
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
    zeitlupe: Q.get('zeitlupe') !== '0',
    buehne: Q.get('buehne') !== '0',
    automute: Q.get('automute') !== '0',
    basisBreite: Math.max(320, Math.min(1920, parseInt(Q.get('wlvbreite') || '1280', 10) || 1280)) // interne iframe-Breite; wird per CSS skaliert
  };
  var VDO_ORIGIN;
  try { VDO_ORIGIN = new URL(CFG.vdo, location.href).origin; } catch (e) { return; }

  /* identisch mit gemeinsam.js der Beitrittsseite */
  function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
  function wlvjIds(k) { var h = fnv('wlv|' + k) + fnv(k + '|gcg'); return { raum: 'wlvraum' + h, strom: function (p) { return p === 'host' ? 'wlv' + h + 'host' : p === 'show' ? 'wlv' + h + 'show' : p === 'video' ? 'wlv' + h + 'video' : /^s\d$/.test(p) ? 'wlv' + h + 'p' + p.slice(1) + 's' : 'wlv' + h + 'p' + parseInt(p, 10); } }; }
  var IDS = wlvjIds(KEY);

  function fensterQuelle(platz) { return platz === 'video' || /^s\d$/.test(platz); }
  function viewUrl(platz) {
    var e = encodeURIComponent, p = [
      'view=' + e(IDS.strom(platz)), 'room=' + e(IDS.raum), 'solo', 'password=' + e(KEY),
      'cleanoutput', 'transparent', 'autostart',
      'buffer=' + CFG.buffer, 'noap', 'bitrate=' + CFG.bitrate
    ];
    if (!fensterQuelle(platz)) p.push('cover');  // Kacheln ganz fuellen; geteilte Videos komplett zeigen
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
    if (CFG.buehne) { var pv = neuerPlatz('video', -1); pv.wrap.classList.add('wlvj-fenster'); P.push(pv); }
    if (CFG.zeitlupe && window.WLVLacher) zeitlupeInit();
    wsStart();
    autoStart();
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
    if (CFG.buehne) {
      if (p.platz === 'video') return FB && liveId('video') ? { el: FB.el, z: 31, art: 'fenster' } : null;
      if (/^s\d$/.test(p.platz)) return FB && FB.art === 'r2' && FB.idx === p.idx && !liveId('video') && liveId(p.platz) ? { el: FB.el, z: 31, art: 'fenster' } : null;
      if (/^\d+$/.test(p.platz) && BU === p.idx && FB && FB.art === 'r2' && FB.idx === p.idx && !liveId('video') && !liveId('s' + p.platz) && !document.getElementById('intro')) return { el: FB.el, z: 31, art: 'buehne' };
    }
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
    FB = CFG.buehne ? fensterSuchen() : null;
    if (BU !== null && !(FB && FB.art === 'r2') && Date.now() - buZeit > 1500) BU = null;
    if (CFG.buehne) {
      var kach = document.querySelectorAll('#players .pl:not(.hostpl) .cam-in');
      for (var q = 0; q < kach.length; q++) { var auf = BU === q && FB && FB.art === 'r2' && FB.idx === q && !liveId('video') && !liveId('s' + (q + 1)); if (kach[q].classList.contains('wlvj-buehne') !== !!auf) kach[q].classList.toggle('wlvj-buehne', !!auf); }
    }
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
    if (d.dataReceived) { if (ZL) ZL.daten(d.dataReceived, d.UUID, p); return; }
    if (d.action === 'view-connection') { setzeVerbunden(p, !!d.value); if (d.value) { p.autoNeu = true; setTimeout(function () { autoPruefen(false); }, 800); } if (ZL && d.value) setTimeout(function () { post(p, { sendData: { wlvl: 'liste' }, type: 'rpcs' }); }, 2500); }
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
    if (!CFG.autoname || !/^\d+$/.test(p.platz) || typeof lab !== 'string') return;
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


  /* ---------- Zeitlupen-Replay der Lacher-Clips (abschaltbar mit &zeitlupe=0) ----------
     Die Spielerseiten erkennen das Lachen selbst und schicken den Clip ueber den VDO.Ninja-Datenkanal
     an die Kachel-iframes hier. Abspielen per Streamer.bot: {"wlv":"lacher"} (letzter), {"wlv":"lacher","spieler":2},
     {"wlv":"lacher","spieler":2,"nr":1}, {"wlv":"lacher_stop"}. */
  var ZL = null, zlEl = null, zlLauf = null, zlSfx = 'data:audio/mpeg;base64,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VVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVFF1DUVmBk0ZZYYidhewN12NSatSY8BBCo1JjWWk2pMYWrGqw1NUalmqx1h6xWNSjBYXDWebVWNf4dKGpNsak1XpNSb9nEhjCkBAz1h6z4a7eoNBVWMsI6TBUbZ1jVY0Ok1/lQUFQVQm5daP+kSBUaAiScKpVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7YMTtgc81sPqsCGAJ4UAeQGCMgFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7YMTCA86JnNUjBGTAAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVf/7YsSHA8AAAaQAAAAgAAA0gAAABFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+2DEh4PAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+2DEh4PAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+2DEh4PAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+2DEh4PAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVX/+2LEhwPAAAGkAAAAIAAANIAAAARVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//tgxIeDwAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//tgxIeDwAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVV//tgxIeDwAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//tixIcDwAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==';
  function zeitlupeInit() {
    ZL = window.WLVLacher.Empfaenger({
      autoHolen: true,
      anfragen: function (p, uuid, msg) { if (p) post(p, { sendData: msg, UUID: uuid, type: 'rpcs' }); },
      onClip: function (c) { c.platzObj = c.quelle; }
    });
  }

  /* ---------- Streamer.bot-Befehle (eigene Verbindung, wie das Overlay) ---------- */
  function wsStart() {
    if (Q.get('ws') === '0') return;
    var wsUrl = 'ws://' + (Q.get('ws') || '127.0.0.1:8080') + '/';
    (function con() {
      var s; try { s = new WebSocket(wsUrl); } catch (x) { setTimeout(con, 5000); return; }
      s.onopen = function () { try { s.send(JSON.stringify({ request: 'Subscribe', id: 'wlvj', events: { General: ['Custom'] } })); } catch (x) {} };
      s.onmessage = function (e) { try { var m = JSON.parse(e.data); var d = m && m.data && m.data.wlv ? m.data : m; if (d && d.wlv) befehlModul(d); } catch (x) {} };
      s.onclose = function () { setTimeout(con, 5000); };
    })();
  }
  function befehlModul(d) {
    var b = String(d.wlv).toLowerCase(), sp = d.spieler != null ? parseInt(d.spieler, 10) : null;
    if (b === 'lacher') zeitlupeStart(sp, d.nr != null ? parseInt(d.nr, 10) : null);
    else if (b === 'lacher_stop') zeitlupeStop();
    else if (b === 'buehne') buehne(sp);
    else if (b === 'buehne_aus') buehneAus();
    else if (b === 'talk') { TALK = !TALK; autoPruefen(true); }
    else if (b === 'talk_an') { TALK = true; autoPruefen(true); }
    else if (b === 'talk_aus') { TALK = false; autoPruefen(true); }
    else if (b === 'runde' || b === 'start' || b === 'r2' || b === 'r4' || b === 'r4video' || b === 'reset') { TALK = false; setTimeout(function () { autoPruefen(true); }, 50); }
  }

  /* ---------- Automatischer OUT-/Talkrunden-Modus ----------
     OUT-Spieler sind waehrend einer laufenden Runde in der Show stumm (Overlay-Ton aus + Hinweis an die Spielerseite,
     die ihr VDO-Mikro nur im Show-Raum stummschaltet). In Talkrunden (Pre-Talk, Intro, Siegerbildschirm oder per
     {"wlv":"talk"} / {"wlv":"talk_an"}) sind sie wieder zu hoeren. Eine neue Runde beendet den Talk-Modus. */
  var TALK = false, AUTO = {}, autoSig = '', autoTakt = 0;
  function talkGrund() {
    if (document.body.classList.contains('ptmode')) return 'pretalk';
    if (document.getElementById('intro')) return 'intro';
    if (document.querySelector('#stage .sdw')) return 'sieger';
    if (TALK) return 'talk';
    return '';
  }
  function autoSenden(p, st, immer) {
    var a = AUTO[p.platz] || (AUTO[p.platz] = { status: null, zeit: 0 });
    var jetzt = Date.now();
    if (!immer && a.status === st && jetzt - a.zeit < 5000) return;
    a.status = st; a.zeit = jetzt;
    post(p, { sendData: { wlv_status: st }, type: 'rpcs' });
  }
  function autoPruefen(senden) {
    if (!CFG.automute || !window.WLV || !window.WLV.state) return;
    var grund = talkGrund(), talk = !!grund;
    for (var i = 0; i < P.length; i++) {
      var p = P[i]; if (!/^[0-9]+$/.test(p.platz)) continue;
      var stt = window.WLV.state[parseInt(p.platz, 10) - 1];
      var out = !!(stt && stt.out);
      var st = !out ? 'aktiv' : talk ? 'out_talk' : 'out_runde';
      var stumm = st === 'out_runde';
      if (p.ovStumm !== stumm) { p.ovStumm = stumm; post(p, { volume: stumm ? 0 : 1 }); }
      if (p.verbunden) autoSenden(p, st, !!p.autoNeu);
      p.autoNeu = false;
    }
  }
  function autoStart() { if (CFG.automute) setInterval(function () { autoPruefen(false); }, 700); }

  /* ---------- Buehne (Runde 2) und Videofenster ----------
     Das Videofenster von Runde 2 (#r2) bzw. Runde 4 (#r4) wird automatisch gefuellt:
     1. geteiltes Video vom Host (Host-Seite: "Video zeigen")  2. Bildschirm des Spielers auf der Buehne
     3. Kamera des Spielers auf der Buehne (nur nach "buehne"-Befehl). Die Kachel zeigt dann "AUF DER BUEHNE". */
  var BU = null, buZeit = 0, FB = null;
  function buehne(n) {
    if (!CFG.buehne || !isFinite(n) || n < 1 || !window.WLV.state[n - 1]) return { ok: false };
    var i = n - 1;
    if (BU === i && FB && FB.art === 'r2' && FB.idx === i) { buehneAus(); return { ok: true, aus: true }; }
    BU = i; buZeit = Date.now(); teilPlatz(n);
    try { window.WLV.r2(i, 180); } catch (e) {}
    return { ok: true, spieler: n };
  }
  function buehneAus() { BU = null; try { window.WLV.r2stop(); } catch (e) {} return { ok: true }; }
  function teilPlatz(n) {
    var id = 's' + n; for (var i = 0; i < P.length; i++) if (P[i].platz === id) return P[i];
    var p = neuerPlatz(id, n - 1); p.wrap.classList.add('wlvj-fenster'); P.push(p); return p;
  }
  function platzObj(id) { for (var i = 0; i < P.length; i++) if (P[i].platz === id) return P[i]; return null; }
  function fensterSuchen() {
    var w = document.querySelector('#r2 .win .wbody');
    if (sichtbar(w)) { var t = document.querySelectorAll('#players .pl:not(.hostpl)'), idx = -1; for (var i = 0; i < t.length; i++) if (t[i].classList.contains('amzug')) idx = i; return { el: w, art: 'r2', idx: idx }; }
    w = document.querySelector('#r4 .win .wbody');
    if (sichtbar(w)) return { el: w, art: 'r4', idx: -1 };
    return null;
  }
  function liveId(id) { var p = platzObj(id); return !!(p && p.verbunden && !p.videoAus); }
  function zlFarbe(platz) { return ['#ff3d8b', '#ffc23d', '#3de0ff', '#9b6bff', '#4dff9a'][(parseInt(platz, 10) || 1) - 1] || '#ffc83d'; }
  function zeitlupeStart(spieler, nr) {
    if (!ZL) return { ok: false, grund: 'aus' };
    var c = ZL.suche(isFinite(spieler) ? spieler : null, isFinite(nr) ? nr : null);
    if (!c) return { ok: false, grund: 'kein Clip' };
    zeitlupeStop(true);
    var m = c.meta, name = (P.filter(function (p) { return p.platz === m.platz; })[0] || {}).label || m.name || ('Spieler ' + m.platz);
    var el = document.createElement('div'); el.id = 'wlvz'; el.style.setProperty('--c', zlFarbe(m.platz));
    el.innerHTML = '<div class="wlvz-bg"></div><div class="wlvz-strahlen"></div>' +
      '<div class="wlvz-titel"><span class="wlvz-zl">ZEITLUPE</span><span class="wlvz-band">REPLAY</span></div>' +
      '<div class="wlvz-rahmen"><video playsinline></video><div class="wlvz-linien"></div><div class="wlvz-ecke wlvz-rec">● REPLAY</div><div class="wlvz-ecke wlvz-tempo">0,5×</div><div class="wlvz-ecke wlvz-tc">00:00:00</div></div>' +
      '<div class="wlvz-name"><b>' + m.platz + '</b><span class="wlvz-n"></span><i>HAT GELACHT!</i></div>';
    el.querySelector('.wlvz-n').textContent = name;
    stage.appendChild(el); zlEl = el;
    var v = el.querySelector('video'), a = new Audio(zlSfx), lauf = zlLauf = { v: v, a: a, el: el, aus: false };
    v.src = c.url; v.muted = !CFG.ton; v.preservesPitch = false; v.mozPreservesPitch = false; v.webkitPreservesPitch = false;
    var von = Math.max(0, (m.offset || 0) - 2), bis = (m.offset || 0) + 2.5; // 2 s Anlauf, 2,5 s Lachen -> ca. 9 s Zeitlupe
    a.volume = 0.9; a.play().catch(function () {});
    requestAnimationFrame(function () { el.classList.add('an'); });
    var startV = function () {
      if (lauf.aus) return;
      try { v.currentTime = von; } catch (e) {}
      v.playbackRate = 0.5; v.play().catch(function () { v.muted = true; v.play().catch(function () {}); });
      el.classList.add('laeuft');
    };
    v.addEventListener('loadedmetadata', function () { setTimeout(startV, 700); }, { once: true });
    var tc = el.querySelector('.wlvz-tc');
    v.addEventListener('timeupdate', function () {
      var t = Math.max(0, v.currentTime - von), s = Math.floor(t), f = Math.floor((t - s) * 30);
      tc.textContent = '00:' + (s < 10 ? '0' : '') + s + ':' + (f < 10 ? '0' : '') + f;
      if (v.currentTime >= bis) zeitlupeStop();
    });
    v.addEventListener('ended', function () { zeitlupeStop(); });
    lauf.notaus = setTimeout(function () { zeitlupeStop(); }, 20000);
    return { ok: true, id: m.id, platz: m.platz, nr: m.nr, name: name };
  }
  function zeitlupeStop(sofort) {
    var l = zlLauf; if (!l || l.aus) return; l.aus = true; zlLauf = null; clearTimeout(l.notaus);
    l.el.classList.remove('an'); l.el.classList.add('weg');
    var weg = function () { try { l.v.pause(); l.a.pause(); } catch (e) {} if (l.el.parentNode) l.el.parentNode.removeChild(l.el); };
    if (sofort) weg(); else setTimeout(weg, 600);
  }

  function api() {
    return {
      version: '1.0',
      konfiguration: CFG,
      ids: function () { return { raum: IDS.raum, plaetze: P.map(function (p) { return { platz: p.platz, streamID: p.id }; }) }; },
      status: function () { return P.map(function (p) { return { platz: p.platz, verbunden: p.verbunden, live: p.live, name: p.label, ziel: p.ziel ? p.ziel.art : null, stats: p.stats, geschaetztMs: schaetzung(p.stats) }; }); },
      neuVerbinden: function (platz) { P.forEach(function (p) { if (platz == null || p.platz === String(platz)) neuLaden(p); }); },
      buehne: function (n) { return buehne(n); },
      buehneAus: function () { return buehneAus(); },
      buehneStatus: function () { return { spieler: BU === null ? null : BU + 1, fenster: FB ? FB.art : null, video: liveId('video'), teilen: BU === null ? false : liveId('s' + (BU + 1)) }; },
      lacher: function (spieler, nr) { return zeitlupeStart(spieler, nr); },
      lacherStop: function () { zeitlupeStop(); },
      _zlClip: function () { return ZL ? ZL.suche(null, null) : null; },
      autoStatus: function () { return { an: CFG.automute, talk: !!talkGrund(), grund: talkGrund(), manuell: TALK, spieler: P.filter(function (p) { return /^[0-9]+$/.test(p.platz); }).map(function (p) { var a = AUTO[p.platz] || {}; return { platz: p.platz, status: a.status, overlayStumm: !!p.ovStumm, verbunden: p.verbunden }; }) }; },
      talk: function (an) { TALK = an == null ? !TALK : !!an; autoPruefen(true); return TALK; },
      lacherListe: function () { return ZL ? ZL.liste().map(function (c) { return { id: c.meta.id, platz: c.meta.platz, nr: c.meta.nr, name: c.meta.name, zeit: c.meta.zeit, fertig: !!c.blob, bytes: c.blob ? c.blob.size : 0 }; }) : []; },
      lautstaerke: function (platz, v) { P.forEach(function (p) { if (p.platz === String(platz)) post(p, { volume: Math.max(0, Math.min(1, +v || 0)) }); }); },
      _test: { viewUrl: viewUrl, plaetze: P, nachricht: nachricht, platzVon: platzVon, wlvjIds: wlvjIds }
    };
  }

  warteAufOverlay();
})();
