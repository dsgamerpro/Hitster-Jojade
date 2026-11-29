# Jojade – Musik-Zeitreise

Ein Musik-Kartenspiel fürs Handy: Karte scannen, Song hören, Erscheinungsjahr schätzen und die Karte richtig in die eigene Zeitleiste legen. Wer zuerst 10 Karten richtig liegen hat, gewinnt.

Die Musik kommt von **Spotify**. Die Karten machst du selbst.

**App:** https://dsgamerpro.github.io/Hitster-Jojade/
**Karten erstellen:** https://dsgamerpro.github.io/Hitster-Jojade/karten.html

## So spielt ihr

1. Der DJ scannt die oberste Karte, entweder mit der **normalen Handy-Kamera** oder in der App mit **Karte scannen**.
2. Spotify öffnet sich mit dem Song. Spotify zeigt den Titel an, also dreht der DJ das Handy sofort um.
3. Wer dran ist, legt die Karte in die eigene Zeitleiste und dreht sie dann um.

Die Spielregeln mit den Varianten Original, Profi, Experte und Gemeinsam stehen in der App. Dort gibt es auch einen Zähler für Spieler und Tokens.

Tipp: Auf dem Handy über „Zum Home-Bildschirm“ hinzufügen, dann startet die App wie eine normale App.

## Zwei Arten abzuspielen

In der App unter *Einstellungen → Abspielen über*:

| | **Spotify-App** (Standard) | **Direkt hier in der App** |
|---|---|---|
| Einrichtung | keine | einmalig Spotify-Developer-App anlegen |
| Spotify-Konto | Free oder Premium | Premium |
| Titel sichtbar? | ja, in Spotify – Handy umdrehen | nein, bleibt geheim |
| Extras | – | Zeitlimit, zufälliger Startpunkt, Lösung, Abspielen auf Lautsprechern |

Webseiten dürfen andere Apps nur nach einem Tipp öffnen. Nach dem Scannen in der App tippst du deshalb einmal auf **In Spotify abspielen**. Auf Android geht Spotify oft auch von selbst auf.

### „Direkt hier in der App“ einrichten (optional)

1. Auf https://developer.spotify.com/dashboard mit einem Spotify-Premium-Konto anmelden.
2. **Create app** anklicken. Name und Beschreibung sind egal.
3. Als **Redirect URI** genau `https://dsgamerpro.github.io/Hitster-Jojade/` eintragen.
4. Bei den APIs **Web API** und **Web Playback SDK** ankreuzen und speichern.
5. Unter **User Management** alle Spotify-Konten eintragen, die die App benutzen (höchstens 5).
6. Die **Client ID** in [`js/config.js`](js/config.js) eintragen oder in der App unter *Einstellungen* einfügen.

## Karten erstellen

1. Öffne `karten.html` und füge Spotify-Song-Links ein, einen pro Zeile. Am schnellsten geht es am Computer: In der Spotify-App alle Songs einer Playlist markieren (Strg/Cmd + A), kopieren (Strg/Cmd + C) und einfügen.
2. Der Songtitel wird automatisch ausgefüllt. Interpret und **Jahr** trägst du selbst ein. Gemeint ist das Erscheinungsjahr des Songs, nicht das eines Best-of-Albums. Mit eingerichteter Spotify-Verbindung werden auch Interpret und Jahr vorgeschlagen, und Playlist-Links gehen direkt.
3. Drucken: beidseitig, an der langen Kante spiegeln. Oder QR-Codes einzeln herunterladen und die Karten selbst gestalten.

### Was in den QR-Codes steht

- **Spotify-Link** (Standard): `https://open.spotify.com/track/<ID>`. Die normale Handy-Kamera öffnet damit direkt Spotify, ganz ohne diese App.
- **App-Link**: `https://dsgamerpro.github.io/Hitster-Jojade/#k=12&sp=<ID>&s=30`. Öffnet zuerst diese App. Damit lassen sich Songs später über `songs.csv` austauschen, und eine Startzeit `s` (Sekunden) ist möglich.

Die App liest beide Formate und auch `spotify:track:…`. Du kannst die QR-Codes also auch mit jedem anderen QR-Generator machen.

### Songs austauschen ohne neu zu drucken (nur App-Links)

Lade die Liste aus dem Generator als `songs.csv` herunter und ersetze die Datei [`songs.csv`](songs.csv) im Repo. Für jede Kartennummer, die dort steht, nimmt die App den Spotify-Link aus dieser Datei.

```
nr;jahr;titel;interpret;spotify;start
1;1987;Never Gonna Give You Up;Rick Astley;https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8;
```

## Technik

Reine statische Seite ohne Server, gehostet über GitHub Pages. GitHub Pages lässt Browser Dateien 10 Minuten zwischenspeichern. Deshalb hängt an allen CSS- und JS-Dateien eine Versionsnummer (`?v=4`). Bei jeder Änderung überall um eins erhöhen, dann laden Handys sofort die neuen Dateien. QR-Codes werden mit dem eingebauten `BarcodeDetector` gelesen, auf dem iPhone mit [jsQR](https://github.com/cozmo/jsQR). Die Karten-QR-Codes erzeugt [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator). Songtitel ohne Anmeldung kommen über Spotifys öffentliche oEmbed-Schnittstelle. Der optionale Direkt-Modus nutzt Spotify-Login mit PKCE, die Web API und das Web Playback SDK.
