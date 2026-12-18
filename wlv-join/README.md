# Wer lacht, verliert – Zuschalten

Mit dieser Seite schalten sich die Spieler für „Wer lacht, verliert“ von Green_Cap_Guy per Browser zu, mit Kamera und Ton. Sie landen automatisch in der richtigen Kachel des OBS-Overlays, und ihr Name wird übernommen.

Die Seite ist rein statisch (GitHub Pages). Bild und Ton laufen Peer-to-Peer über **VDO.Ninja**, also direkt von Spieler zu OBS, ohne eigenen Server.

## Dateien

| Datei | Wofür |
| --- | --- |
| index.html, join.css, join.js | Beitrittsseite (Spieler, Host, Showbild) |
| lacher.js | Lacher-Erkennung, Ringpuffer und Clip-Übertragung (Spielerseite und Host-Seite) |
| gemeinsam.js | Einstellungen und Berechnung der Raum- und Stream-IDs aus dem Raumschlüssel |
| links.html | Link-Generator für Alex (Schlüssel eingeben, dann alle Links kopieren) |
| modul/ | Overlay-Modul (wlv_join_modul.js/.css und fertiges einbau_snippet.html), wird ins OBS-Overlay eingebaut |
| fonts/, assets/ | Schriften aus dem Overlay, Logo D |
| .nojekyll | GitHub Pages liefert die Dateien unverändert aus |

## Sicherheit

- Im Repo steht **kein Geheimnis**. Den Raumschlüssel legt Alex selbst fest. Er steht nur in den Links (`?k=…`) und in der Overlay-Adresse (`&raum=…`).
- Der Schlüssel ist gleichzeitig das VDO.Ninja-Passwort für Raum und Streams. Ohne ihn kann niemand zuschauen oder sich zuschalten.
- Links nur per Privatnachricht verschicken, nie in den Twitch-Chat und nie im Stream zeigen. Wer den Schlüssel tauschen will, nimmt einfach einen neuen, schickt neue Links und ändert `&raum=` im Overlay.

## Links (Beispiel mit Schlüssel `MeinGeheimerRaum7`)

- Spieler 1: `https://greenycapguy.github.io/mod-chat/wlv-join/?k=MeinGeheimerRaum7&platz=1&fest=1` (Spieler 2–5 entsprechend)
- Host (Alex): `https://greenycapguy.github.io/mod-chat/wlv-join/?k=MeinGeheimerRaum7&platz=host`
- Showbild (nur noch nötig, wenn der Host-Link ohne Bild laufen soll): `…?k=MeinGeheimerRaum7&platz=show`
- Alle Links auf einmal: `https://greenycapguy.github.io/mod-chat/wlv-join/links.html`

## Wer sieht und hört wen (Raum)

- Nach „Jetzt zuschalten“ sieht und hört jeder Spieler den Host und alle Mitspieler direkt über VDO.Ninja (Peer-to-Peer, kein Twitch-Delay). Die eigene Kamera läuft nur als kleine, stumme Vorschau in der Ecke (`&minipreview`), der eigene Ton wird nie abgespielt. Echo-Unterdrückung, Rauschfilter und automatische Lautstärke sind an (außer jemand nimmt das Häkchen bei „Echo-Unterdrückung“ raus).
- Pro Mitspieler gibt es am Desktop einen Lautstärke-Regler (`&volumecontrol`, auf iPhone/iPad nicht verfügbar). Bedienelemente auf Deutsch (`&ln=de`), englische Kopfzeile ausgeblendet (`&hideheader`).
- **Host (Alex):** Vor der Show in OBS „Virtuelle Kamera starten“, dann den Host-Link im Browser öffnen. Die Seite wählt automatisch „OBS Virtual Camera“ als Kamera und Alex' Mikro. Die Spieler sehen so live das komplette Showbild mit Overlay und hören ihn. Die echte Webcam bleibt in OBS (keine Sperre unter Windows). Gibt es keine virtuelle Kamera, geht der Host ohne Bild rein (nur Mikro).
- Der Host-Stream läuft mit 1 Mbit/s an die Spieler (lesbare Fragen), Spieler untereinander mit 0,4 Mbit/s.
- Ton im Stream: Das Overlay holt den Host nie (Standard `hostquelle=obs`) und spielt nur den Spieler-Ton ab. Der Host-Ton kommt wie immer direkt über das Mikro in OBS, also nicht doppelt.
- Achtung Desktop-Audio: Der Host-Tab spielt die Spieler für Alex ab. Nimmt OBS „Desktop-Audio“ auf, wären die Spieler im Stream doppelt (Overlay + Tab). Dann entweder Desktop-Audio während der Show stumm schalten oder den Host-Link mit `&hoeren=0` öffnen und die Spieler über das Audio-Monitoring der Overlay-Quelle in OBS hören.

