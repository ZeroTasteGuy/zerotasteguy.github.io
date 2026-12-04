---
sidebar_position: 1
title: EreaDrone → VelociDrone
description: How the EreaDrone to VelociDrone track converter turns an EreaDrone track into a VelociDrone .trk, how to place it in a scene, and what to do when a download fails.
---

# EreaDrone → VelociDrone track converter

The [track converter](/tools/ereadrone2trk/) turns a track from the EreaDrone simulator into a VelociDrone `.trk` file, so you can train it in VelociDrone. It runs in your browser: nothing is uploaded anywhere.

<a className="button button--primary" href="/tools/ereadrone2trk/">Open the converter</a>

:::warning Personal training only
Converted tracks are for your own training. Don't publish or share the `.trk` files: the track belongs to its author. Many tracks, including the 2026 FAI World Championship track, are marked as not copyable in EreaDrone.
:::

## Convert a track

1. Enter the EreaDrone **track ID** (the number in the track's link, e.g. `2031`) or paste the link, and press **Load**. The page fetches the track and its models and converts it. The first time takes a little longer, because Python and its libraries (about 35 MB) are downloaded once; after that they come from your browser's cache.
2. Pick the **VelociDrone scene** and place the track in it with **scale**, **yaw** and **offset**. The 3D preview updates as you go.
3. Set the **name** and **version**, then press **Download .trk**.
4. Open the file in VelociDrone like any other `.trk` track.

You can link straight to a track: `maxd.ax/tools/ereadrone2trk/#2031` loads track 2031. The page remembers your settings for every track, and the version goes up by one after each download, so you never get two files with the same name.

## What gets built

| EreaDrone | VelociDrone |
|---|---|
| Checkpoints, in race order | Invisible checkpoints, sized to the gate opening |
| Free trigger planes | Invisible checkpoints with the full trigger size (15 × 10 m per scale unit) |
| Gate frames | Coloured building blocks, one per bar |
| Ramps and bridges | Building blocks following the deck surface |
| Take-off and landing pads | Orange and green blocks |
| Floor markings | Flat red and white plates |
| Spawn | Start grid on the take-off pad, facing checkpoint 1 |

Stadium walls, logos and decorations are left out: VelociDrone has nothing to build them from.

## Placing the track

Both games use Unity, so positions and rotations carry over 1:1. What differs is the space around the track: an EreaDrone venue has its own floor, a VelociDrone scene has its own ground and walls.

- **Scene**: Football Stadium (8) or Empty Scene Day (16), or any other scene ID.
- **Recentre** moves the middle of the track to the scene's origin first.
- **Yaw** turns the whole track around the vertical axis, **offset** moves it (in metres) after that, and **scale** makes everything bigger or smaller: gates, platforms and distances.
- In **Football Stadium** the pitch is at y = −0.88 and is usable about ±40 m to each side in z. The preview shows this as dashed lines.

The **2026 FAI World Championship track (2031)** fits Football Stadium with scale 1.18, yaw 81° and offset −3.66, −0.88, 10.03. The page suggests these settings when you load that track.

**Floor markings** can be switched off. That saves a lot of objects (about 2,100 of 3,000 on track 2031) if your PC struggles.

## When a download fails

The page loads everything straight from EreaDrone's servers. If that doesn't work (a firewall, an ad blocker, or EreaDrone changes something), you can load the files by hand and drop them onto the page:

1. Open `https://api.ereadrone.com/tracks/<id>.json` in a new tab and save it (Ctrl+S).
2. If the page can't fetch the track data either, open the `currenttrackdata.securedurl` from that file and save that too. The link is only valid for about 30 minutes.
3. The models: each model name in the list on the page is a download link. Or open the track in the [EreaDrone track visualiser](https://track-visualiser.ereadrone.com/), press F12, open the **Network** tab and reload, filter for `.glb`, and save each one with right-click → *Open in new tab*.
4. Drop all files onto the page at once.

A model shown as *no model · simple frame* has no file on EreaDrone's server; the converter then builds a plain frame around the opening.

## How it works

The converter is a Python program. The page runs it in your browser with [Pyodide](https://pyodide.org/), so the website and the command line version give exactly the same `.trk`.

- **Checkpoints**: for each EreaDrone checkpoint the gate model's opening is looked up in the model catalogue, and an invisible VelociDrone checkpoint is put there, facing the direction you fly through.
- **Gates**: the gate's 3D model is split into flat panels, and each bar becomes a building block in the colour of its material. EreaDrone's gate models are stored mirrored, which the converter undoes.
- **Venue**: ramps are followed along their centre line and rebuilt from tilted strips, the pads become boxes, and the floor markings are read from the floor's layers (red lanes and white lines).
- **File**: VelociDrone stores positions in centimetres and rotations and sizes ×1000 and ×100, and encrypts the track (AES).

The source is on [GitHub](https://github.com/ZeroTasteGuy/zerotasteguy.github.io/tree/main/static/ereadrone2trk/py). It also runs on its own:

```sh
pip install cryptography numpy DracoPy scikit-image scipy shapely
python3 ereadrone2trk.py trackdata.json ereadrone_catalog.json --glb-dir glb \
    --scale 1.18 --yaw 81 --offset=-3.66,-0.88,10.03
```
