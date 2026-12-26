# Pinball

Ein Flippertisch mit zwei Flippern, drei Kugeln, Bumpern, Slingshots und zwei Zielreihen.

## Steuerung
- A / Pfeil links: linker Flipper; L / Pfeil rechts: rechter Flipper
- Leertaste: halten lädt den Abschuss (bis 1,2 s), loslassen schießt
- M: Ton an/aus (auch Button „Sound“)
- P: Pause, R: Neustart, ?: Anleitung
- Touch: linke bzw. rechte Tischhälfte halten (Flipper), Button „Plunge“; Tippen auf den Tisch setzt nach Pause fort bzw. startet nach Game over neu

## Regeln
- Bumper 100, Ziel 250, Slingshot 50. Alle sechs Ziele umgeworfen: +1000, danach stehen sie wieder.
- Beschleuniger-Pfeile schießen die Kugel nach oben (200), danach sind sie 3 s aus.
- Schwarzes Loch: hält die Kugel kurz und wirft sie wieder aus (750). Spinner oben: 25 je Drehung.
- Rampe rechts (500) führt auf das obere Deck; jede dritte Rampe ist ein Jackpot (5000).
- Unter dem Deck sitzt ein versteckter Bumper (300): Eine von unten hineingeschossene Kugel verschwindet für 0,25 bis 2,2 s und kommt an einer zufälligen Stelle und Richtung wieder heraus.
- Auf dem Deck: zwei kleine Bumper, ein Mini-Flipper (Taste des linken Flippers) und drei Bahnen. Alle drei beleuchtet: +1000 und Punkte-Multiplikator +1 (bis x5). Er gilt für alle Punkte und wird bei Kugelverlust zurückgesetzt.
- Unten aus dem Deck führt eine Schiene zum linken Flipper zurück.
- Fällt die Kugel zwischen den unteren Flippern hindurch oder in eine der beiden Out-Lanes ganz links und rechts (rote Pfeile), ist eine von 3 Kugeln verloren.
- Rollt die Kugel zurück in die Abschussbahn, liegt sie wieder am Abschuss (ohne Verlust).
- Sicherheitsnetz: liegt die Kugel 1 s still, bekommt sie einen Stoß, nach 3 s kommt sie zurück zum Abschuss. Auf einem gehaltenen Flipper darf sie bis zu 8 s ruhen.
- Highscore in `localStorage` (`pinball:best`).

## Anleitung
Beim ersten Öffnen erscheint eine kurze Anleitung (4 Seiten). Das Spiel wartet solange. „Skip“, Esc oder „Let's play“ schließen sie (`localStorage`, Schlüssel `pinball:help`); erneut mit „How to play“ oder `?`.

## Ton
Alle Geräusche werden mit WebAudio erzeugt (keine Dateien). Ton startet erst nach einem Tastendruck oder Tippen; die Einstellung wird gemerkt (`pinball:mute`).

## Darstellung
Arcade-Tisch in Perspektive (Canvas, ohne Bibliotheken; die Logik bleibt flach, nur die Darstellung kippt den Tisch) mit Gehäuse, Backglass, Punktanzeige, Lampen und Chromschienen. Die Grafiken in `assets/` sind selbst gezeichnete SVGs (keine fremden Vorlagen); die Koordinaten in `playfield.svg` entsprechen denen der Logik in `game.js`. Die Tischfarben (`--t-*` in `style.css`) sind in Hell und Dunkel gleich. Bei „Bewegung reduzieren“ stehen Lampen und Kugelschweif still.
Folgt dem hellen/dunklen Theme von kit; skaliert auf Handy-Displays und pausiert, wenn die Seite in den Hintergrund geht.

## Tests
    node --test pinball/test/*.test.js
