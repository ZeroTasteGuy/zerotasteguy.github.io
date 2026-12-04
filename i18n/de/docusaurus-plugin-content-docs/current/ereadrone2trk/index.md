---
sidebar_position: 1
title: "EreaDrone → VelociDrone"
description: "Der EreaDrone-zu-VelociDrone-Track-Konverter wandelt einen EreaDrone-Track in eine VelociDrone-.trk-Datei um, fügt ihn in eine Szene ein und gibt an, wie vorgegangen wird, wenn ein Download fehlschlägt."
translated_from: en
---

# EreaDrone → VelociDrone-Track-Konverter

Der [Streckenkonverter](/tools/ereadrone2trk/) wandelt eine Strecke aus dem EreaDrone-Simulator in eine VelociDrone-`.trk`-Datei um, sodass das Modell in VelociDrone trainiert werden kann. Er läuft direkt im Browser; es werden keine Daten hochgeladen.

<a className="button button--primary" href="/tools/ereadrone2trk/">Konverter öffnen</a>

:::Warnung Nur für den persönlichen Gebrauch
Die konvertierten Strecken dienen ausschließlich dem eigenen Training. Die `.trk`-Dateien dürfen nicht veröffentlicht oder geteilt werden: Die Strecke gehört ihrem Urheber. Viele Strecken, darunter auch die Strecke der FAI-Weltmeisterschaft 2026, sind in EreaDrone als nicht kopierbar gekennzeichnet.
:::

## Eine Aufzeichnung konvertieren

