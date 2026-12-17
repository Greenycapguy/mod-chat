/* Wer lacht, verliert – gemeinsame Einstellungen fuer Beitrittsseite und Link-Seite.
   Hier stehen KEINE Geheimnisse. Der Raumschluessel kommt nur ueber den Link (?k=...). */
(function () {
  'use strict';
  var CONFIG = {
    vdoBasis: 'https://vdo.ninja/', // muss identisch mit &vdo= im Overlay-Modul sein (Standard dort ebenfalls https://vdo.ninja/)
    maxSpieler: 5,
    qualitaet: 1,        // 0 = 1080p, 1 = 720p (Standard, reicht fuer die Kacheln und das Intro-Close-up), 2 = 360p
    fps: 30,             // Bilder pro Sekunde
    raumBitrate: 400,    // kbps, mit denen sich die Spieler GEGENSEITIG sehen (spart Upload; OBS fordert separat volle Qualitaet an)
    showRaumBitrate: 1000, // kbps fuer das Showbild (OBS-Virtuelle-Kamera), damit Texte fuer die Spieler lesbar sind
    teilenRaumBitrate: 600 // kbps fuer geteilte Videos/Bildschirme an die Mitspieler (das Overlay holt sich separat volle Qualitaet)
  };

  /* Muss Zeichen fuer Zeichen identisch mit wlvjIds() im Overlay-Modul sein. */
  function fnv(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  function schluesselOk(k) { return typeof k === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(k); }
  function ids(k) {
    var h = fnv('wlv|' + k) + fnv(k + '|gcg');
    return {
      raum: 'wlvraum' + h,
      strom: function (platz) {
        if (platz === 'host') return 'wlv' + h + 'host';
        if (platz === 'show') return 'wlv' + h + 'show';
        if (platz === 'video') return 'wlv' + h + 'video';              // Host teilt ein Video (Runde 2/4)
        if (/^s\d$/.test(platz)) return 'wlv' + h + 'p' + platz.slice(1) + 's'; // Spieler teilt Bildschirm
        return 'wlv' + h + 'p' + parseInt(platz, 10);
      }
    };
  }
  function enc(v) { return encodeURIComponent(v); }

  /* Sende-Link (laeuft im iframe der Beitrittsseite).
     o = { k, platz ('1'..'5' | 'host' | 'show'), name, videoGeraet (Label | '' | '0'), audioGeraet (Label | '' | '0'), echo (true/false) } */
  function pushUrl(o) {
    var id = ids(o.k);
    var p = [];
    p.push('room=' + enc(id.raum));
    p.push('password=' + enc(o.k));
    p.push('push=' + enc(id.strom(o.platz)));
    p.push('label=' + enc((o.name || '').replace(/_/g, ' ')));
    p.push('autostart');                       // kein extra Start-Knopf
    p.push('webcam');                          // ohne &webcam bleibt VDO.Ninja bei "nur Mikro" am Auswahlbildschirm haengen
    if (o.videoGeraet === '0') p.push('videodevice=0');      // nur Mikro (z. B. Host ohne Showbild)
    else if (o.videoGeraet) p.push('videodevice=' + enc(o.videoGeraet));
    if (o.hoeren === false) p.push('noaudio'); // &hoeren=0: diese Seite spielt keinen Ton der anderen ab
    if (o.platz !== 'show') {
      p.push('minipreview');                   // eigene Kamera nur klein, die anderen gross
      p.push('volumecontrol');                 // Lautstaerke-Regler pro Mitspieler (nicht auf iPhone/iPad)
    }
    if (o.audioGeraet === '0') p.push('audiodevice=0');
    else if (o.audioGeraet) p.push('audiodevice=' + enc(o.audioGeraet));
    p.push('quality=' + CONFIG.qualitaet);
    p.push('maxframerate=' + CONFIG.fps);
    // Host mit Showbild (OBS Virtual Camera) bekommt die hoehere Rate, damit Fragen fuer die Spieler lesbar sind
    var showbild = o.platz === 'show' || (o.platz === 'host' && o.videoGeraet && o.videoGeraet !== '0');
    p.push('roombitrate=' + (showbild ? CONFIG.showRaumBitrate : CONFIG.raumBitrate));
    p.push('ln=de');                           // VDO.Ninja-Bedienelemente auf Deutsch
    p.push('hideheader');                      // englische Raum-Kopfzeile ausblenden
    p.push('buffer=0');                        // die Mitspieler, die man selbst sieht/hoert, ohne Zusatzpuffer
    p.push('showlabels');                      // Namen unter den Mitspielern
    // eigenes geteiltes Video/Bildschirm nicht nochmal abspielen (sonst Doppelton)
    if (o.platz === 'host') p.push('exclude=' + enc(id.strom('video')));
    else if (/^\d+$/.test(String(o.platz))) p.push('exclude=' + enc(id.strom('s' + o.platz)));
    if (o.echo === false) { p.push('aec=0'); p.push('agc=0'); p.push('denoise=0'); } // nur mit Kopfhoerer: spart Audio-Verarbeitungszeit
    return CONFIG.vdoBasis + '?' + p.join('&');
  }

  /* Teilen-Link: Video (Host, platz 'video') oder Bildschirm (Spieler, platz 's1'..'s5') als eigener Stream im Raum.
     Nur Tab/Fenster mit deren Ton, KEIN Systemton (sonst liefen die Stimmen der Mitspieler zurueck in den Raum),
     kein Mikro (das laeuft schon ueber den Haupt-Stream), und dieser Stream empfaengt selbst nichts. */
  function teilenUrl(o) {
    var id = ids(o.k), p = [];
    p.push('room=' + enc(id.raum));
    p.push('password=' + enc(o.k));
    p.push('push=' + enc(id.strom(o.platz)));
    p.push('label=' + enc(((o.name || '') + (o.platz === 'video' ? ' · Video' : ' · Bildschirm')).replace(/_/g, ' ')));
    p.push('screenshare');
    p.push('audiodevice=0');
    p.push('systemaudio=exclude');
    p.push('selfbrowsersurface=exclude');
    p.push('displaysurface=browser');
    p.push('view=' + enc('wlv' + 'niemand'));  // nichts empfangen
    p.push('quality=1');
    p.push('maxframerate=30');
    p.push('roombitrate=' + CONFIG.teilenRaumBitrate);
    p.push('ln=de');
    p.push('hideheader');
    p.push('cleanish');
    return CONFIG.vdoBasis + '?' + p.join('&');
  }

  /* Empfangs-Link, so wie ihn das Overlay-Modul baut (nur zur Anzeige/Doku auf der Link-Seite). */
  function viewUrl(k, platz, opt) {
    opt = opt || {};
    var id = ids(k);
    var p = ['view=' + enc(id.strom(platz)), 'room=' + enc(id.raum), 'solo', 'password=' + enc(k),
      'cleanoutput', 'transparent', 'cover', 'autostart', 'buffer=0', 'noap', 'bitrate=' + (opt.bitrate || 2000)];
    if (opt.codec) p.push('codec=' + enc(opt.codec));
    if (platz === 'host' || opt.stumm) p.push('noaudio');
    return CONFIG.vdoBasis + '?' + p.join('&');
  }

  function zufallsSchluessel() {
    var z = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', a = new Uint8Array(14), s = '';
    crypto.getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += z[a[i] % z.length];
    return s;
  }

  window.WLVJ_CONFIG = CONFIG;
  window.WLVJ = { fnv: fnv, ids: ids, schluesselOk: schluesselOk, pushUrl: pushUrl, teilenUrl: teilenUrl, viewUrl: viewUrl, zufallsSchluessel: zufallsSchluessel };
})();
