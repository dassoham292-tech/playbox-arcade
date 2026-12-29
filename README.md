# Playbox Arcade

Multi-game arcade platform with a **zero-dependency Python 3.11+ backend** (`backend/server.py`, SQLite + HTTP API + static serving) and a React + Vite + Three.js frontend. No API keys are required.

## Games & Features

- **Temple Run (3D / Three.js)** — articulated human explorer figure (`buildHumanExplorer`), ray-marched Parallax Occlusion Mapping (POM) on the gravel causeway, brick pillars, parapet walls, and obstacles, backlit leaf translucency (SSS) on canopy trees and ferns, and 3-cascade Cascaded Shadow Maps (CSM).
- **Criss-Cross** — 3×3 board vs Python AI (`POST /api/criss-cross/move`) or local player.
- **Snake, Floppy Bird, Stack-Box, House Builder, Bowling, Darts**
- **Drawing Pad** — persistent gallery saved via the Python SQLite backend.

## Rendering notes

- Temple Run: skinned, animated human (`src/assets/models/soldier.glb`, the Mixamo "Soldier" from the three.js examples), physical sky, GPU particles, POM, instancing, leaf translucency, CSM.
- Bowling: clearcoat flake ball, planar lane reflections, instanced pins.
- Darts: PBR normal/roughness maps on darts and metalwork.
- Images and models are served from `src/assets/` by `backend/server.py`, so keep that folder when deploying.

## Run Locally

### Option A: Production (Python only — `dist/` is pre-built)

```bash
python backend/server.py
```

Open `http://127.0.0.1:5050`.

### Option B: Development (Python backend + Vite HMR)

Terminal 1 (backend):
```bash
python backend/server.py
```

Terminal 2 (frontend):
```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal (`/api` requests proxy automatically to `http://127.0.0.1:5050`).

## Rebuild Frontend

```bash
npm run build
```
