# Jecke Hits – Jojade-Karneval Edition 🎉

Ein Musik-Kartenspiel fürs Handy im Stil des Kölner Karnevals: Karte scannen, Song hören, Erscheinungsjahr schätzen und die Karte richtig in die eigene Zeitleiste legen. Wer zuerst 10 Karten richtig liegen hat, gewinnt. Kölle Alaaf!

Die Musik kommt von **Spotify (Premium)**. Die Karten machst du selbst.

**App:** https://dsgamerpro.github.io/Hitster-Jojade/
**Karten erstellen:** https://dsgamerpro.github.io/Hitster-Jojade/karten.html

## So spielt ihr

1. App öffnen und einmal auf **Mit Spotify verbinden** tippen (Spotify-Premium-Konto).
2. Der DJ scannt die oberste Karte, in der App mit **Karte scannen** oder mit der normalen Handy-Kamera.
3. Der Song startet. Titel und Interpret bleiben geheim, die App bleibt im Vordergrund.
4. Wer dran ist, legt die Karte in die eigene Zeitleiste und dreht sie dann um.

In der App gibt es:
- Play/Pause durch Tippen auf die Platte, „Von vorn“ und eine „Lösung“ mit Sicherheitsabfrage.
- Die Spielregeln mit den Varianten Original, Profi, Experte und Gemeinsam. Wer eine falsch gelegte Karte klauen will, ruft „Alaaf!“.
- Einen Zähler für Spieler („Jecken“) und Tokens.
- Unter *Einstellungen*: wo die Musik läuft (direkt auf dem Handy, in der Spotify-App oder auf einem Spotify-Lautsprecher), ein Zeitlimit pro Song und einen zufälligen Startpunkt.

Tipp: Auf dem Handy über „Zum Home-Bildschirm“ hinzufügen, dann startet die App wie eine normale App.

## Spotify

Die App nutzt eine eigene Spotify-Developer-App. Die Client ID steht in [`js/config.js`](js/config.js), die Redirect URI ist `https://dsgamerpro.github.io/Hitster-Jojade/`.

- Zum Abspielen braucht das angemeldete Konto **Spotify Premium**.
- Nur Konten, die im [Spotify-Developer-Dashboard](https://developer.spotify.com/dashboard) unter **User Management** eingetragen sind, können sich verbinden (höchstens 5).
- Nach 6 Monaten will Spotify eine neue Anmeldung. Einfach nochmal verbinden.
- **Falsches Konto verbunden?** In der App unter *Einstellungen → Spotify-Verbindung löschen* (oder auf der Karten-Seite „Verbindung löschen“). Beim nächsten Verbinden meldet die App Spotify im Browser ab und zeigt die Anmeldung mit Kontoauswahl, sodass man sich komplett neu anmelden kann.

## Karten erstellen

1. Öffne `karten.html` und füge Spotify-Song-Links ein, einen pro Zeile. Am schnellsten geht es am Computer: In der Spotify-App alle Songs einer Playlist markieren (Strg/Cmd + A), kopieren (Strg/Cmd + C) und einfügen. Mit Spotify-Verbindung gehen auch Links zu eigenen Playlists.
2. Titel, Interpret und Jahr werden vorgeschlagen. **Das Jahr prüfen:** Spotify kennt nur das Jahr des Albums, bei Best-of- und Remaster-Alben ist das oft zu spät. Diese Jahre sind gelb markiert.
3. Drucken: beidseitig, an der langen Kante spiegeln. Die Vorderseite gibt es in Rot oder Weiß (spart Tinte). Oder QR-Codes einzeln herunterladen und die Karten selbst gestalten.

### Was in den QR-Codes steht

```
https://dsgamerpro.github.io/Hitster-Jojade/#k=12&sp=<Spotify-Track-ID>&s=30
```

`k` ist die Kartennummer, `sp` die Spotify-Track-ID, `s` eine optionale Startzeit in Sekunden. Mit der normalen Kamera-App gescannt, öffnet der Link die App. Die App liest außerdem normale Spotify-Song-Links (`https://open.spotify.com/track/…`) und spielt sie ebenfalls direkt ab.

### Songs austauschen ohne neu zu drucken

Lade die Liste aus dem Generator als `songs.csv` herunter und ersetze die Datei [`songs.csv`](songs.csv) im Repo. Für jede Kartennummer, die dort steht, nimmt die App den Spotify-Link aus dieser Datei.

```
nr;jahr;titel;interpret;spotify;start
1;1987;Never Gonna Give You Up;Rick Astley;https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8;
```

## Technik

Reine statische Seite ohne Server, gehostet über GitHub Pages aus dem Branch `main`. Spotify-Login per Authorization Code mit PKCE, Wiedergabe über die Spotify Web API und das Web Playback SDK. QR-Codes werden mit dem eingebauten `BarcodeDetector` gelesen, auf dem iPhone mit [jsQR](https://github.com/cozmo/jsQR). Die Karten-QR-Codes erzeugt [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator).

GitHub Pages lässt Browser Dateien 10 Minuten zwischenspeichern. Deshalb hängt an allen CSS-, JS- und Icon-Verweisen eine Versionsnummer (`?v=9`). Bei jeder Änderung überall um eins erhöhen, dann laden Handys sofort die neuen Dateien.