1. Enter the EreaDrone **track ID** (the number in the track's link, e.g. `2031`) or paste the link, and press **Load**. The page fetches the track and its models and converts it. The first time takes a little longer, because Python and its libraries (about 35 MB) are downloaded once; after that they come from your browser's cache.
2. **VelociDrone-Szene** auswählen und die Strecke mit **Skalierung**, **Gierwinkel** und **Versatz** einfügen. Die 3D-Vorschau wird dabei laufend aktualisiert.
3. **Name** und **Version** festlegen und anschließend auf **Download .trk** klicken.
4. Die Datei lässt sich in VelociDrone wie jede andere `.trk`-Trackdatei öffnen.

Es ist möglich, direkt auf eine Strecke zu verlinken: `maxd.ax/tools/ereadrone2trk/#2031` lädt die Strecke 2031. Die Seite speichert die Einstellungen für jede Strecke, und die Versionsnummer erhöht sich nach jedem Download um eins, sodass niemals zwei Dateien mit demselben Namen entstehen.

## Was entsteht

| EreaDrone | VelociDrone |
|---|---|
| Checkpoints in der Reihenfolge des Rennens | Unsichtbare Kontrollpunkte, deren Größe an die Toröffnung angepasst ist |
| Kostenlose Trigger-Ebenen | Unsichtbare Checkpoints mit der vollen Auslösegröße (15 × 10 m pro Skaleneinheit) |
| Torrahmen | Farbige Bausteine, jeweils einer pro Takt |
| Rampen und Brücken | Bausteine, die der Oberfläche des Decks folgen |
| Start- und Landeplätze | Orangefarbene und grüne Blöcke |
| Bodenmarkierungen | Flache rote und weiße Platten |
| Spawn | Startgitter auf der Startplattform, Blickrichtung Checkpoint 1. |

Stadionwände, Logos und Dekorationen werden weggelassen, da VelociDrone keine Grundlage zur Erstellung dieser Elemente hat.

## Platzieren der Strecke

Beide Spiele verwenden Unity, sodass Positionen und Drehungen 1:1 übernommen werden. Der Unterschied liegt im Raum um die Rennstrecke herum: Ein EreaDrone-Veranstaltungsort hat einen eigenen Boden, eine VelociDrone-Szene verfügt über einen eigenen Untergrund und Wände.

- **Szene**: Fußballstadion (8) oder Leere Szene – Tag (16) oder jede andere Szenen-ID.
- **Recentre** verschiebt zunächst die Mitte der Strecke zum Ursprung der Szene.
- **Yaw** dreht die gesamte Strecke um die vertikale Achse, **Offset** verschiebt sie anschließend (in Metern) und **Scale** vergrößert oder verkleinert alles: Tore, Plattformen und Entfernungen.
- Im **Football Stadium** liegt das Spielfeld bei y = −0,88 und erstreckt sich in z-Richtung auf etwa ±40 m zu jeder Seite. Die Vorschau zeigt dies durch gestrichelte Linien an.

Die **Strecke der FAI-Weltmeisterschaft 2026 (2031)** passt zum „Football Stadium“ mit dem Maßstab 1,18, einer Gierwinkelkorrektur von 81° und den Offsets −3,66, −0,88, 10,03. Die Seite schlägt diese Einstellungen vor, wenn diese Strecke geladen wird.

**Bodenmarkierungen** lassen sich deaktivieren, wodurch sich die Anzahl der Objekte deutlich reduziert (etwa 2.100 von 3.000 auf Track 2031), falls die Rechenleistung des PCs begrenzt ist.

## Wenn ein Download fehlschlägt

Die Seite lädt alles direkt von den Servern von EreaDrone. Falls das nicht funktioniert (Firewall, Werbeblocker oder Änderungen bei EreaDrone), können die Dateien manuell geladen und auf die Seite gezogen werden:

1. Datei `https://api.ereadrone.com/tracks/<id>.json` in einem neuen Tab öffnen und speichern (Strg+S).
2. Falls die Seite die Streckendaten ebenfalls nicht abrufen kann, die Datei `currenttrackdata.securedurl` aus diesem Ordner öffnen und ebenfalls speichern. Der Link ist nur etwa 30 Minuten lang gültig.
3. Die Modelle: Jeder Modellname in der Liste auf der Seite ist ein Download-Link. Alternativ kann die Strecke im [EreaDrone-Streckenvisualisierer](https://track-visualiser.ereadrone.com/) geöffnet, die Tastenkombination F12 gedrückt, die Registerkarte **Netzwerk** ausgewählt und die Seite neu geladen werden. Anschließend filtert man nach `.glb` und speichert jedes Modell per Rechtsklick → *In neuem Tab öffnen*.
4. Alle Dateien lassen sich auf einmal auf die Seite ziehen.

Ein als *kein Modell · einfacher Rahmen* dargestelltes Modell verfügt über keine Datei auf dem Server von EreaDrone; der Konverter erstellt dann einen einfachen Rahmen um die Öffnung herum.

## Funktionsweise

Der Konverter ist ein Python-Programm. Die Seite führt es im Browser mit [Pyodide](https://pyodide.org/) aus, sodass die Website und die Befehlszeilenversion exakt dieselbe `.trk`-Datei liefern.

- **Checkpoints**: Für jeden EreaDrone-Checkpoint wird die Öffnung des Tor-Modells im Modellkatalog nachgeschlagen, und dort wird ein unsichtbarer VelociDrone-Checkpoint platziert, der in die Richtung zeigt, in die geflogen wird.
- **Gates**: Das 3D-Modell des Tors wird in flache Platten zerlegt, und jede Stange wird zu einem Baustein in der Farbe ihres Materials. Die Tormodelle von EreaDrone werden gespiegelt gespeichert, was der Konverter rückgängig macht.
- **Veranstaltungsort**: Rampen werden entlang ihrer Mittellinie verfolgt und aus geneigten Streifen rekonstruiert, die Pads werden zu Kästchen, und die Bodenmarkierungen werden aus den Bodenschichten ausgelesen (rote Bahnen und weiße Linien).
- **Datei**: VelociDrone speichert Positionen in Zentimetern sowie Drehungen und Größen im Maßstab ×1000 und ×100 und verschlüsselt die Strecke (AES).

Der Quelltext ist auf [GitHub](https://github.com/ZeroTasteGuy/zerotasteguy.github.io/tree/main/static/ereadrone2trk/py) verfügbar. Das Programm läuft auch eigenständig:

```sh
pip install cryptography numpy DracoPy scikit-image scipy shapely
python3 ereadrone2trk.py trackdata.json ereadrone_catalog.json --glb-dir glb \
    --scale 1.18 --yaw 81 --offset=-3.66,-0.88,10.03
```
