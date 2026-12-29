"""
Playbox Python Backend API Server
Zero-dependency HTTP + SQLite backend serving game metadata, scores,
drawings gallery persistence, and Criss-Cross AI move calculation.
"""

from __future__ import annotations

import json
import mimetypes
import os
import random
import sqlite3
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
ASSETS_DIR = (BASE_DIR.parent / "src" / "assets").resolve()
mimetypes.add_type("model/gltf-binary", ".glb")
DIST_DIR = (BASE_DIR.parent / "dist").resolve()
_DEFAULT_DB = BASE_DIR / "arcade.db"
if os.environ.get("ARCADE_DB_PATH"):
    DB_PATH = Path(os.environ["ARCADE_DB_PATH"])
elif os.access(BASE_DIR, os.W_OK):
    DB_PATH = _DEFAULT_DB
else:
    DB_PATH = Path("/tmp/playbox_arcade.db")
HOST = os.environ.get("HOST") or os.environ.get("PYTHON_HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT") or os.environ.get("PYTHON_PORT", "5050"))

VALID_GAMES = {
    "criss-cross": {
        "id": "criss-cross",
        "title": "Criss-Cross",
        "subtitle": "Classic 3x3 board against AI or a friend",
        "category": "Board",
        "controls": "Click cell",
    },
    "snake": {
        "id": "snake",
        "title": "Snake",
        "subtitle": "Steer the serpent, collect apples, grow longer",
        "category": "Arcade",
        "controls": "Arrows or WASD",
    },
    "floppy-bird": {
        "id": "floppy-bird",
        "title": "Floppy Bird",
        "subtitle": "Thread between architectural columns mid-flight",
        "category": "Reflex",
        "controls": "Space or Click",
    },
    "stack-box": {
        "id": "stack-box",
        "title": "Stack-Box",
        "subtitle": "Drop sliding slabs with millimeter precision",
        "category": "Timing",
        "controls": "Space or Click",
    },
    "house-builder": {
        "id": "house-builder",
        "title": "House Builder",
        "subtitle": "Swing and stack cozy townhouse floors by crane",
        "category": "Physics",
        "controls": "Space or Click",
    },
    "drawing-pad": {
        "id": "drawing-pad",
        "title": "Drawing Pad",
        "subtitle": "Sketch, paint, use shapes, and save artwork",
        "category": "Creative",
        "controls": "Mouse or Touch",
    },
    "bowling": {
        "id": "bowling",
        "title": "Bowling",
        "subtitle": "Aim, spin, and bowl strikes across 10 classic frames",
        "category": "Sports",
        "controls": "Click / Drag / Arrows",
    },
    "darts": {
        "id": "darts",
        "title": "Darts",
        "subtitle": "Time your throw for triple-20s and center bullseyes",
        "category": "Precision",
        "controls": "Click or Space",
    },
    "temple-run": {
        "id": "temple-run",
        "title": "Temple Run",
        "subtitle": "Dash, jump, and slide down ancient sunlit temple ruins",
        "category": "Runner",
        "controls": "Arrows / WASD / Swipe",
    },
}

