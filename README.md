<h1 align="center">🕹️ Playbox Arcade</h1>

<p align="center">Nine browser games in one place, built with React and Three.js on a zero-dependency Python backend.</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/Three.js-3D-000000?logo=threedotjs" alt="Three.js" />
  <img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License" />
</p>

<p align="center">
  <img src="screenshots/home.jpg" alt="Playbox home page" width="900" />
</p>

## Highlights

- **Nine games** across board, arcade, reflex, sports, runner and creative categories
- **Leaderboards and play counts** stored in SQLite
- **Criss-Cross AI** powered by minimax, with easy, medium and hard levels
- **Drawing gallery** to save and delete your sketches
- **No API keys** and no Python packages to install

## Games

| Game | Description | Controls |
| --- | --- | --- |
| Criss-Cross | 3×3 board against the AI or a friend | Click a cell |
| Snake | Collect apples as the pace rises | Arrows / WASD |
| Floppy Bird | Fly between columns | Space, Up, W or click |
| Stack-Box | Drop slabs and trim the overhang | Space or click |
| House Builder | Drop floors from a swinging crane | Space or click |
| Drawing Pad | Brushes, shapes and templates | Mouse or touch |
| Bowling | Ten frames with hook spin | Pointer, Space, arrows / A D |
| Darts | Aim for triple 20s and bullseyes | Pointer or Space |
| Temple Run | 3D runner with coins and obstacles | Arrows / WASD, Space to jump, swipe |

## Screenshots

<table>
<tr>
<td align="center"><img src="screenshots/criss-cross.jpg" alt="Criss-Cross gameplay" width="280"><br>Criss-Cross</td>
<td align="center"><img src="screenshots/snake.jpg" alt="Snake gameplay" width="280"><br>Snake</td>
<td align="center"><img src="screenshots/floppy-bird.jpg" alt="Floppy Bird gameplay" width="280"><br>Floppy Bird</td>
</tr>
<tr>
<td align="center"><img src="screenshots/stack-box.jpg" alt="Stack-Box gameplay" width="280"><br>Stack-Box</td>
<td align="center"><img src="screenshots/house-builder.jpg" alt="House Builder gameplay" width="280"><br>House Builder</td>
<td align="center"><img src="screenshots/drawing-pad.jpg" alt="Drawing Pad gameplay" width="280"><br>Drawing Pad</td>
</tr>
<tr>
<td align="center"><img src="screenshots/bowling.jpg" alt="Bowling gameplay" width="280"><br>Bowling</td>
<td align="center"><img src="screenshots/darts.jpg" alt="Darts gameplay" width="280"><br>Darts</td>
<td align="center"><img src="screenshots/temple-run.jpg" alt="Temple Run gameplay" width="280"><br>Temple Run</td>
</tr>
</table>

## Getting started

### Prerequisites

- Python 3.11 or later
- Node.js 20.19+ or 22.12+, with npm

### Run

```bash
git clone https://github.com/dassoham292-tech/playbox-arcade.git
cd playbox-arcade
npm install
npm run build
python backend/server.py
```

Open <http://127.0.0.1:5050>.

### Development

Run these in two terminals. Vite forwards `/api` requests to the Python server.

```bash
python backend/server.py   # terminal 1
npm run dev                # terminal 2
```

Open the address that Vite prints. Type-check with `npm run lint`.

## Configuration

All settings are optional environment variables.

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` or `PYTHON_HOST` | `127.0.0.1` | Server address |
| `PORT` or `PYTHON_PORT` | `5050` | Server port |
| `ARCADE_DB_PATH` | `backend/arcade.db` | SQLite file (falls back to `/tmp` if `backend/` is read-only) |

## API reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `GET` | `/api/games` | Games with plays and best scores |
| `POST` | `/api/games/<id>/play` | Count a play |
| `GET` | `/api/scores?game=<id>&limit=<n>` | Scores (limit up to 100) |
| `POST` | `/api/scores` | Save a score |
| `POST` | `/api/criss-cross/move` | Get the AI's move |
| `GET`, `POST` | `/api/drawings` | List or save drawings |
| `DELETE` | `/api/drawings/<id>` | Delete a drawing |

## Project structure

```text
playbox-arcade/
├── backend/server.py    # HTTP API, SQLite and static file serving
├── screenshots/         # README images
├── src/
│   ├── assets/          # Covers, textures and 3D model
│   ├── components/      # Leaderboard, gallery and navigation
│   ├── games/           # One component per game
│   └── lib/             # API client, audio and Three.js helpers
├── package.json
└── vite.config.ts
```

## Rendering

- **Temple Run:** animated skinned runner, physical sky, GPU particles, parallax occlusion mapping, leaf translucency and cascaded shadow maps
- **Bowling:** clearcoat flake ball, planar lane reflections and instanced pins
- **Darts:** PBR normal and roughness maps

## Deployment notes

Keep `src/assets/` alongside `dist/`, because the server reads images and models from it.

> [!WARNING]
> The server has **no authentication** and allows requests from any origin. On a public host, anyone can submit scores and delete saved drawings. Add access control before sharing it.

## Credits

The runner model is the Mixamo "Soldier" from the three.js examples.

## License

[MIT](LICENSE) © 2026 Soham Kr. Das
