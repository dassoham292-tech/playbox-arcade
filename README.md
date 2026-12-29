## Playbox Arcade

Multi-game arcade platform with a zero-dependency Python 3.11+ backend (backend/server.py, SQLite + HTTP API + static serving) and a React + Vite + Three.js frontend. No API keys are required.

## Game Covers

Cover art for each game (not gameplay screenshots).
<table>
<tr>
<td align="center"><img src="src/assets/images/cover_temple_run_1798462705221.jpg" alt="Temple Run cover art" width="260"><br>Temple Run</td>
<td align="center"><img src="src/assets/images/cover_criss_cross_1798460550685.jpg" alt="Criss-Cross cover art" width="260"><br>Criss-Cross</td>
<td align="center"><img src="src/assets/images/cover_snake_game_1798460552602.jpg" alt="Snake cover art" width="260"><br>Snake</td>
</tr>
<tr>
<td align="center"><img src="src/assets/images/cover_floppy_bird_1798460552463.jpg" alt="Floppy Bird cover art" width="260"><br>Floppy Bird</td>
<td align="center"><img src="src/assets/images/cover_stack_box_1798460552074.jpg" alt="Stack-Box cover art" width="260"><br>Stack-Box</td>
<td align="center"><img src="src/assets/images/cover_house_builder_1798460553305.jpg" alt="House Builder cover art" width="260"><br>House Builder</td>
</tr>
<tr>
<td align="center"><img src="src/assets/images/cover_bowling_1798462703742.jpg" alt="Bowling cover art" width="260"><br>Bowling</td>
<td align="center"><img src="src/assets/images/cover_darts_1798462704312.jpg" alt="Darts cover art" width="260"><br>Darts</td>
<td align="center"><img src="src/assets/images/cover_drawing_pad_1798460553195.jpg" alt="Drawing Pad cover art" width="260"><br>Drawing Pad</td>
</tr>
</table>

## Screenshots

Playbox home page with all games

<table> <tr> <td align="center"><img src="screenshots/criss-cross.jpg" alt="Criss-Cross gameplay" width="400"><br>Criss-Cross</td> <td align="center"><img src="screenshots/snake.jpg" alt="Snake gameplay" width="400"><br>Snake</td> </tr> <tr> <td align="center"><img src="screenshots/floppy-bird.jpg" alt="Floppy Bird gameplay" width="400"><br>Floppy Bird</td> <td align="center"><img src="screenshots/stack-box.jpg" alt="Stack-Box gameplay" width="400"><br>Stack-Box</td> </tr> <tr> <td align="center"><img src="screenshots/house-builder.jpg" alt="House Builder gameplay" width="400"><br>House Builder</td> <td align="center"><img src="screenshots/drawing-pad.jpg" alt="Drawing Pad gameplay" width="400"><br>Drawing Pad</td> </tr> <tr> <td align="center"><img src="screenshots/bowling.jpg" alt="Bowling gameplay" width="400"><br>Bowling</td> <td align="center"><img src="screenshots/darts.jpg" alt="Darts gameplay" width="400"><br>Darts</td> </tr> <tr> <td align="center"><img src="screenshots/temple-run.jpg" alt="Temple Run gameplay" width="400"><br>Temple Run</td> </tr> </table>

## Games & Features
- Temple Run (3D / Three.js) — articulated human explorer figure (buildHumanExplorer), ray-marched Parallax Occlusion Mapping (POM) on the gravel causeway, brick pillars, parapet walls, and obstacles, backlit leaf translucency (SSS) on canopy trees and ferns, and 3-cascade Cascaded Shadow Maps (CSM).
- Criss-Cross — 3×3 board vs Python AI (POST /api/criss-cross/move) or local player.
- Snake, Floppy Bird, Stack-Box, House Builder, Bowling, Darts
- Drawing Pad — persistent gallery saved via the Python SQLite backend.

## Rendering notes
- Temple Run: skinned, animated human (src/assets/models/soldier.glb, the Mixamo "Soldier" from the three.js examples), physical sky, GPU particles, POM, instancing, leaf translucency, CSM.
- Bowling: clearcoat flake ball, planar lane reflections, instanced pins.
- Darts: PBR normal/roughness maps on darts and metalwork.
- Images and models are served from src/assets/ by backend/server.py, so keep that folder when deploying.

## Run Locally

Needs Python 3.11+ and Node.js.

bash
npm install
npm run build
python backend/server.py

Open http://127.0.0.1:5050