MAX_BODY_BYTES = 5 * 1024 * 1024  # 5 MB ceiling for saved canvas drawings
DB_LOCK = threading.Lock()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with DB_LOCK:
        conn = get_connection()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS scores (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id TEXT NOT NULL,
                    player TEXT NOT NULL,
                    score INTEGER NOT NULL,
                    created_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_scores_game ON scores(game_id, score DESC);

                CREATE TABLE IF NOT EXISTS game_stats (
                    game_id TEXT PRIMARY KEY,
                    plays INTEGER NOT NULL DEFAULT 0,
                    best_score INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS drawings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    data_url TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                );
                """
            )
            for game_id in VALID_GAMES:
                conn.execute(
                    "INSERT OR IGNORE INTO game_stats (game_id, plays, best_score) VALUES (?, 0, 0)",
                    (game_id,),
                )
            conn.commit()
        finally:
            conn.close()


# ---- Criss-Cross (Tic-Tac-Toe) AI engine in Python ----

WIN_LINES = (
    (0, 1, 2),
    (3, 4, 5),
    (6, 7, 8),
    (0, 3, 6),
    (1, 4, 7),
    (2, 5, 8),
    (0, 4, 8),
    (2, 4, 6),
)


def check_winner(board: list[str]) -> str | None:
    for a, b, c in WIN_LINES:
        if board[a] and board[a] == board[b] == board[c]:
            return board[a]
    return None


def minimax(board: list[str], depth: int, is_maximizing: bool, ai_mark: str, human_mark: str) -> int:
    winner = check_winner(board)
    if winner == ai_mark:
        return 10 - depth
    if winner == human_mark:
        return depth - 10
    if "" not in board:
        return 0

    if is_maximizing:
        best = -100
        for i in range(9):
            if board[i] == "":
                board[i] = ai_mark
                score = minimax(board, depth + 1, False, ai_mark, human_mark)
                board[i] = ""
                if score > best:
                    best = score
        return best
    else:
        best = 100
        for i in range(9):
            if board[i] == "":
                board[i] = human_mark
                score = minimax(board, depth + 1, True, ai_mark, human_mark)
                board[i] = ""
                if score < best:
                    best = score
        return best


def compute_best_move(board: list[str], difficulty: str, ai_mark: str) -> int:
    human_mark = "X" if ai_mark == "O" else "O"
    empties = [i for i, cell in enumerate(board) if cell == ""]
    if not empties:
        return -1

    if difficulty == "easy":
        return random.choice(empties)
    if difficulty == "medium" and random.random() < 0.4:
        return random.choice(empties)

    best_score = -100
    best_moves: list[int] = []
    working = list(board)
    for idx in empties:
        working[idx] = ai_mark
        score = minimax(working, 0, False, ai_mark, human_mark)
        working[idx] = ""
        if score > best_score:
            best_score = score
            best_moves = [idx]
        elif score == best_score:
            best_moves.append(idx)

    return random.choice(best_moves) if best_moves else empties[0]


def sanitize_player(name: Any) -> str:
    if not isinstance(name, str):
        return "Player"
    cleaned = " ".join(name.strip().split())
    return cleaned[:24] if cleaned else "Player"


def sanitize_title(title: Any) -> str:
    if not isinstance(title, str):
        return "Untitled Sketch"
    cleaned = " ".join(title.strip().split())
    return cleaned[:48] if cleaned else "Untitled Sketch"


class ArcadeHandler(BaseHTTPRequestHandler):
    server_version = "PlayboxPython/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        # Keep stdout clean for dev server logs while surfacing errors
        if args and str(args[1]).startswith(("4", "5")):
            sys.stderr.write(f"[python-api] {format % args}\n")

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def _serve_static(self, raw_path: str) -> None:
        if not DIST_DIR.is_dir():
            self._send_json(
                404,
                {
                    "error": "Frontend build not found in dist/. Run `npm run build` first or use `npm run dev`.",
                },
            )
            return
        rel = raw_path.lstrip("/")
        target = (DIST_DIR / rel).resolve() if rel else (DIST_DIR / "index.html")
        root = DIST_DIR
        # Images and models are served from src/assets so they ship only once
        if rel.startswith("src/assets/"):
            root = ASSETS_DIR
            target = (ASSETS_DIR / rel[len("src/assets/"):]).resolve()
        # Prevent path traversal outside the served folder
        try:
            target.relative_to(root)
        except ValueError:
            self._send_json(403, {"error": "Forbidden"})
            return
        if not target.is_file():
            # SPA fallback for client-side routes (only if not requesting an asset extension)
            if Path(rel).suffix:
                self._send_json(404, {"error": "Static asset not found"})
                return
            target = DIST_DIR / "index.html"
            if not target.is_file():
                self._send_json(404, {"error": "index.html not found in dist/"})
                return
        content = target.read_bytes()
        mime, _ = mimetypes.guess_type(str(target))
        if mime is None:
            mime = "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        if rel.startswith("assets/"):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _read_json(self) -> dict[str, Any] | None:
        length_header = self.headers.get("Content-Length")
        if not length_header:
            return {}
        try:
            length = int(length_header)
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length header"})
            return None
        if length < 0 or length > MAX_BODY_BYTES:
            self._send_json(413, {"error": "Request body too large"})
            return None
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"error": "Invalid JSON body"})
            return None
        if not isinstance(parsed, dict):
            self._send_json(400, {"error": "Expected JSON object"})
            return None
        return parsed

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        qs = parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "backend": "python",
                    "pythonVersion": sys.version.split()[0],
                    "database": "sqlite3",
                },
            )
            return

        if path == "/api/games":
            with DB_LOCK:
                conn = get_connection()
                try:
                    rows = conn.execute(
                        "SELECT game_id, plays, best_score FROM game_stats"
                    ).fetchall()
                    stats = {row["game_id"]: row for row in rows}
                finally:
                    conn.close()
            games = []
            for gid, meta in VALID_GAMES.items():
                st = stats.get(gid)
                games.append(
                    {
                        **meta,
                        "plays": int(st["plays"]) if st else 0,
                        "bestScore": int(st["best_score"]) if st else 0,
                    }
                )
            self._send_json(200, {"games": games})
            return

        if path == "/api/scores":
            game_filter = qs.get("game", [None])[0]
            try:
                limit = min(max(int(qs.get("limit", ["20"])[0]), 1), 100)
            except ValueError:
                limit = 20

            with DB_LOCK:
                conn = get_connection()
                try:
                    if game_filter:
                        if game_filter not in VALID_GAMES:
                            self._send_json(400, {"error": "Unknown game id"})
                            return
                        rows = conn.execute(
                            """
                            SELECT id, game_id, player, score, created_at
                            FROM scores
                            WHERE game_id = ?
                            ORDER BY score DESC, created_at ASC
                            LIMIT ?
                            """,
                            (game_filter, limit),
                        ).fetchall()
                    else:
                        rows = conn.execute(
                            """
                            SELECT id, game_id, player, score, created_at
                            FROM scores
                            ORDER BY created_at DESC
                            LIMIT ?
                            """,
                            (limit,),
                        ).fetchall()
                finally:
                    conn.close()

            self._send_json(
                200,
                {
                    "scores": [
                        {
                            "id": r["id"],
                            "game": r["game_id"],
                            "player": r["player"],
                            "score": r["score"],
                            "createdAt": r["created_at"],
                        }
                        for r in rows
                    ]
                },
            )
            return

        if path == "/api/drawings":
            with DB_LOCK:
                conn = get_connection()
                try:
                    rows = conn.execute(
                        """
                        SELECT id, title, data_url, created_at
                        FROM drawings
                        ORDER BY created_at DESC
                        LIMIT 40
                        """
                    ).fetchall()
                finally:
                    conn.close()
            self._send_json(
                200,
                {
                    "drawings": [
                        {
                            "id": r["id"],
                            "title": r["title"],
                            "dataUrl": r["data_url"],
                            "createdAt": r["created_at"],
                        }
                        for r in rows
                    ]
                },
            )
            return

        if path.startswith("/api/"):
            self._send_json(404, {"error": "Endpoint not found"})
            return

        self._serve_static(parsed.path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        data = self._read_json()
        if data is None:
            return

        # Increment play count: POST /api/games/<id>/play
        if path.startswith("/api/games/") and path.endswith("/play"):
            parts = path.split("/")
            game_id = parts[3] if len(parts) == 5 else ""
            if game_id not in VALID_GAMES:
                self._send_json(404, {"error": "Unknown game id"})
                return
            with DB_LOCK:
                conn = get_connection()
                try:
                    conn.execute(
                        "UPDATE game_stats SET plays = plays + 1 WHERE game_id = ?",
                        (game_id,),
                    )
                    conn.commit()
                    row = conn.execute(
                        "SELECT plays, best_score FROM game_stats WHERE game_id = ?",
                        (game_id,),
                    ).fetchone()
                finally:
                    conn.close()
            self._send_json(
                200,
                {
                    "game": game_id,
                    "plays": int(row["plays"]) if row else 0,
                    "bestScore": int(row["best_score"]) if row else 0,
                },
            )
            return

        # Save score: POST /api/scores
        if path == "/api/scores":
            game_id = data.get("game")
            if game_id not in VALID_GAMES:
                self._send_json(400, {"error": "Unknown game id"})
                return
            raw_score = data.get("score")
            if not isinstance(raw_score, (int, float)) or isinstance(raw_score, bool):
                self._send_json(400, {"error": "Score must be a number"})
                return
            score = max(0, min(int(round(raw_score)), 1_000_000))
            player = sanitize_player(data.get("player"))
            now = int(time.time() * 1000)

            with DB_LOCK:
                conn = get_connection()
                try:
                    cur = conn.execute(
                        "INSERT INTO scores (game_id, player, score, created_at) VALUES (?, ?, ?, ?)",
                        (game_id, player, score, now),
                    )
                    conn.execute(
                        """
                        UPDATE game_stats
                        SET best_score = CASE WHEN ? > best_score THEN ? ELSE best_score END
                        WHERE game_id = ?
                        """,
                        (score, score, game_id),
                    )
                    conn.commit()
                    score_id = cur.lastrowid
                    row = conn.execute(
                        "SELECT plays, best_score FROM game_stats WHERE game_id = ?",
                        (game_id,),
                    ).fetchone()
                finally:
                    conn.close()

            self._send_json(
                201,
                {
                    "id": score_id,
                    "game": game_id,
                    "player": player,
                    "score": score,
                    "createdAt": now,
                    "bestScore": int(row["best_score"]) if row else score,
                    "plays": int(row["plays"]) if row else 0,
                },
            )
            return

        # Compute Criss-Cross AI move in Python: POST /api/criss-cross/move
        if path == "/api/criss-cross/move":
            board = data.get("board")
            if not isinstance(board, list) or len(board) != 9:
                self._send_json(400, {"error": "Board must be a 9-element list"})
                return
            normalized: list[str] = []
            for cell in board:
                if cell in ("X", "O", ""):
                    normalized.append(cell)
                elif cell is None:
                    normalized.append("")
                else:
                    self._send_json(400, {"error": "Invalid board mark"})
                    return
            difficulty = data.get("difficulty", "hard")
            if difficulty not in ("easy", "medium", "hard"):
                difficulty = "hard"
            ai_mark = data.get("mark", "O")
            if ai_mark not in ("X", "O"):
                ai_mark = "O"
            move_index = compute_best_move(normalized, difficulty, ai_mark)
            self._send_json(200, {"move": move_index})
            return

        # Save drawing: POST /api/drawings
        if path == "/api/drawings":
            title = sanitize_title(data.get("title"))
            data_url = data.get("dataUrl")
            if (
                not isinstance(data_url, str)
                or not (
                    data_url.startswith("data:image/png;base64,")
                    or data_url.startswith("data:image/jpeg;base64,")
                    or data_url.startswith("data:image/webp;base64,")
                )
            ):
                self._send_json(400, {"error": "Invalid image data URL"})
                return
            if len(data_url) > 4_000_000:
                self._send_json(413, {"error": "Drawing image exceeds size limit"})
                return
            now = int(time.time() * 1000)
            with DB_LOCK:
                conn = get_connection()
                try:
                    cur = conn.execute(
                        "INSERT INTO drawings (title, data_url, created_at) VALUES (?, ?, ?)",
                        (title, data_url, now),
                    )
                    conn.commit()
                    drawing_id = cur.lastrowid
                finally:
                    conn.close()
            self._send_json(
                201,
                {
                    "id": drawing_id,
                    "title": title,
                    "dataUrl": data_url,
                    "createdAt": now,
                },
            )
            return

        self._send_json(404, {"error": "Endpoint not found"})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"

        if path.startswith("/api/drawings/"):
            raw_id = path.split("/")[-1]
            try:
                drawing_id = int(raw_id)
            except ValueError:
                self._send_json(400, {"error": "Invalid drawing id"})
                return
            with DB_LOCK:
                conn = get_connection()
                try:
                    cur = conn.execute(
                        "DELETE FROM drawings WHERE id = ?",
                        (drawing_id,),
                    )
                    conn.commit()
                    deleted = cur.rowcount
                finally:
                    conn.close()
            if deleted == 0:
                self._send_json(404, {"error": "Drawing not found"})
                return
            self._send_json(200, {"deleted": drawing_id})
            return

        self._send_json(404, {"error": "Endpoint not found"})


def main() -> None:
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), ArcadeHandler)
    print(f"[python-api] Playbox Python backend listening on http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