Parameter der Beitrittsseite: `k` = Raumschlüssel (6–40 Zeichen, A–Z, a–z, 0–9, - und _), `platz` = 1–5 | host | show, `fest=1` = Platz nicht änderbar, `name` = Name vorausfüllen, `spieler` = wie viele Plätze wählbar sind, `hoeren=0` = diese Seite spielt keinen Ton der anderen ab (nur für den Host gedacht), `chat=0` = kein Twitch-Chat.

## Overlay-Adresse in OBS

An die bestehende Overlay-Adresse anhängen: `&raum=MeinGeheimerRaum7` (und wie gehabt `&spieler=5`).
Zum Messen: `&latenz=1` (Verzögerung pro Kachel) und `&uhr=1` (Millisekunden-Uhr).

In der OBS-Browserquelle müssen gesetzt sein:
- Breite 1920, Höhe 1080
- Haken bei **„Audio über OBS steuern“**, dann kommt der Ton der Spieler als Audioquelle in den Mixer.
- Haken **aus** bei „Quelle herunterfahren, wenn nicht sichtbar“ und „Browser aktualisieren, wenn Szene aktiv wird“, sonst baut sich jede Verbindung neu auf.

## Twitch-Chat im Live-Zustand

Nachdem ein Spieler auf „Jetzt zuschalten“ gedrückt hat, erscheint neben seiner Verbindung der offizielle Twitch-Chat von twitch.tv/green_cap_guy: am Desktop rechts in voller Höhe, am Handy unter der Kamera. Jeder Spieler sieht ihn einzeln in seinem Browser. Mitlesen geht ohne Twitch-Anmeldung; wer mitschreiben will, meldet sich direkt im Chat bei Twitch an. Der Parameter parent wird automatisch aus der Adresse gesetzt (location.hostname, lokal zusätzlich localhost und 127.0.0.1). Mit &chat=0 im Link wird der Chat nicht geladen. Beim „Verlassen“ wird der Chat wieder entladen.

## Technik: VDO.Ninja-Parameter

Geprüft gegen docs.vdo.ninja und den aktuellen Quellcode (VDO.Ninja v31.x), Stand 16.12.2026.

**Sender (Beitrittsseite, im iframe):**
`room`, `password`, `push` (feste ID pro Platz, aus dem Schlüssel abgeleitet), `label` (Name), `autostart`, `webcam`, `videodevice`/`audiodevice` (Auswahl von der Seite), `quality=1` (720p), `maxframerate=30`, `roombitrate=400` (die Spieler sehen sich untereinander sparsam, das spart Upload für die volle Qualität an OBS), `buffer=0` (die Mitspieler, die man sieht und hört, kommen ohne Zusatzpuffer), `showlabels`, optional `aec=0&agc=0&denoise=0` (nur mit Kopfhörer).

**Empfänger (Overlay-Modul, ein iframe pro Platz):**
`view` + `room` + `solo` (Stream-IDs in einem Raum sind nur aus dem Raum heraus abrufbar), `password`, `cleanoutput`, `transparent`, `cover` (Kachel komplett gefüllt), `autostart`, `buffer=0` (minimaler Jitter-Puffer), `noap` (keine WebAudio-Verarbeitung beim Empfang), `bitrate=2000`, für den Host zusätzlich `noaudio`.

**Bewusst NICHT gesetzt, weil sie Verzögerung kosten:** `chunked` (Pufferbetrieb), `meshcast` (Umweg über Server), `relay`/`privacy` (erzwingt TURN-Relay), `buffer>0`, `sync` (Audio-Ausgleich mit Verzögerungsknoten).

## Ehrlich: Wie viel Verzögerung ist realistisch?

„Null“ Verzögerung gibt es bei keiner Videoverbindung, auch nicht bei Discord oder Zoom. Mit diesem Aufbau fällt aber kein zusätzlicher Puffer an:

| Situation beim Spieler | Glas-zu-Glas (Kamera bis OBS-Bild) |
| --- | --- |
| LAN-Kabel, gleiche Region, direkte P2P-Verbindung | ca. 100–200 ms |
| Gutes WLAN | ca. 150–250 ms |
| Verbindung über TURN-Relay (strenge Firewall/Mobilfunk-NAT) | +20–80 ms |
| Mobilfunk, schwaches WLAN, ausgelasteter Rechner | 250–400 ms und mehr, mit Schwankungen |

