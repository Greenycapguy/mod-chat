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
    overlayLinkBereit();
    teilenBereit(name);
    mikroBereit(); mikroReset();
    window.scrollTo(0, 0);
  });

  /* ---------- OBS-Overlay-Link fuer Gaeste (1-Klick-Kopie) ---------- */
  var overlayHinwTmr = null;
  function gastOverlayUrl() {
    var basis = location.href.replace(/index\.html.*$/, '').replace(/[?#].*$/, '');
    if (!/\/$/.test(basis)) basis = basis.replace(/[^/]*$/, '');
    var u = basis + 'overlay.html?k=' + encodeURIComponent(K) + '&gast=1&hostquelle=vdo&ich=' + encodeURIComponent(zustand.platz || '1');
    if (Q.get('spieler')) u += '&spieler=' + encodeURIComponent(maxSp);
    return u;
  }
  function overlayLinkBereit() {
    var btn = $('obs-overlay');
    if (!btn) return;
    btn.hidden = ROLLE !== 'spieler';
    zustand.gastOverlayUrl = ROLLE === 'spieler' ? gastOverlayUrl() : '';
  }
  if ($('obs-overlay')) {
    $('obs-overlay').addEventListener('click', function () {
      var btn = this, url = gastOverlayUrl(), hinw = $('overlay-hinweis');
      var fertig = function (ok) {
        btn.classList.add('kopiert');
        btn.textContent = ok ? '✓ Link kopiert!' : '📺 Link unten markiert';
        setTimeout(function () { btn.classList.remove('kopiert'); btn.textContent = '📺 OBS-Overlay-Link kopieren'; }, 2400);
        if (hinw) {
          hinw.innerHTML = (ok ? '<b>OBS-Overlay-Link kopiert!</b> ' : '<b>OBS-Overlay-Link:</b> <code>' + url.replace(/&/g, '&amp;') + '</code><br>') +
            'Einfach als <b>Browser-Quelle (1920×1080)</b> in dein OBS einfügen – läuft live synchron mit Alex. Dein eigener Ton ist dort automatisch stumm (kein Doppelton). Falls du den Ton schon über diese Seite abgreifst, häng noch <code>&amp;ton=0</code> an.';
          hinw.hidden = false;
          clearTimeout(overlayHinwTmr);
          overlayHinwTmr = setTimeout(function () { hinw.hidden = true; }, 10000);
        }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { fertig(true); }, function () { fertig(false); });
      } else { fertig(false); }
    });
  }

  /* ---------- Twitch-Chat im Live-Zustand (abschaltbar mit &chat=0) ----------
     Spieler koennen optional ihren eigenen Twitch-Kanal angeben und im Chat-Panel zwischen
     "Mein Chat" und "Green_Cap_Guy" umschalten. Jeder Chat hat sein eigenes iframe und wird
     nur per hidden umgeschaltet (laedt beim ersten Oeffnen), damit kein Verlauf verloren geht. */
  var CHAT_AN = Q.get('chat') !== '0';
  var KANAL = 'green_cap_guy';
  function chatUrl(kanal) {
    kanal = kanal || KANAL;
    var host = location.hostname || 'localhost';
    var u = 'https://www.twitch.tv/embed/' + encodeURIComponent(kanal) + '/chat?parent=' + encodeURIComponent(host) + '&darkpopout';
    // lokal zusaetzlich localhost und 127.0.0.1 als parent erlauben (Twitch nimmt beide an)
    if (host === 'localhost' || host === '127.0.0.1') u += '&parent=' + (host === 'localhost' ? '127.0.0.1' : 'localhost');
    return u;
  }
  function kanalSauber(v) {
    v = String(v || '').trim().toLowerCase();
    var m = /twitch\.tv\/(?:popout\/)?([a-z0-9_]+)/.exec(v);
    if (m) v = m[1];
    v = v.replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
    return v.length >= 3 && v.length <= 25 ? v : '';
  }
  var MEIN_KANAL = '', chatTab = 'gcg', chatGeladen = { gcg: false, mein: false };
  zustand.chat = { tab: function () { return chatTab; }, kanal: function () { return MEIN_KANAL; }, geladen: chatGeladen };
  if (ROLLE === 'spieler') {
    var kUrl = Q.get('kanal'), kGes = '';
    try { kGes = localStorage.getItem('wlvj_kanal') || ''; } catch (e) {}
    MEIN_KANAL = kanalSauber(kUrl != null ? kUrl : kGes);
    if (MEIN_KANAL === KANAL) MEIN_KANAL = '';
    $('kanal-feld').hidden = false;
    $('kanal').value = MEIN_KANAL;
    $('kanal').addEventListener('input', function () {
      var roh = $('kanal').value.trim();
      $('fehler-kanal').textContent = roh && !kanalSauber(roh) ? 'Das sieht nicht nach einem Twitch-Kanal aus (3 bis 25 Zeichen: Buchstaben, Zahlen, _).' : '';
    });
  }
  function kanalSetzen(neu, speichern) {
    neu = kanalSauber(neu); if (neu === KANAL) neu = '';
    if (neu === MEIN_KANAL) return;
    MEIN_KANAL = neu;
    if (speichern) { try { if (neu) localStorage.setItem('wlvj_kanal', neu); else localStorage.removeItem('wlvj_kanal'); } catch (e) {} }
    var f = $('chat-mein'); f.removeAttribute('src'); chatGeladen.mein = false;
    if (!MEIN_KANAL && chatTab === 'mein') chatTab = 'gcg';
    if (zustand.live) chatAnsicht();
  }
  function chatLaden(tab) {
    if (tab === 'mein') { if (!MEIN_KANAL) return; var f = $('chat-mein'); if (!chatGeladen.mein) { f.src = chatUrl(MEIN_KANAL); chatGeladen.mein = true; } }
    else { var g = $('chat'); if (!chatGeladen.gcg) { g.src = chatUrl(KANAL); chatGeladen.gcg = true; } }
  }
  function chatAnsicht() {
    var spielerTabs = ROLLE === 'spieler';
    if (chatTab === 'mein' && !MEIN_KANAL) chatTab = 'gcg';
    $('chat-tabs').hidden = !spielerTabs || !MEIN_KANAL;
    $('chat-kanal').hidden = !spielerTabs;
    $('chat-tab-mein').setAttribute('aria-selected', chatTab === 'mein' ? 'true' : 'false');
    $('chat-tab-gcg').setAttribute('aria-selected', chatTab === 'gcg' ? 'true' : 'false');
    $('chat-tab-mein').textContent = MEIN_KANAL ? 'Mein Chat · ' + MEIN_KANAL : 'Mein Chat';
    $('chat-aendern').textContent = MEIN_KANAL ? '✎ Eigenen Kanal ändern (' + MEIN_KANAL + ')' : '✎ Eigenen Twitch-Kanal eintragen';
    chatLaden(chatTab);
    $('chat').hidden = chatTab !== 'gcg';
    $('chat-mein').hidden = chatTab !== 'mein';
    var k = chatTab === 'mein' ? MEIN_KANAL : KANAL;
    $('chat-popout').href = 'https://www.twitch.tv/popout/' + k + '/chat?darkpopout';
    document.querySelector('.chat-titel span').textContent = 'twitch.tv/' + k;
  }
  function chatWechsel(tab) { chatTab = tab; chatAnsicht(); }
  $('chat-tab-mein').addEventListener('click', function () { chatWechsel('mein'); });
  $('chat-tab-gcg').addEventListener('click', function () { chatWechsel('gcg'); });
  $('chat-aendern').addEventListener('click', function () {
    var f = $('chat-kanal-form'); f.hidden = !f.hidden;
    if (!f.hidden) { $('chat-kanal-eingabe').value = MEIN_KANAL; $('chat-kanal-eingabe').focus(); }
  });
  $('chat-kanal-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var roh = $('chat-kanal-eingabe').value.trim();
    if (roh && !kanalSauber(roh)) { $('fehler-chat-kanal').textContent = 'Das sieht nicht nach einem Twitch-Kanal aus.'; return; }
    $('fehler-chat-kanal').textContent = '';
    var vorher = MEIN_KANAL;
    kanalSetzen(roh, true);
    if (MEIN_KANAL && MEIN_KANAL !== vorher) chatTab = 'mein';
    chatAnsicht();
    $('chat-kanal-form').hidden = true;
  });
  function chatStart() {
    var k = $('chat-karte');
    if (!CHAT_AN) { k.hidden = true; $('live-raster').classList.add('ohne-chat'); return; }
    k.hidden = false; $('live-raster').classList.remove('ohne-chat');
    if (ROLLE === 'spieler') {
      var roh = $('kanal').value.trim();
      MEIN_KANAL = kanalSauber(roh); if (MEIN_KANAL === KANAL) MEIN_KANAL = '';
      if (MEIN_KANAL) { try { localStorage.setItem('wlvj_kanal', MEIN_KANAL); } catch (e) {} }
      if (!roh) { try { localStorage.removeItem('wlvj_kanal'); } catch (e) {} }
      chatTab = MEIN_KANAL ? 'mein' : 'gcg';
    }
    chatAnsicht();
    zustand.chatUrl = chatUrl(chatTab === 'mein' ? MEIN_KANAL : KANAL);
  }
  function chatStop() { ['chat', 'chat-mein'].forEach(function (id) { var f = $(id); if (f) f.removeAttribute('src'); }); chatGeladen.gcg = false; chatGeladen.mein = false; }
  zustand.chatAn = CHAT_AN;

  $('verlassen').addEventListener('click', function () {
    var f = $('vdo');
    try { f.contentWindow.postMessage({ close: true }, new URL(C.vdoBasis).origin); } catch (e) {}
    chatStop();
    lacherStop();
    teilenStop();
    wachhundStop();
    mikroReset();
    setTimeout(function () { f.src = 'about:blank'; $('live').hidden = true; $('einrichten').hidden = false; document.body.classList.remove('ist-live'); zustand.live = false; zustand.freigegeben = false; $('vorschau').parentNode.classList.remove('aktiv'); $('freigeben').disabled = false; }, 150);
  });
  window.addEventListener('beforeunload', function (e) { if (zustand.live) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- Lacher: Spieler nimmt auf, Host sieht die Sammlung ---------- */
  var VDO_ORIGIN = new URL(C.vdoBasis).origin;
  function anVdo(msg) { try { $('vdo').contentWindow.postMessage(msg, VDO_ORIGIN); } catch (e) {} }
  window.addEventListener('message', function (e) {
    if (e.origin !== VDO_ORIGIN || !e.data || typeof e.data !== 'object' || e.source !== $('vdo').contentWindow) return;
    if (e.data.detailedState) { wachhundPruefe(e.data.detailedState); return; }
    if (e.data.action === 'mic-mute-state') { mikroVdoGemeldet(!!e.data.value); return; }
    var d = e.data.dataReceived; if (!d) return;
    if (d.pipe && typeof d.pipe === 'object') d = d.pipe;
    if (typeof d.wlv_status === 'string') { statusVomOverlay(d.wlv_status); return; }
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

  /* ---------- Show-Mikro: automatischer OUT-/Talkrunden-Modus + eigener Knopf ----------
     Das Overlay schickt per VDO-Datenkanal { wlv_status: 'out_runde' | 'out_talk' | 'aktiv' }.
     out_runde: Mikro NUR im Show-Raum stumm (VDO { mic: false }); Kamera und das Mikro fuer den eigenen Stream/OBS bleiben unberuehrt.
     out_talk / aktiv: wieder frei, ausser der Spieler hat selbst "Nur mein Chat" gewaehlt. */
  var mikro = { status: 'aktiv', manuell: false, gesendet: null, vdo: null };
  zustand.mikro = mikro;
  function mikroBereit() { if (ROLLE === 'spieler') $('showmikro').hidden = false; }
  function mikroSollStumm() { return mikro.status === 'out_runde' || mikro.manuell; }
  function mikroAnwenden(erzwingen) {
    var stumm = mikroSollStumm();
    if (erzwingen || mikro.gesendet !== stumm) { anVdo({ mic: !stumm }); mikro.gesendet = stumm; }
    mikroAnzeige();
  }
  function mikroAnzeige() {
    var b = $('showmikro'), ban = $('out-banner');
    if (ROLLE !== 'spieler') return;
    var runde = mikro.status === 'out_runde';
    b.disabled = runde;
    b.classList.toggle('gesperrt', runde);
    b.classList.toggle('stumm', !runde && mikro.manuell);
    b.setAttribute('aria-pressed', mikroSollStumm() ? 'true' : 'false');
    b.textContent = runde ? '🔇 In der Show stumm (Runde läuft)' : mikro.manuell ? '🔇 Nur mein Chat' : '🎙 Show-Mikro: An';
    b.title = runde ? 'Während die Runde läuft, bist du in der Show stumm. Dein Mikro für deinen eigenen Stream/OBS läuft normal weiter.' : 'Schaltet dein Mikro nur für die Show. Dein eigener Stream/OBS ist davon nicht betroffen.';
    ban.className = 'out-banner';
    if (runde) {
      ban.hidden = false; ban.classList.add('out');
      ban.innerHTML = '<b>🔇 OUT · In der Show stumm – dein Mikro für deinen Chat bleibt frei</b><small>Deine Kamera läuft weiter. In der nächsten Talkrunde bist du in der Show automatisch wieder zu hören.</small>';
    } else if (mikro.status === 'out_talk') {
      ban.hidden = false; ban.classList.add('talk');
      if (mikro.manuell) { ban.classList.add('selbst'); ban.innerHTML = '<b>🔇 Talkrunde · Du hast dich selbst auf „Nur mein Chat“ gestellt</b><small>Mit „🔇 Nur mein Chat“ oben kannst du dich für die Show wieder freischalten.</small>'; }
      else ban.innerHTML = '<b>🎤 Talkrunde · Du bist in der Show wieder zu hören</b>';
    } else ban.hidden = true;
  }
  function statusVomOverlay(st) {
    if (ROLLE !== 'spieler') return;
    if (st !== 'out_runde' && st !== 'out_talk' && st !== 'aktiv') return;
    var neu = mikro.status !== st;
    mikro.status = st;
    mikroAnwenden(!neu); // gleicher Status nochmal (z. B. nach Neuverbinden): Mikro trotzdem auf den Soll-Zustand setzen
  }
  function mikroVdoGemeldet(stumm) {
    mikro.vdo = stumm;
    // Hat der Spieler in VDO selbst das Mikro umgeschaltet oder hat VDO neu geladen: gewuenschten Zustand wiederherstellen
    if (mikro.gesendet !== null && stumm !== mikroSollStumm()) { anVdo({ mic: !mikroSollStumm() }); }
  }
  $('showmikro').addEventListener('click', function () {
    if (mikro.status === 'out_runde') return;
    mikro.manuell = !mikro.manuell;
    mikroAnwenden(true);
  });
  function mikroReset() { mikro.status = 'aktiv'; mikro.manuell = false; mikro.gesendet = null; mikro.vdo = null; $('out-banner').hidden = true; mikroAnzeige(); }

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

  /* ---------- Host-Testknopf: Alarm testen (MQTT /hostcmd) ----------
     Sendet an BEIDE Broker, das Overlay haengt immer an einem davon (Dedupe per id). */
  function aFnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
  function aStr(s) { var b = new TextEncoder().encode(String(s)), o = new Uint8Array(2 + b.length); o[0] = (b.length >> 8) & 255; o[1] = b.length & 255; o.set(b, 2); return o; }
  function aLen(n) { var a = []; do { var d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; a.push(d); } while (n > 0); return a; }
  function aPkt(typ, parts) { var tot = 0, i; for (i = 0; i < parts.length; i++) tot += parts[i].length; var l = aLen(tot), o = new Uint8Array(1 + l.length + tot), pos = 1 + l.length; o[0] = typ; o.set(l, 1); for (i = 0; i < parts.length; i++) { o.set(parts[i], pos); pos += parts[i].length; } return o; }
  function hostMqttSende(obj) {
    var topic = 'wlv/sync/' + aFnv('wlv|mqtt|' + K) + aFnv(K + '|wss|gcg') + '/hostcmd';
    var payload = new TextEncoder().encode(JSON.stringify(obj));
    ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'].forEach(function (url) {
      var ws; try { ws = new WebSocket(url, 'mqtt'); } catch (e) { return; }
      ws.binaryType = 'arraybuffer';
      var fertig = false, tmr = setTimeout(function () { try { ws.close(); } catch (e) {} }, 8000);
      ws.onopen = function () {
        var cid = 'wlv_hj_' + Math.random().toString(36).slice(2, 10);
        ws.send(aPkt(0x10, [aStr('MQTT'), new Uint8Array([4, 2, 0, 30]), aStr(cid)]));
      };
      ws.onmessage = function (ev) {
        var u8 = new Uint8Array(ev.data);
        if (!fertig && u8[0] === 0x20) {
          fertig = true;
          try { ws.send(aPkt(0x30, [aStr(topic), payload])); } catch (e) {}
          setTimeout(function () { try { ws.send(new Uint8Array([0xE0, 0])); ws.close(); } catch (e) {} clearTimeout(tmr); }, 400);
        }
      };
      ws.onerror = function () { try { ws.close(); } catch (e) {} };
    });
  }
  var alarmTmr = null;
  if (ROLLE === 'host' && $('alarm-test')) {
    $('alarm-test').hidden = false;
    $('alarm-test').addEventListener('click', function () {
      var k = $('alarm-test');
      hostMqttSende({ wlv: 'lach_alarm_test', id: Math.random().toString(36).slice(2, 10), ts: Date.now() });
      if (alarmTmr) { clearTimeout(alarmTmr); alarmTmr = null; k.textContent = '🚨 Alarm testen'; k.classList.remove('aktiv'); return; }
      k.textContent = '🚨 Alarm läuft…'; k.classList.add('aktiv');
      alarmTmr = setTimeout(function () { alarmTmr = null; k.textContent = '🚨 Alarm testen'; k.classList.remove('aktiv'); }, 4500);
    });
  }

  window.__joinReady = true;
})();
