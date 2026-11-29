# Jojade – Musik-Zeitreise

Ein Musik-Kartenspiel für den Handy-Browser: Karte scannen, Song hören, Erscheinungsjahr schätzen und die Karte richtig in die eigene Zeitleiste legen. Wer zuerst 10 Karten richtig liegen hat, gewinnt.

Die Musik kommt von **Spotify**. Die Karten machst du selbst.

**App:** https://dsgamerpro.github.io/Hitster-Jojade/
**Karten erstellen:** https://dsgamerpro.github.io/Hitster-Jojade/karten.html

## Was die App kann

- QR-Code der Karte mit der Handy-Kamera scannen, der Song startet sofort. Titel und Interpret bleiben geheim.
- Abspielen direkt im Browser oder auf einem anderen Spotify-Gerät (Spotify-App, Lautsprecher, PC).
- Play/Pause durch Tippen auf die Platte, „Von vorn“ und eine „Lösung“ mit Sicherheitsabfrage.
- Optional: Zeitlimit pro Song (30/60/90 s) und Start an einer zufälligen Stelle.
- Spielregeln mit den Varianten Original, Profi, Experte und Gemeinsam.
- Spieler- und Token-Zähler, falls ihr keine Tokens zum Anfassen habt.
- Karten-Generator: Songs aus einer Spotify-Playlist übernehmen, Jahr prüfen, Karten beidseitig drucken oder QR-Codes einzeln als Bild speichern.

Tipp: Auf dem Handy über „Zum Home-Bildschirm“ hinzufügen, dann startet die App wie eine normale App.

## Spotify einrichten (einmalig)

Spotify erlaubt das Abspielen nur über eine eigene „App“ im Developer-Dashboard. Das ist kostenlos und dauert ein paar Minuten.

1. Auf https://developer.spotify.com/dashboard mit deinem Spotify-Konto anmelden. Das Konto braucht **Premium**.
2. **Create app** anklicken. Name und Beschreibung sind egal.
3. Als **Redirect URI** genau `https://dsgamerpro.github.io/Hitster-Jojade/` eintragen.
4. Bei den APIs **Web API** und **Web Playback SDK** ankreuzen und speichern.
5. Unter **User Management** alle Spotify-Konten eintragen, die die App benutzen (höchstens 5).
6. Die **Client ID** in [`js/config.js`](js/config.js) eintragen (oder in der App unter *Einstellungen → Spotify einrichten*, dann gilt sie nur für dieses Gerät).

Danach in der App auf **Mit Spotify verbinden** tippen.

Gut zu wissen:
- Zum Abspielen braucht das angemeldete Konto Spotify Premium.
- Nach 6 Monaten will Spotify eine neue Anmeldung. Einfach nochmal verbinden.
- Spielt der Browser keinen Ton ab, öffne die Spotify-App und wähle sie in den Einstellungen unter „Musik läuft auf“ aus.

## Karten erstellen

1. Lege in Spotify eine Playlist mit deinen Songs an.
2. Öffne `karten.html`, verbinde Spotify und füge den Playlist-Link ein. Titel, Interpret und Jahr werden ausgefüllt.
3. **Jahr prüfen:** Spotify kennt nur das Jahr des Albums. Bei Best-of-Alben und Remaster-Versionen ist das oft falsch. Diese Jahre sind gelb markiert.
4. Drucken: beidseitig, an der langen Kante spiegeln. Oder QR-Codes einzeln herunterladen und die Karten selbst gestalten.

### Was in den QR-Codes steht

Der Generator schreibt diesen Link in den QR-Code:

```
https://dsgamerpro.github.io/Hitster-Jojade/#k=12&sp=<Spotify-Track-ID>&s=30
```

`k` ist die Kartennummer, `sp` die Spotify-Track-ID, `s` eine optionale Startzeit in Sekunden. Mit der normalen Kamera-App gescannt, öffnet der Link direkt die App.

Die App liest außerdem ganz normale Spotify-Song-Links (`https://open.spotify.com/track/…` oder `spotify:track:…`). Du kannst die QR-Codes also auch mit jedem anderen QR-Generator machen.

### Songs austauschen ohne neu zu drucken

Lade die Liste aus dem Generator als `songs.csv` herunter und ersetze die Datei [`songs.csv`](songs.csv) im Repo. Für jede Kartennummer, die dort steht, nimmt die App den Spotify-Link aus dieser Datei. So kannst du einen Song später austauschen, ohne die Karte neu zu drucken.

Format (Trenner `;`):

```
nr;jahr;titel;interpret;spotify;start
1;1987;Never Gonna Give You Up;Rick Astley;https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8;
```

## Technik

Reine statische Seite ohne Server, gehostet über GitHub Pages. Spotify-Login per Authorization Code mit PKCE, Wiedergabe über die Spotify Web API und das Web Playback SDK. QR-Codes werden mit dem eingebauten `BarcodeDetector` gelesen, auf dem iPhone mit [jsQR](https://github.com/cozmo/jsQR). Die Karten-QR-Codes erzeugt [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator).
