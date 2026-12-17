/* Wer lacht, verliert – Beitrittsseite (Spieler, Host, Showbild) */
(function () {
  'use strict';
  var C = window.WLVJ_CONFIG, W = window.WLVJ;
  var Q = new URLSearchParams(location.search);
  var FARBEN = ['#ff3d8b', '#ffc23d', '#3de0ff', '#9b6bff', '#4dff9a'];
  var $ = function (id) { return document.getElementById(id); };

  var K = (Q.get('k') || '').trim();
  var PLATZ_LINK = (Q.get('platz') || '').trim().toLowerCase();
  var FEST = Q.get('fest') === '1';
  var ROLLE = PLATZ_LINK === 'host' ? 'host' : PLATZ_LINK === 'show' ? 'show' : 'spieler';
  var maxSp = Math.max(1, Math.min(C.maxSpieler, parseInt(Q.get('spieler') || C.maxSpieler, 10) || C.maxSpieler));

  var zustand = { platz: null, stream: null, audioCtx: null, analyser: null, raf: 0, live: false };
  window.__wlvj = zustand; // fuer Tests

  if (!W.schluesselOk(K)) { $('kein-link').hidden = false; window.__joinReady = true; return; }
  $('einrichten').hidden = false;

  /* ---------- Name ---------- */
  var nameEl = $('name');
  var gespeichert = '';
  try { gespeichert = localStorage.getItem('wlvj_name') || ''; } catch (e) {}
  nameEl.value = (Q.get('name') || gespeichert || '').slice(0, 22);
  if (ROLLE === 'host' && !nameEl.value) nameEl.value = 'Green_Cap_Guy';
  if (ROLLE === 'show' && !nameEl.value) nameEl.value = 'Showbild';

  function nameSauber(v) { return String(v || '').replace(/\s+/g, ' ').trim(); }
  function pruefeName() {
    var n = nameSauber(nameEl.value), f = '';
    if (n.length < 2) f = 'Bitte gib mindestens 2 Zeichen ein.';
    else if (n.length > 22) f = 'Maximal 22 Zeichen.';
    else if (/[<>"\\]/.test(n)) f = 'Bitte keine Sonderzeichen wie < > " oder \\.';
    $('fehler-name').textContent = f;
    nameEl.classList.toggle('ungueltig', !!f);
    return !f;
  }
  nameEl.addEventListener('input', function () { if ($('fehler-name').textContent) pruefeName(); });

  /* ---------- Platz ---------- */
  var plaetzeEl = $('plaetze');
  if (ROLLE === 'spieler') {
    for (var i = 1; i <= C.maxSpieler; i++) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'platz'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false');
      b.dataset.platz = String(i); b.style.setProperty('--c', FARBEN[i - 1]);
      b.innerHTML = '<b>' + i + '</b><small>Spieler ' + i + '</small>';
      if (i > maxSp) b.disabled = true;
      b.addEventListener('click', function () { waehlePlatz(this.dataset.platz); });
      plaetzeEl.appendChild(b);
    }
    var vor = parseInt(PLATZ_LINK, 10);
    if (vor >= 1 && vor <= maxSp) {
      waehlePlatz(String(vor));
      if (FEST) { Array.prototype.forEach.call(plaetzeEl.children, function (x) { if (x.dataset.platz !== String(vor)) x.disabled = true; }); $('platz-hinweis').textContent = 'Dein Platz ist im Link fest eingestellt.'; }
      else $('platz-hinweis').textContent = 'Alex hat dir Platz ' + vor + ' vorgeschlagen.';
    }
  } else {
    $('platz-feld').hidden = true; $('rolle-host').hidden = false;
    zustand.platz = ROLLE;
    if (ROLLE === 'show') {
      $('rolle-host').querySelector('.rolle-badge').textContent = '▶ SHOWBILD';
      $('rolle-host-txt').textContent = 'Damit schickst du den Spielern das Overlay fast ohne Verzögerung (OBS: Virtuelle Kamera starten und hier als Kamera wählen). Ton wird hier nicht gesendet.';
    }
  }
  function waehlePlatz(p) {
    zustand.platz = p;
    Array.prototype.forEach.call(plaetzeEl.children, function (x) { x.setAttribute('aria-checked', x.dataset.platz === p ? 'true' : 'false'); });
    $('fehler-platz').textContent = '';
  }

  /* ---------- Lacher-Clips (abschaltbar mit &lachen=0) ---------- */
  var LACHEN_AN = Q.get('lachen') !== '0' && !!window.WLVLacher && !!window.MediaRecorder;
  if (ROLLE === 'spieler' && LACHEN_AN) $('lacher-info').hidden = false;
  var lacherSp = null, lacherEmpf = null;

  /* ---------- Geraete ---------- */
  var kameraEl = $('kamera'), mikroEl = $('mikro'), video = $('vorschau');
  if (ROLLE !== 'spieler') { $('kopfhoerer').checked = true; $('kopfhoerer').closest('label').hidden = true; }
  if (ROLLE === 'show') { $('echo').closest('label').hidden = true; }

  function fehlerText(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Zugriff verweigert. Erlaube Kamera und Mikro für diese Seite (Schloss-Symbol neben der Adresse) und lade neu.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Keine passende Kamera oder kein Mikro gefunden. Ist alles angesteckt?';
    if (n === 'NotReadableError' || n === 'AbortError') return 'Kamera oder Mikro wird gerade von einem anderen Programm benutzt (z. B. Discord, Zoom, OBS). Bitte dort schließen.';
    if (!navigator.mediaDevices) return 'Dein Browser erlaubt hier keinen Kamerazugriff. Bitte nimm Chrome, Edge oder Safari in der aktuellen Version.';
    return 'Kamera/Mikro konnten nicht gestartet werden: ' + (e && e.message ? e.message : n || 'unbekannter Fehler');
  }

  function stopVorschau() {
    cancelAnimationFrame(zustand.raf);
    if (zustand.stream) zustand.stream.getTracks().forEach(function (t) { t.stop(); });
    zustand.stream = null;
    if (zustand.audioCtx) { try { zustand.audioCtx.close(); } catch (e) {} zustand.audioCtx = null; }
    video.srcObject = null;
  }

  function fuelle(sel, liste, art, gewaehlt, mitAus) {
    sel.innerHTML = '';
    if (mitAus) { var o0 = document.createElement('option'); o0.value = '0'; o0.textContent = art === 'video' ? 'Keine Kamera (nur Mikro)' : 'Kein Ton senden'; sel.appendChild(o0); }
    liste.forEach(function (d, i) {
      var o = document.createElement('option'); o.value = d.deviceId; o.dataset.label = d.label || '';
      o.textContent = d.label || ((art === 'video' ? 'Kamera ' : 'Mikrofon ') + (i + 1));
      sel.appendChild(o);
    });
    if (gewaehlt) sel.value = gewaehlt;
    sel.disabled = false;
  }

  async function starteVorschau(camId, micId) {
    stopVorschau();
    $('fehler-geraete').textContent = '';
    var mitVideo = camId !== '0', mitAudio = micId !== '0';
    if (!mitVideo && !mitAudio) { $('vorschau-box') ; return; }
    var c = {
      video: mitVideo ? (camId ? { deviceId: { exact: camId }, width: { ideal: 1280 }, height: { ideal: 720 } } : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }) : false,
      audio: mitAudio ? (micId ? { deviceId: { exact: micId } } : true) : false
    };
    var s = await navigator.mediaDevices.getUserMedia(c);
    zustand.stream = s;
    var box = video.parentNode;
    if (mitVideo) { video.srcObject = s; box.classList.add('aktiv'); try { await video.play(); } catch (e) {} }
    else { box.classList.add('aktiv'); video.srcObject = null; }
    if (mitAudio && s.getAudioTracks().length) pegelStart(s);
    return s;
  }

  function pegelStart(s) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx = new AC(); zustand.audioCtx = ctx;
      var src = ctx.createMediaStreamSource(s), an = ctx.createAnalyser();
      an.fftSize = 512; src.connect(an);
      var buf = new Float32Array(an.fftSize), bar = $('pegel'), glatt = 0;
      var tick = function () {
        an.getFloatTimeDomainData(buf);
        var sum = 0; for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        var rms = Math.sqrt(sum / buf.length), db = 20 * Math.log10(rms + 1e-8);
        var p = Math.max(0, Math.min(1, (db + 60) / 55));
        glatt = Math.max(p, glatt * 0.9);
        bar.style.width = (glatt * 100).toFixed(1) + '%';
        zustand.pegel = glatt;
        zustand.raf = requestAnimationFrame(tick);
      };
      if (ctx.state === 'suspended') ctx.resume().catch(function () {});
      tick();
    } catch (e) {}
  }

  async function freigeben() {
    var btn = $('freigeben'); btn.disabled = true;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw { name: 'NoMedia' };
      var startCam = ROLLE === 'host' ? '0' : '';
      if (ROLLE === 'host') {
        // Host: nur Mikro anfragen (Kamera ist in OBS belegt); Kamera bleibt waehlbar
        await starteVorschau('0', '');
      } else if (ROLLE === 'show') {
        await starteVorschau('', '0');
      } else {
        await starteVorschau('', '');
      }
      var geraete = await navigator.mediaDevices.enumerateDevices();
      var cams = geraete.filter(function (d) { return d.kind === 'videoinput'; });
      var mics = geraete.filter(function (d) { return d.kind === 'audioinput' && d.deviceId !== 'communications'; });
      var aktCam = '', aktMic = '';
      if (zustand.stream) {
        var vt = zustand.stream.getVideoTracks()[0], at = zustand.stream.getAudioTracks()[0];
        if (vt && vt.getSettings) aktCam = vt.getSettings().deviceId || '';
        if (at && at.getSettings) aktMic = at.getSettings().deviceId || '';
      }
      if (ROLLE === 'show') {
        var obs = cams.filter(function (d) { return /obs/i.test(d.label); })[0];
        fuelle(kameraEl, cams, 'video', obs ? obs.deviceId : aktCam, false);
        fuelle(mikroEl, [], 'audio', '0', true); mikroEl.disabled = true;
        if (obs && obs.deviceId !== aktCam) await starteVorschau(obs.deviceId, '0');
      } else {
        // Host: wenn vorhanden automatisch "OBS Virtual Camera" (Showbild mit Overlay), sonst nur Mikro.
        // Die echte Webcam bleibt so in OBS, es gibt keinen Konflikt.
        var obsCam = ROLLE === 'host' ? cams.filter(function (d) { return /obs/i.test(d.label); })[0] : null;
        fuelle(kameraEl, cams, 'video', ROLLE === 'host' ? (obsCam ? obsCam.deviceId : '0') : aktCam, ROLLE === 'host');
        if (obsCam) await starteVorschau(obsCam.deviceId, aktMic);
        zustand.hostKamera = ROLLE === 'host' ? (obsCam ? obsCam.label : '0') : null;
        fuelle(mikroEl, mics, 'audio', aktMic, false);
      }
      if (ROLLE !== 'host' && !cams.length) $('fehler-geraete').textContent = 'Keine Kamera gefunden. Steck sie an und lade die Seite neu.';
      zustand.freigegeben = true;
    } catch (e) {
      $('fehler-geraete').textContent = fehlerText(e);
      btn.disabled = false;
    }
  }
  $('freigeben').addEventListener('click', freigeben);
  function wechsel() { starteVorschau(kameraEl.value, mikroEl.value).catch(function (e) { $('fehler-geraete').textContent = fehlerText(e); }); }
  kameraEl.addEventListener('change', wechsel);
  mikroEl.addEventListener('change', function () { if (ROLLE !== 'show') wechsel(); });

  function label(sel) {
    if (sel.value === '0') return '0';
    var o = sel.options[sel.selectedIndex];
    return o && o.dataset.label ? o.dataset.label : '';
  }

  /* ---------- Absenden ---------- */
  $('einrichten').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var ok = pruefeName();
    if (ROLLE === 'spieler' && !zustand.platz) { $('fehler-platz').textContent = 'Bitte wähle deinen Platz.'; ok = false; }
    if (!zustand.freigegeben) { $('fehler-geraete').textContent = 'Bitte zuerst Kamera und Mikro freigeben und kurz prüfen, ob alles passt.'; ok = false; }
    if (ROLLE === 'spieler' && !$('kopfhoerer').checked) { $('fehler-kopfhoerer').textContent = 'Bitte Kopfhörer aufsetzen und das Häkchen setzen.'; ok = false; } else $('fehler-kopfhoerer').textContent = '';
    if (!ok) { $('fehler-los').textContent = 'Da fehlt noch etwas, schau oben bei den roten Hinweisen.'; return; }
    $('fehler-los').textContent = '';
    var name = nameSauber(nameEl.value);
    try { if (ROLLE === 'spieler') localStorage.setItem('wlvj_name', name); } catch (e) {}
    var url = W.pushUrl({ k: K, platz: zustand.platz, name: name, videoGeraet: label(kameraEl), audioGeraet: ROLLE === 'show' ? '0' : label(mikroEl), echo: ROLLE === 'show' ? true : $('echo').checked, hoeren: Q.get('hoeren') !== '0' });
    zustand.pushUrl = url;
    stopVorschau(); // Kamera freigeben, bevor VDO.Ninja sie oeffnet
    $('einrichten').hidden = true; $('live').hidden = false;
    document.body.classList.add('ist-live');
    var titel = ROLLE === 'host' ? 'Host · ' + name : ROLLE === 'show' ? 'Showbild wird gesendet' : 'Spieler ' + zustand.platz + ' · ' + name;
    $('live-titel').textContent = titel;
    $('live-unter').textContent = ROLLE === 'spieler' ? 'Hier siehst und hörst du Alex und alle Mitspieler live. Deine Kamera ist klein in der Ecke.' : ROLLE === 'host' ? (label(kameraEl) === '0' ? 'Die Spieler hören dich jetzt (ohne Bild). Kopfhörer auflassen.' : 'Die Spieler sehen das Showbild und hören dich. Kopfhörer auflassen.') : 'Die Spieler sehen jetzt das Overlay.';
    document.title = titel + ' · Wer lacht, verliert';
    $('vdo').src = url;
    zustand.live = true; zustand.liveSeit = Date.now();
    wachhundStart();
    chatStart();
    lacherStart(name);
    teilenBereit(name);
    window.scrollTo(0, 0);
  });

  /* ---------- Twitch-Chat im Live-Zustand (abschaltbar mit &chat=0) ---------- */
  var CHAT_AN = Q.get('chat') !== '0';
  var KANAL = 'green_cap_guy';
  function chatUrl() {
    var host = location.hostname || 'localhost';
    var u = 'https://www.twitch.tv/embed/' + KANAL + '/chat?parent=' + encodeURIComponent(host) + '&darkpopout';
    // lokal zusaetzlich localhost und 127.0.0.1 als parent erlauben (Twitch nimmt beide an)
    if (host === 'localhost' || host === '127.0.0.1') u += '&parent=' + (host === 'localhost' ? '127.0.0.1' : 'localhost');
    return u;
  }
  function chatStart() {
    var k = $('chat-karte');
    if (!CHAT_AN) { k.hidden = true; $('live-raster').classList.add('ohne-chat'); return; }
    k.hidden = false; $('live-raster').classList.remove('ohne-chat');
    var f = $('chat');
    if (!f.getAttribute('src')) f.src = chatUrl();
    zustand.chatUrl = chatUrl();
  }
  function chatStop() { var f = $('chat'); if (f) f.removeAttribute('src'); }
  zustand.chatAn = CHAT_AN;

  $('verlassen').addEventListener('click', function () {
    var f = $('vdo');
    try { f.contentWindow.postMessage({ close: true }, new URL(C.vdoBasis).origin); } catch (e) {}
    chatStop();
    lacherStop();
    teilenStop();
    wachhundStop();
    setTimeout(function () { f.src = 'about:blank'; $('live').hidden = true; $('einrichten').hidden = false; document.body.classList.remove('ist-live'); zustand.live = false; zustand.freigegeben = false; $('vorschau').parentNode.classList.remove('aktiv'); $('freigeben').disabled = false; }, 150);
  });
  window.addEventListener('beforeunload', function (e) { if (zustand.live) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- Lacher: Spieler nimmt auf, Host sieht die Sammlung ---------- */
  var VDO_ORIGIN = new URL(C.vdoBasis).origin;
  function anVdo(msg) { try { $('vdo').contentWindow.postMessage(msg, VDO_ORIGIN); } catch (e) {} }
  window.addEventListener('message', function (e) {
    if (e.origin !== VDO_ORIGIN || !e.data || typeof e.data !== 'object' || e.source !== $('vdo').contentWindow) return;
    if (e.data.detailedState) { wachhundPruefe(e.data.detailedState); return; }
    var d = e.data.dataReceived; if (!d) return;
    if (lacherSp) lacherSp.daten(d, e.data.UUID);
    if (lacherEmpf) lacherEmpf.daten(d, e.data.UUID, null);
  });
  /* ---------- Wachhund: verbundener Teilnehmer ohne Bild -> VDO-Rahmen einmal neu laden ---------- */
  var wh = { timer: null, fehlt: {}, reloads: 0, letzter: 0, log: [] };
  zustand.wachhund = wh;
  function wachhundStart() {
    clearInterval(wh.timer); wh.fehlt = {};
    wh.timer = setInterval(function () { if (zustand.live) anVdo({ getDetailedState: true }); }, 4000);
  }
  function wachhundStop() { clearInterval(wh.timer); wh.timer = null; }
  function wachhundPruefe(st) {
    var jetzt = Date.now(), hart = false; wh.analyse = { zeit: jetzt, soll: 0, da: 0 };
    Object.keys(st || {}).forEach(function (sid) {
      var it = st[sid]; if (!it || it.localStream !== false) return;
      var info = it.miscellaneous || {};
      var sollBild = info.video_init_width > 0 && !it.videoMuted && !info.video_muted_init;
      var hatBild = it.videoVolume !== undefined;
      if (sollBild) wh.analyse.soll++; if (sollBild && hatBild) wh.analyse.da++;
      if (sollBild && !hatBild) { if (!wh.fehlt[sid]) wh.fehlt[sid] = jetzt; else if (jetzt - wh.fehlt[sid] > 14000) hart = sid; }
      else delete wh.fehlt[sid];
    });
    if (hart && wh.reloads < 3 && jetzt - wh.letzter > 45000 && jetzt - (zustand.liveSeit || 0) > 15000) {
      wh.reloads++; wh.letzter = jetzt; wh.fehlt = {};
      wh.log.push({ zeit: jetzt, sid: hart });
      try { console.info('[WLV] Teilnehmer ohne Bild (' + hart + '), lade Video neu'); } catch (e) {}
      var f = $('vdo'), u = zustand.pushUrl; f.src = 'about:blank';
      setTimeout(function () { if (zustand.live) f.src = u; }, 400);
    }
  }
  function lacherStart(name) {
    if (!LACHEN_AN) return;
    if (ROLLE === 'spieler') {
      // kurz warten, bis VDO.Ninja die Kamera geoeffnet hat; danach eine zweite Aufnahme derselben Kamera fuer den Ringpuffer
      setTimeout(function () {
        if (!zustand.live) return;
        lacherSp = window.WLVLacher.Spieler({
          post: anVdo, platz: zustand.platz, name: name, kamera: kameraEl.value, mikro: mikroEl.value,
          onStatus: function (z) {
            var el = $('lacher-status'); el.hidden = false;
            el.innerHTML = z.status === 'an' ? '😂 <b>Zeitlupen-Clips an</b>' + (z.clips.length ? ' · ' + z.clips.length + ' Lacher gespeichert' : '') : z.status === 'aus' ? '😂 Zeitlupen-Clips aus' + (z.fehler ? ': ' + z.fehler : '') : '😂 Zeitlupen-Clips starten …';
          }
        });
        zustand.lacher = lacherSp;
      }, 6000);
    } else if (ROLLE === 'host') {
      $('lacher-karte').hidden = false;
      lacherEmpf = window.WLVLacher.Empfaenger({
        autoHolen: false,
        anfragen: function (q, uuid, msg) { anVdo({ sendData: msg, UUID: uuid, type: 'rpcs' }); },
        onNeu: lacherZeile, onFortschritt: lacherFortschritt, onClip: lacherFertig
      });
      zustand.lacherEmpf = lacherEmpf;
    }
  }
  function lacherStop() { if (lacherSp) { lacherSp.stop(); lacherSp = null; } $('lacher-status').hidden = true; }
  function zweistellig(n) { return (n < 10 ? '0' : '') + n; }
  function uhrzeit(ms) { var d = new Date(ms); return zweistellig(d.getHours()) + ':' + zweistellig(d.getMinutes()) + ':' + zweistellig(d.getSeconds()); }
  function esc(t) { return String(t || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function lacherZeile(c) {
    $('lacher-leer').hidden = true;
    var m = c.meta, li = document.createElement('li'); li.id = 'lacher-' + m.id;
    li.style.setProperty('--c', FARBEN[(parseInt(m.platz, 10) || 1) - 1] || '#ffd75a');
    li.innerHTML = '<img alt="" src="' + (/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(m.bild || '') ? m.bild : '') + '"><div class="info"><b>Spieler ' + esc(m.platz) + ' · ' + esc(m.name) + '</b><small>Lacher ' + (m.nr | 0) + ' · ' + uhrzeit(m.zeit) + ' Uhr</small><div class="knoepfe"><button type="button" data-a="sehen">Ansehen</button><button type="button" data-a="laden">Herunterladen</button></div></div>';
    li.querySelector('[data-a=sehen]').onclick = function () { c.wunsch = 'sehen'; if (c.blob) lacherFertig(c); else { this.textContent = 'Lädt …'; lacherEmpf.hol(m.id); } };
    li.querySelector('[data-a=laden]').onclick = function () { c.wunsch = 'laden'; if (c.blob) lacherFertig(c); else { this.textContent = 'Lädt …'; lacherEmpf.hol(m.id); } };
    $('lacher-liste').insertBefore(li, $('lacher-liste').firstChild);
  }
  function lacherFortschritt(c) {
    var li = $('lacher-' + c.meta.id); if (!li || !c.n) return;
    var b = li.querySelector('[data-a=' + (c.wunsch || 'sehen') + ']'); if (b) b.textContent = Math.round(100 * c.anz / c.n) + ' %';
  }
  function lacherFertig(c) {
    var li = $('lacher-' + c.meta.id);
    if (li) { li.querySelector('[data-a=sehen]').textContent = 'Ansehen'; li.querySelector('[data-a=laden]').textContent = 'Herunterladen'; }
    if (c.wunsch === 'laden') {
      var a = document.createElement('a'); a.href = c.url;
      a.download = 'Lacher_Spieler' + c.meta.platz + '_' + String(c.meta.name || '').replace(/[^A-Za-z0-9ÄÖÜäöüß_-]+/g, '_') + '_' + uhrzeit(c.meta.zeit).replace(/:/g, '-') + '.webm';
      document.body.appendChild(a); a.click(); a.remove();
    } else if (c.wunsch === 'sehen') {
      var m = document.createElement('div'); m.className = 'lacher-modal';
      m.innerHTML = '<div class="box"><video controls autoplay playsinline></video><div class="zeile"><span>Spieler ' + esc(c.meta.platz) + ' · ' + esc(c.meta.name) + ' · Zeitlupe 0,5×</span><button type="button" class="knopf klein">Schließen</button></div></div>';
      var v = m.querySelector('video'); v.src = c.url; v.preservesPitch = false; v.playbackRate = 0.5;
      v.addEventListener('loadedmetadata', function () { try { v.currentTime = Math.max(0, (c.meta.offset || 0) - 3); } catch (e) {} v.playbackRate = 0.5; });
      m.querySelector('button').onclick = function () { m.remove(); };
      m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
      document.body.appendChild(m);
    }
    c.wunsch = null;
  }

  /* ---------- Bildschirm (Spieler) bzw. Video (Host) teilen ----------
     Eigener Stream im Raum: Mitspieler sehen und hoeren ihn, das Overlay legt ihn ins Videofenster (Runde 2/4).
     Nur Tab-/Fensterton, kein Systemton (keine Rueckkopplung der Mitspieler-Stimmen). */
  var teilenAn = false, teilenName = '';
  function teilenBereit(name) {
    teilenName = name;
    var kann = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
    if (ROLLE === 'show' || !kann || Q.get('teilen') === '0') { $('teilen').hidden = true; return; }
    $('teilen').hidden = false;
    $('teilen').textContent = ROLLE === 'host' ? '🎬 Video zeigen' : '🖥 Bildschirm teilen';
  }
  $('teilen').addEventListener('click', function () { if (teilenAn) teilenStop(); else teilenStart(); });
  function teilenStart() {
    teilenAn = true;
    var host = ROLLE === 'host';
    $('teilen-titel').textContent = host ? '🎬 Video zeigen' : '🖥 Bildschirm teilen';
    $('teilen-txt').textContent = host
      ? 'Öffne dein Video in einem eigenen Chrome- oder Edge-Tab. Klick dann hier unten auf „Bildschirm teilen“, wähl den Tab aus und lass „Tab-Audio teilen“ angehakt. Die Spieler sehen und hören das Video, im Overlay läuft es im Videofenster von Runde 2/4.'
      : 'Öffne dein Video in einem eigenen Tab. Klick dann hier unten auf „Bildschirm teilen“, wähl den Tab aus und lass „Tab-Audio teilen“ angehakt. Alex zeigt es dann groß im Stream.';
    $('teilen-vdo').src = W.teilenUrl({ k: K, platz: host ? 'video' : 's' + zustand.platz, name: teilenName });
    zustand.teilenUrl = $('teilen-vdo').src;
    $('teilen-karte').hidden = false;
    $('teilen').textContent = '■ Teilen beenden'; $('teilen').classList.add('aktiv');
  }
  function teilenStop() {
    if (!teilenAn) return; teilenAn = false;
    var f = $('teilen-vdo');
    try { f.contentWindow.postMessage({ close: true }, new URL(C.vdoBasis).origin); } catch (e) {}
    setTimeout(function () { f.src = 'about:blank'; }, 150);
    $('teilen-karte').hidden = true; $('teilen').classList.remove('aktiv');
    $('teilen').textContent = ROLLE === 'host' ? '🎬 Video zeigen' : '🖥 Bildschirm teilen';
  }

  window.__joinReady = true;
})();