- Bild und Ton **eines** Spielers kommen zusammen an (gleiche WebRTC-Verbindung, lippensynchron). Das alte Problem mit Discord-Ton und separat übertragenem Bild entfällt.
- Die eigene Kamera und das Mikro von Alex kommen direkt in OBS an (0 ms). Die Spieler sind etwa um ihre Verbindungsverzögerung „hinterher“. Das wirkt wie ein normaler Videocall.
- Am meisten hängt die Verzögerung ab von: Upload und WLAN des Spielers, der Webcam selbst (USB-Webcams haben oft schon 30–100 ms Eigenverzögerung), der CPU des Spielergeräts, der Entfernung, P2P oder Relay und der Last in OBS beim Dekodieren von 5 Streams.
- Die Twitch-Verzögerung gilt für den ganzen Stream gleich und spielt für die Show keine Rolle.

**Messen:** Overlay mit `&latenz=1` zeigt pro Kachel die Schätzung (RTT/2 + Puffer + ca. 45 ms für Kodieren/Dekodieren), RTT, Jitter-Puffer, P2P/RELAY und kbps. Die Eigenverzögerung der Kamera ist darin nicht enthalten. Den echten Wert liefert der **Uhr-Test**: Overlay mit `&uhr=1`, mit dem Handy die Beitrittsseite öffnen und die Handykamera auf den Bildschirm mit dem Overlay richten. Ein Screenshot zeigt dann die echte Uhr und die abgefilmte Uhr in der Kachel. Die Differenz ist die Glas-zu-Glas-Verzögerung.

## Bandbreite (Richtwerte bei 5 Spielern)

- Pro Spieler Upload ca. 3,5–4 Mbit/s (2 Mbit/s an OBS, 0,4 Mbit/s an den Host-Tab, 4 × 0,4 Mbit/s an die Mitspieler), Download ca. 3 Mbit/s (Host-Showbild 1 Mbit/s + 4 × 0,4 Mbit/s).
- Host-Tab bei Alex: Upload ca. 5 Mbit/s (Showbild 5 × 1 Mbit/s) zusätzlich zum Twitch-Upload. Wird das knapp, in gemeinsam.js `showRaumBitrate` auf 600 senken.
- Bei Alex Download ca. 10–12 Mbit/s (5 Spieler in voller Qualität und der Host-Tab).

## Offen und noch nicht getestet

- Echte Übertragung mit echten Kameras, echten Internetanschlüssen und in Alex' OBS 32 unter Windows: **noch nicht getestet**. Getestet ist nur auf dem Server (headless Chrome mit Fake-Kamera), dort auch eine echte VDO.Ninja-Verbindung über das Internet.
- iPhone/Safari: Die Seite ist dafür gebaut, aber noch nicht auf echtem Gerät geprüft.


## Lacher-Clips und Zeitlupe (seit 17.12. Teil der Seite, abschaltbar mit &lachen=0 / Overlay &zeitlupe=0)

- **Erkennung auf der Spielerseite:** Jede Spielerseite analysiert die eigene Kamera mit MediaPipe Face Landmarker (Grinsen links/rechts, Mund offen, Augen zusammengekniffen, ca. 6 Bilder pro Sekunde) plus Mikropegel. Lach-Wert über 0,6 für mindestens 0,6 s → Clip. Danach 15 s Pause gegen Mehrfach-Clips. Es gibt nie ein automatisches OUT.
- **Ringpuffer:** zwei MediaRecorder (je 8 s, um 4 s versetzt) auf derselben Kamera, 650 kbit/s. Ein Clip enthält ca. 4 s vor dem Lachbeginn bis 2 s danach (6–10 s, ca. 0,2–0,8 MB).
- **Übertragung:** Über den VDO.Ninja-Datenkanal (Peer-to-Peer). Die Seite meldet „neuer Lacher“ (mit kleinem Vorschaubild) an alle, die sie empfangen. Das Overlay holt den Clip sofort in 24-KB-Stücken ab (ca. 1 Mbit/s, damit der Upload für das Livebild frei bleibt). Die Host-Seite holt nur auf Klick. Nach einem Overlay-Neuladen fragt das Overlay die Spielerseiten automatisch nach ihren Clips (die letzten 12 pro Spieler).
- **Abruf:** Host-Seite zeigt die „Lacher-Sammlung“ (Spieler, Name, Uhrzeit, Vorschaubild, Ansehen in Zeitlupe, Herunterladen als .webm). Im Overlay per Streamer.bot: `{"wlv":"lacher"}` (letzter), `{"wlv":"lacher","spieler":2}`, `{"wlv":"lacher","spieler":2,"nr":1}`, `{"wlv":"lacher_stop"}`.
- **Replay:** Vollbild-Ebene im Show-Branding („ZEITLUPE“ + pinkes „REPLAY“-Band, Spielerfarbe, 0,5×, Ton tiefer gepitcht), Rückspul-Sound aus Alex' Artlist-Abo, 2 s Anlauf + 2,5 s Lachen (ca. 9 s), danach automatisch zurück.
- **Abschalten:** Spielerseite `&lachen=0`, Overlay `&zeitlupe=0`.
- Die Spieler sehen vor dem Beitritt einen Hinweis, dass Lacher-Clips aufgenommen und an Alex geschickt werden.


