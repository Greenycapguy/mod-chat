# Einbau des WLV-Join-Moduls ins Overlay (für Pixel, intern)

Stand 16.12.2026. Das Modul ist in sich abgeschlossen: eine Style-Datei und ein Script. Es greift nur lesend auf das Overlay zu und schreibt Namen ausschließlich über `WLV.name()`.

## 1. Einfügen (Pflicht)

Den kompletten Inhalt von `modul/einbau_snippet.html` (Zeilenenden CRLF, wie im Overlay) direkt **vor dem letzten `</body>`** einfügen, also NACH dem Haupt-`<script>` des Overlays. Mehr ist nicht nötig.

Automatisch (Python, findet das letzte `</body>`):

```python
s=open('Wer_lacht_verliert_Overlay.html',encoding='utf-8',newline='').read()
snip=open('/workspace/wlv_join/modul/einbau_snippet.html',encoding='utf-8',newline='').read()
i=s.rfind('</body>'); s=s[:i]+snip+s[i:]
open('Wer_lacht_verliert_Overlay.html','w',encoding='utf-8',newline='').write(s)
```

Danach neu bauen geht mit `python3 /workspace/wlv_join_arbeit/baue_snippet.py` (erzeugt das Snippet aus `modul/wlv_join_modul.css` und `.js` neu und testet es in Kopien beider Overlays unter `/workspace/wlv_join_arbeit/test/`).

## 2. Optional: Intro-Karten eindeutig markieren

Ohne Patch ordnet das Modul die Intro-Close-ups nach der Reihenfolge zu, in der sie entstehen (Host, dann Spieler 1…N). Das passt zum aktuellen `introSchritt`/`introWeiter`. Robuster ist eine Zeile in `introKarte()`:

Suchen:
`var kd=el('div','ik',null,$('#intro .in-cards'));kd.style.setProperty('--c',c.c);`
Ersetzen durch:
`var kd=el('div','ik',null,$('#intro .in-cards'));kd.style.setProperty('--c',c.c);kd.dataset.platz=art==='host'?'host':String(k+1);`

## 3. Was das Modul vom Overlay erwartet

- `window.WLV` mit `name(i,n)` und `state` (Länge = Spielerzahl N), `window.__ready === true`
- `#stage`. Kacheln: `#players .pl:not(.hostpl)` in Spielerreihenfolge, darin `.cam-in` mit `.ph` (Platzhalter) und `.ph-lbl`
- Host-Kachel: `#players .pl.hostpl .cam-in` (Version mit Host-Kachel). Pre-Talk: `#pt .pt-host .cam-in`. Intro: `#intro .ik .ik-cam`
- Ebenen (z-index im `#stage`): `.pl` = 10, `#pt` = 8, `#intro` = 90. Das Modul legt seine Kamera-Ebenen auf 9 (Kacheln, unter dem Kachelrahmen, Stempel, Treffer-Blitz und „AM ZUG“), 7 (Pre-Talk-Host, unter `#pt`) und 89 (Intro, unter `#intro`, sichtbar durch das Loch `IH`). Wenn diese z-Werte im Overlay geändert werden, `zielFuer()` im Modul anpassen.

## 4. So funktioniert es

- Pro Platz ein VDO.Ninja-Empfangs-iframe (`view` + `room` + `solo` + `password`). Das iframe wird nie umgehängt, sonst würde es neu laden. Stattdessen folgt es per `requestAnimationFrame` dem gerade sichtbaren Ziel: Intro-Karte, dann Pre-Talk (nur Host), dann Kachel. Deckkraft und Filter der Vorfahren werden übernommen, so wird bei OUT das Graustufen-Bild mitgefärbt und beim Intro der Blur mitgezogen.
- Intern ist das iframe immer 1280 px breit und wird nur per `transform: scale` verkleinert. So fordert VDO.Ninja konstant 720p an, und Animationen lösen im iframe kein neues Layout aus.
- Ist ein Platz live, bekommt das Ziel die Klasse `.wlvj-live` und der Platzhalter `.ph` wird ausgeblendet. Fällt ein Spieler weg, erscheint der Platzhalter wieder mit „VERBINDUNG WIRD WIEDERHERGESTELLT …“ (`.wlvj-weg`). VDO.Ninja verbindet sich selbst neu. Hängt es nach 30 s noch, lädt das Modul das iframe neu (höchstens einmal pro Minute).
- Namen kommen aus dem VDO.Ninja-Label (`view-connection-info`, `remote-label-changed`, Abfrage über `getDetailedState`) und gehen über `WLV.name()` ins Overlay. Abschalten mit `&autoname=0`.
- Latenz (`&latenz=1`): `getStats` pro Stream jede Sekunde. Angezeigt werden `Peer-to-Peer_Connection.Round_Trip_Time_ms`, `Jitter_Buffer_ms` der Videospur, `candidateType_*` (RELAY/P2P) und `Bitrate_in_kbps`. Die Schätzung ist RTT/2 + Puffer + 45 ms.
- Konsolen-API in OBS (Interagieren, F12): `WLVJ.status()`, `WLVJ.neuVerbinden(2)`, `WLVJ.lautstaerke(3, 0.6)`, `WLVJ.ids()`.

## 5. Host

- Standard `&hostquelle=obs`: Das Modul fasst Host-Kachel, Pre-Talk und Intro-Host nicht an. Alex' Kamera kommt wie bisher als OBS-Quelle (0 ms, lippensynchron mit seinem Mikro).
- `&hostquelle=vdo`: Die Host-Kachel kommt ebenfalls über VDO.Ninja (Host-Link mit Kamera). Ihr Ton bleibt immer stumm (`noaudio`), weil Alex' Mikro lokal in OBS läuft. Das Bild ist dann aber um die Netzverzögerung später als sein Ton. Darum nicht empfohlen, nur als Notlösung, z. B. wenn Alex vom Handy aus moderiert.

## 6. Wichtig zur OUT-Taste

Das Streamer.bot-Beispiel `Streamerbot_Beispiel_OUT.cs` macht ein Standbild aus der OBS-Quelle „WLV Kamera X“. Mit dem Modul gibt es diese Quellen nicht mehr. Ohne Bild-Parameter funktioniert OUT weiter: Das Livebild wird grau und bekommt den Stempel. Ein eingefrorenes Standbild bräuchte eine Erweiterung, z. B. einen Screenshot der Overlay-Quelle, auf die Kachel zugeschnitten. Das ist noch offen.
