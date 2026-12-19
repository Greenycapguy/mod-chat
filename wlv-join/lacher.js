/* Wer lacht, verliert – Lacher-Erkennung und Clips
   Spielerseite: erkennt Lachen (MediaPipe Face Landmarker + Mikropegel), schneidet einen Clip
   (ca. 4 s davor bis 2 s danach) aus einem fortlaufenden Ringpuffer und bietet ihn ueber den
   VDO.Ninja-Datenkanal an. Empfaenger (Host-Seite, Overlay): holt die Clips stueckweise ab.
   Kein automatisches OUT, nur Clips sammeln. Alles bleibt Peer-to-Peer, nichts geht auf einen Server. */
(function (G) {
  'use strict';
  var MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  var MODELL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var EIN = {
    vorS: 4, nachS: 2,          // Clip: Sekunden vor Lachbeginn / nach Ausloesung
    schwelle: 0.6,              // Lach-Wert (0..1), ab dem es zaehlt
    mindestMs: 600,             // so lange muss der Wert ueber der Schwelle bleiben
    pauseMs: 15000,             // Abklingzeit nach einem Lacher (gegen Mehrfach-Clips)
    fps: 6,                     // Gesichtsanalyse pro Sekunde
    zyklusMs: 8000,             // Ringpuffer: zwei Rekorder, je 8 s, um 4 s versetzt
    maxClips: 12,               // so viele Clips merkt sich die Spielerseite
    stueck: 24000,              // Bytes pro Datenpaket
    taktMs: 80                 // Abstand zwischen Paketen (ca. 1 Mbit/s, schont den Upload)
  };

  function b64(u8) { var s = '', CH = 0x8000; for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH)); return btoa(s); }
  function ausB64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function mime() {
    var t = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];
    for (var i = 0; i < t.length; i++) if (G.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t[i])) return t[i];
    return '';
  }

  /* Lach-Wert aus den Blendshapes (0..1) */
  function lachWert(m, laut) {
    var smile = ((m.mouthSmileLeft || 0) + (m.mouthSmileRight || 0)) / 2;
    var jaw = m.jawOpen || 0, sq = ((m.eyeSquintLeft || 0) + (m.eyeSquintRight || 0)) / 2;
    var w = 0.6 * smile + 0.25 * Math.min(1, jaw / 0.5) + 0.15 * Math.max(0, Math.min(1, (sq - 0.35) / 0.4));
    if (laut && smile > 0.3) w += 0.15;   // lautes Lachen mit Grinsen zaehlt mehr, reines Reden nicht
    return Math.min(1, w);
  }

  /* ================= Spielerseite ================= */
  function Spieler(o) {
    // o = { post(msg), platz, name, kamera: deviceId|'', mikro: deviceId|'', onStatus(z) }
    var z = { status: 'startet', wert: 0, roh: null, clips: [], zaehler: 0, db: -90, basisDb: -60, fehler: '', gesicht: false, laeuft: true, msProBild: 0 };
    var sitzung = Math.random().toString(36).slice(2, 7);
    var stream = null, video = null, lm = null, ac = null, an = null, buf = null, slots = [null, null], typ = mime();
    var ueberSeit = 0, letzter = -1e9, timer = 0, sendeSchlange = [], sendet = false;
    function st(s, f) { z.status = s; if (f) z.fehler = f; if (o.onStatus) try { o.onStatus(z); } catch (e) {} }

    async function start() {
      if (!typ) { st('aus', 'Dieser Browser kann keine Clips aufnehmen.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: o.kamera ? { deviceId: { exact: o.kamera }, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 } } : { width: { ideal: 640 }, height: { ideal: 360 } },
          audio: o.mikro && o.mikro !== '0' ? { deviceId: { exact: o.mikro }, echoCancellation: true, noiseSuppression: true } : (o.mikro === '0' ? false : { echoCancellation: true, noiseSuppression: true })
        });
      } catch (e) { st('aus', 'Kamera fuer die Lacher-Clips nicht verfuegbar.'); return; }
      video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = stream;
      try { await video.play(); } catch (e) {}
      pegel();
      ringStart();
      try {
        var mod = await import(MP + '/vision_bundle.mjs');
        var fs = await mod.FilesetResolver.forVisionTasks(MP + '/wasm');
        var opt = function (d) { return { baseOptions: { modelAssetPath: MODELL, delegate: d }, outputFaceBlendshapes: true, runningMode: 'VIDEO', numFaces: 1 }; };
        try { lm = await mod.FaceLandmarker.createFromOptions(fs, opt('GPU')); } catch (e) { lm = await mod.FaceLandmarker.createFromOptions(fs, opt('CPU')); }
      } catch (e) { st('aus', 'Lacher-Erkennung konnte nicht geladen werden.'); ringStop(); return; }
      st('an');
      schleife();
    }

    function pegel() {
      if (!stream.getAudioTracks().length) return;
      try { var AC = G.AudioContext || G.webkitAudioContext; ac = new AC(); var src = ac.createMediaStreamSource(stream); an = ac.createAnalyser(); an.fftSize = 2048; src.connect(an); buf = new Float32Array(an.fftSize); if (ac.state === 'suspended') ac.resume().catch(function () {}); } catch (e) { an = null; }
    }
    function messePegel() {
      if (!an) return false;
      an.getFloatTimeDomainData(buf); var s = 0; for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      z.db = 20 * Math.log10(Math.sqrt(s / buf.length) + 1e-8);
      var laut = z.db > Math.max(-45, z.basisDb + 10);
      if (!laut) z.basisDb = z.basisDb * 0.98 + z.db * 0.02;
      return laut;
    }

    function schleife() {
      if (!z.laeuft) return;
      var t0 = performance.now();
      try {
        if (video.readyState >= 2) {
          var r = lm.detectForVideo(video, t0);
          var laut = messePegel();
          var c = r && r.faceBlendshapes && r.faceBlendshapes[0] && r.faceBlendshapes[0].categories;
          if (c) { var m = {}; for (var i = 0; i < c.length; i++) m[c[i].categoryName] = c[i].score; z.roh = { smile: ((m.mouthSmileLeft || 0) + (m.mouthSmileRight || 0)) / 2, jaw: m.jawOpen || 0, laut: laut }; z.wert = lachWert(m, laut); z.gesicht = true; }
          else { z.wert = 0; z.gesicht = false; }
          pruefe(t0);
        }
      } catch (e) {}
      z.msProBild = Math.round(performance.now() - t0);
      timer = setTimeout(schleife, Math.max(30, 1000 / EIN.fps - z.msProBild));
    }
    function pruefe(t) {
      if (z.wert >= EIN.schwelle) {
        if (!ueberSeit) ueberSeit = t;
        if (t - ueberSeit >= EIN.mindestMs && t - letzter >= EIN.pauseMs) { letzter = t; ausloesen(ueberSeit); }
      } else ueberSeit = 0;
    }

    /* ---- Ringpuffer: zwei Rekorder, abwechselnd neu gestartet ---- */
    function neuerRek(i) {
      var r = { rec: null, teile: [], start: performance.now(), halten: false };
      try { r.rec = new MediaRecorder(stream, { mimeType: typ, videoBitsPerSecond: 650000, audioBitsPerSecond: 64000 }); } catch (e) { return; }
      r.rec.ondataavailable = function (e) { if (e.data && e.data.size) r.teile.push(e.data); };
      r.rec.start(1000); slots[i] = r;
    }
    function rotiere(i) {
      if (!z.laeuft) return;
      var alt = slots[i];
      if (alt && alt.halten) { setTimeout(function () { rotiere(i); }, 400); return; }
      if (alt) { try { alt.rec.stop(); } catch (e) {} }
      neuerRek(i);
      setTimeout(function () { rotiere(i); }, EIN.zyklusMs);
    }
    function ringStart() {
      neuerRek(0); setTimeout(function () { rotiere(0); }, EIN.zyklusMs);
      setTimeout(function () { if (!z.laeuft) return; neuerRek(1); setTimeout(function () { rotiere(1); }, EIN.zyklusMs); }, EIN.zyklusMs / 2);
    }
    function ringStop() { slots.forEach(function (r) { if (r) try { r.rec.stop(); } catch (e) {} }); slots = [null, null]; }

    function ausloesen(tBeginn) {
      // Rekorder waehlen, der mindestens vorS Sekunden vor dem Lachbeginn lief (sonst den aeltesten)
      var kand = slots.map(function (r, i) { return { r: r, i: i }; }).filter(function (x) { return x.r && !x.r.halten; });
      if (!kand.length) return;
      var gut = kand.filter(function (x) { return x.r.start <= tBeginn - EIN.vorS * 1000; });
      var w = gut.length ? gut.sort(function (a, b) { return b.r.start - a.r.start; })[0] : kand.sort(function (a, b) { return a.r.start - b.r.start; })[0];
      var r = w.r; r.halten = true;
      z.zaehler++;
      var meta = { wlvl: 'neu', id: 'p' + o.platz + '-' + sitzung + '-' + z.zaehler, platz: String(o.platz), nr: z.zaehler, name: o.name, zeit: Date.now() - Math.round(performance.now() - tBeginn), offset: Math.max(0, (tBeginn - r.start) / 1000), typ: typ, bild: '' };
      setTimeout(function () { meta.bild = vorschauBild(); }, 400);
      setTimeout(function () {
        r.rec.onstop = function () {
          var blob = new Blob(r.teile, { type: typ.split(';')[0] });
          meta.dauer = Math.round((performance.now() - r.start) / 100) / 10; meta.bytes = blob.size;
          blob.arrayBuffer().then(function (ab) {
            z.clips.push({ meta: meta, daten: new Uint8Array(ab), blob: blob });
            while (z.clips.length > EIN.maxClips) z.clips.shift();
            o.post({ sendData: meta, type: 'pcs' });
            st('an');
          });
        };
        try { r.rec.stop(); } catch (e) {}
        if (slots[w.i] === r) slots[w.i] = null; // rotiere() startet den Platz gleich neu
      }, EIN.nachS * 1000);
    }
    function vorschauBild() {
      try { var c = document.createElement('canvas'); c.width = 240; c.height = 135; var g = c.getContext('2d'); g.drawImage(video, 0, 0, 240, 135); return c.toDataURL('image/jpeg', 0.7); } catch (e) { return ''; }
    }

    /* ---- Anfragen von Host-Seite/Overlay beantworten ---- */
    function daten(d, uuid) {
      if (!d || typeof d !== 'object' || !d.wlvl || !uuid) return false;
      if (d.wlvl === 'liste') { z.clips.forEach(function (c) { o.post({ sendData: c.meta, UUID: uuid, type: 'pcs' }); }); return true; }
      if (d.wlvl === 'hol') {
        var c = z.clips.filter(function (x) { return x.meta.id === d.id; })[0];
        if (!c) { o.post({ sendData: { wlvl: 'weg', id: d.id }, UUID: uuid, type: 'pcs' }); return true; }
        var n = Math.ceil(c.daten.length / EIN.stueck);
        sendeSchlange = sendeSchlange.filter(function (j) { return !(j.uuid === uuid && j.c.meta.id === d.id); });
        if (sendeSchlange.length > 120) sendeSchlange = sendeSchlange.slice(0, 60);
        var neu = [];
        for (var i = Math.max(0, d.ab | 0); i < n; i++) neu.push({ uuid: uuid, c: c, i: i, n: n });
        sendeSchlange = neu.concat(sendeSchlange);
        senden(); return true;
      }
      return false;
    }
    function senden() {
      if (sendet) return; var j = sendeSchlange.shift(); if (!j) return; sendet = true;
      var teil = j.c.daten.subarray(j.i * EIN.stueck, (j.i + 1) * EIN.stueck);
      o.post({ sendData: { wlvl: 'teil', id: j.c.meta.id, i: j.i, n: j.n, d: b64(teil) }, UUID: j.uuid, type: 'pcs' });
      setTimeout(function () { sendet = false; senden(); }, EIN.taktMs);
    }
    function stop() { z.laeuft = false; clearTimeout(timer); ringStop(); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); if (ac) try { ac.close(); } catch (e) {} if (lm) try { lm.close(); } catch (e) {} st('aus'); }

    start();
    return { z: z, daten: daten, stop: stop, testAusloesen: function () { letzter = performance.now(); ausloesen(performance.now()); } };
  }

  /* ================= Empfaenger (Host-Seite, Overlay) ================= */
  function Empfaenger(o) {
    // o = { anfragen(quelle, uuid, msg), autoHolen: bool, onNeu(c), onClip(c), onFortschritt(c) }
    var C = {}, reihe = [];
    function daten(d, uuid, quelle) {
      if (!d || typeof d !== 'object' || !d.wlvl) return false;
      if (d.wlvl === 'neu' && d.id) {
        var c = C[d.id];
        if (!c) { c = C[d.id] = { meta: d, teile: [], anz: 0, n: 0, blob: null, url: '', uuid: uuid, quelle: quelle, holt: false }; reihe.push(c); if (o.onNeu) o.onNeu(c); if (o.autoHolen) hol(d.id); }
        else { c.uuid = uuid; c.quelle = quelle; if (d.bild && !c.meta.bild) c.meta.bild = d.bild; if (!c.blob && o.autoHolen && !c.holt) hol(d.id); }
        return true;
      }
      if (d.wlvl === 'teil' && C[d.id]) {
        var k = C[d.id]; if (k.blob) return true;
        if (!k.teile[d.i]) { k.teile[d.i] = d.d; k.anz++; } k.n = d.n; k.letzte = Date.now();
        if (o.onFortschritt) o.onFortschritt(k);
        if (k.anz >= k.n) {
          var arr = k.teile.map(ausB64); k.blob = new Blob(arr, { type: (k.meta.typ || 'video/webm').split(';')[0] }); k.url = URL.createObjectURL(k.blob); k.teile = []; k.holt = false;
          if (o.onClip) o.onClip(k);
        }
        return true;
      }
      if (d.wlvl === 'weg' && C[d.id]) { C[d.id].weg = true; C[d.id].holt = false; return true; }
      return false;
    }
    function hol(id) {
      var c = C[id]; if (!c || c.blob || c.weg) return;
      c.holt = true; c.letzte = Date.now(); c.startHol = c.startHol || Date.now();
      o.anfragen(c.quelle, c.uuid, { wlvl: 'hol', id: id, ab: erstesFehlendes(c) });
      clearTimeout(c.wd);
      c.wd = setTimeout(function wd() { if (c.blob || c.weg) return; if (Date.now() - c.startHol > 60000) { c.holt = false; return; } if (Date.now() - c.letzte > 12000) { o.anfragen(c.quelle, c.uuid, { wlvl: 'hol', id: id, ab: erstesFehlendes(c) }); c.letzte = Date.now(); } c.wd = setTimeout(wd, 5000); }, 5000);
    }
    function erstesFehlendes(c) { for (var i = 0; i < (c.n || 0); i++) if (!c.teile[i]) return i; return c.n ? c.n : 0; }
    function liste() { return reihe.slice(); }
    function suche(platz, nr) {
      var l = reihe.filter(function (c) { return c.blob && (platz == null || c.meta.platz === String(platz)) && (nr == null || c.meta.nr === nr); });
      return l.length ? l[l.length - 1] : null;
    }
    return { daten: daten, hol: hol, liste: liste, suche: suche };
  }

  G.WLVLacher = { Spieler: Spieler, Empfaenger: Empfaenger, lachWert: lachWert, EIN: EIN };
})(window);