## Video zeigen, Bildschirm teilen und Bühne (17.12.)

- **Host „🎬 Video zeigen“**: teilt einen Browser-Tab als eigenen Raum-Stream (Stream-ID wlv<h>video), nur Tab-Ton (systemAudio=exclude, kein Mikro, audiodevice=0), die eigene Host-Seite ist nicht auswählbar (selfBrowserSurface=exclude). Die Spieler sehen und hören es direkt, das Overlay legt es automatisch ins Videofenster von Runde 2/4.
- **Spieler „🖥 Bildschirm teilen“** (nur Desktop-Browser mit getDisplayMedia): Stream wlv<h>p<N>s, gleiche Regeln. Erscheint im Overlay nur, wenn der Spieler auf der Bühne ist.
- Jeder Teilnehmer schließt seinen eigenen Share-Stream per &exclude aus, der Share-Rahmen selbst empfängt nichts (&view=wlvniemand). Dadurch hört sich niemand doppelt.
- **Bühne** (Overlay, Streamer.bot): {"wlv":"buehne","spieler":N} holt die Kamera von Spieler N ins Runde-2-Fenster (3:00-Timer), nochmal = aus; {"wlv":"buehne_aus"} beendet. Priorität im Fenster: Host-Video > Bildschirm des Bühnen-Spielers > Kamera des Bühnen-Spielers. Abschaltbar mit &buehne=0, Teilen-Knopf abschaltbar mit &teilen=0.
- **Wachhund**: Die Seite fragt alle 4 s den VDO-Zustand ab. Hat ein verbundener Teilnehmer mit Kamera 14 s lang kein Videoelement, wird der VDO-Rahmen einmal neu geladen (höchstens 3-mal, mindestens 45 s Abstand).

## Eigener Twitch-Chat + Umschalter (18.12.)

- Spieler: Feld „Dein Twitch-Kanal“ beim Einrichten (optional), bereinigt auf [a-z0-9_]{3,25}, auch twitch.tv/name oder @name. Gespeichert in localStorage (wlvj_kanal), vorbelegbar mit &kanal=name.
- Chat-Panel: Tabs „Mein Chat“ und „Green_Cap_Guy“, zwei iframes (#chat-mein, #chat), Umschalten nur per hidden, jeder Chat laedt erst beim ersten Oeffnen. Mit eigenem Kanal Start auf „Mein Chat“. Live aenderbar ueber „Eigenen Kanal aendern“.
- Host-Seite: kein Umschalter, nur green_cap_guy.

## Automatischer OUT-/Talkrunden-Modus (18.12.)

- Overlay-Modul beobachtet WLV.state[i].out sowie Talkrunden: body.ptmode (Pre-Talk), #intro, #stage .sdw (Sieger) oder manuell per {"wlv":"talk"} (Umschalter), {"wlv":"talk_an"}, {"wlv":"talk_aus"}. runde/start/r2/r4/r4video/reset beenden den manuellen Talk-Modus.
- OUT + Runde: Overlay setzt volume 0 fuer diesen Spieler und sendet {wlv_status:'out_runde'} (sendData, type rpcs). OUT + Talkrunde: {wlv_status:'out_talk'}. Nicht OUT: {wlv_status:'aktiv'}. Status wird alle 5 s wiederholt und bei view-connection sofort gesendet. Abschaltbar mit &automute=0.
- Spielerseite: out_runde -> VDO { mic: false } (nur das Mikro im Show-Raum; Kamera-Track bleibt aktiv), Banner „OUT · In der Show stumm …“, Knopf „In der Show stumm (Runde läuft)“ gesperrt. out_talk/aktiv -> { mic: true }, ausser der Spieler hat selbst „Nur mein Chat“ gewaehlt. Hinweis: VDO.Ninja nutzt fuer das Mikro den Befehl mic, nicht mute (mute steuert dort den Lautsprecher).
