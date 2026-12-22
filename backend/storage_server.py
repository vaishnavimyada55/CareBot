#!/usr/bin/env python3
"""Local SQLite storage API for CareBot."""

import json
import os
import sqlite3
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

HOST = os.environ.get("CAREBOT_HOST", "127.0.0.1")
PORT = int(os.environ.get("CAREBOT_STORAGE_PORT", "8000"))
DB_PATH = Path(os.environ.get("CAREBOT_DB", Path(__file__).with_name("carebot.db")))


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS contacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                relationship TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS medications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                dosage TEXT NOT NULL,
                time TEXT NOT NULL,
                taken INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                title TEXT NOT NULL,
                detail TEXT NOT NULL,
                severity TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )

        if connection.execute("SELECT COUNT(*) FROM contacts").fetchone()[0] == 0:
            connection.execute(
                "INSERT INTO contacts (name, phone, relationship, created_at) VALUES (?, ?, ?, ?)",
                ("Sarah", "+91 98765 43210", "Daughter", utc_now()),
            )

        if connection.execute("SELECT COUNT(*) FROM medications").fetchone()[0] == 0:
            connection.execute(
                "INSERT INTO medications (name, dosage, time, taken, created_at) VALUES (?, ?, ?, 0, ?)",
                ("Morning vitamins", "1 tablet", "08:00", utc_now()),
            )

        if connection.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0:
            connection.execute(
                "INSERT INTO events (event_type, title, detail, severity, created_at) VALUES (?, ?, ?, ?, ?)",
                (
                    "system",
                    "CareBot is ready",
                    "Local care dashboard and private storage are active.",
                    "info",
                    utc_now(),
                ),
            )


def serialize_row(row: sqlite3.Row) -> dict:
    return {key: row[key] for key in row.keys()}


class CareBotStorageHandler(BaseHTTPRequestHandler):
    server_version = "CareBotStorage/1.0"

    def send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_json(204, {})

    def read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            raise ValueError("A JSON request body is required")
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("The JSON body must be an object")
        return payload

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        try:
            if path == "/api/health":
                self.send_json(200, {"ok": True, "storage": "sqlite"})
            elif path == "/api/contacts":
                with connect() as connection:
                    rows = connection.execute(
                        "SELECT id, name, phone, relationship FROM contacts ORDER BY id"
                    ).fetchall()
                self.send_json(200, {"contacts": [serialize_row(row) for row in rows]})
            elif path == "/api/medications":
                with connect() as connection:
                    rows = connection.execute(
                        "SELECT id, name, dosage, time, taken FROM medications ORDER BY time, id"
                    ).fetchall()
                medications = []
                for row in rows:
                    item = serialize_row(row)
                    item["taken"] = bool(item["taken"])
                    medications.append(item)
                self.send_json(200, {"medications": medications})
            elif path == "/api/events":
                with connect() as connection:
                    rows = connection.execute(
                        "SELECT id, event_type, title, detail, severity, created_at "
                        "FROM events ORDER BY id DESC LIMIT 100"
                    ).fetchall()
                self.send_json(200, {"events": [serialize_row(row) for row in rows]})
            else:
                self.send_json(404, {"error": "Endpoint not found"})
        except sqlite3.Error as error:
            self.send_json(500, {"error": f"Database error: {error}"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        try:
            payload = self.read_json()
            if path == "/api/contacts":
                name = str(payload.get("name", "")).strip()
                phone = str(payload.get("phone", "")).strip()
                relationship = str(payload.get("relationship", "")).strip()
                if not name or not phone or not relationship:
                    self.send_json(400, {"error": "Name, phone and relationship are required"})
                    return
                with connect() as connection:
                    cursor = connection.execute(
                        "INSERT INTO contacts (name, phone, relationship, created_at) VALUES (?, ?, ?, ?)",
                        (name, phone, relationship, utc_now()),
                    )
                    row = connection.execute(
                        "SELECT id, name, phone, relationship FROM contacts WHERE id = ?",
                        (cursor.lastrowid,),
                    ).fetchone()
                self.send_json(201, {"contact": serialize_row(row)})
            elif path == "/api/medications":
                name = str(payload.get("name", "")).strip()
                dosage = str(payload.get("dosage", "")).strip()
                time = str(payload.get("time", "")).strip()
                if not name or not dosage or not time:
                    self.send_json(400, {"error": "Name, dosage and time are required"})
                    return
                with connect() as connection:
                    cursor = connection.execute(
                        "INSERT INTO medications (name, dosage, time, taken, created_at) "
                        "VALUES (?, ?, ?, 0, ?)",
                        (name, dosage, time, utc_now()),
                    )
                    row = connection.execute(
                        "SELECT id, name, dosage, time, taken FROM medications WHERE id = ?",
                        (cursor.lastrowid,),
                    ).fetchone()
                item = serialize_row(row)
                item["taken"] = bool(item["taken"])
                self.send_json(201, {"medication": item})
            elif path == "/api/events":
                event_type = str(payload.get("event_type", "")).strip()
                title = str(payload.get("title", "")).strip()
                detail = str(payload.get("detail", "")).strip()
                severity = str(payload.get("severity", "info")).strip()
                if severity not in {"info", "warning", "critical"}:
                    severity = "info"
                if not event_type or not title or not detail:
                    self.send_json(400, {"error": "Event type, title and detail are required"})
                    return
                with connect() as connection:
                    cursor = connection.execute(
                        "INSERT INTO events (event_type, title, detail, severity, created_at) "
                        "VALUES (?, ?, ?, ?, ?)",
                        (event_type, title, detail, severity, utc_now()),
                    )
                    row = connection.execute(
                        "SELECT id, event_type, title, detail, severity, created_at "
                        "FROM events WHERE id = ?",
                        (cursor.lastrowid,),
                    ).fetchone()
                self.send_json(201, {"event": serialize_row(row)})
            else:
                self.send_json(404, {"error": "Endpoint not found"})
        except (json.JSONDecodeError, ValueError) as error:
            self.send_json(400, {"error": str(error)})
        except sqlite3.Error as error:
            self.send_json(500, {"error": f"Database error: {error}"})

    def do_PATCH(self) -> None:
        path = urlparse(self.path).path
        try:
            payload = self.read_json()
            if path.startswith("/api/medications/"):
                medication_id = int(path.rsplit("/", 1)[-1])
                if "taken" not in payload:
                    self.send_json(400, {"error": "The taken field is required"})
                    return
                with connect() as connection:
                    connection.execute(
                        "UPDATE medications SET taken = ? WHERE id = ?",
                        (1 if bool(payload["taken"]) else 0, medication_id),
                    )
                    row = connection.execute(
                        "SELECT id, name, dosage, time, taken FROM medications WHERE id = ?",
                        (medication_id,),
                    ).fetchone()
                if row is None:
                    self.send_json(404, {"error": "Medication not found"})
                    return
                item = serialize_row(row)
                item["taken"] = bool(item["taken"])
                self.send_json(200, {"medication": item})
            else:
                self.send_json(404, {"error": "Endpoint not found"})
        except (json.JSONDecodeError, ValueError) as error:
            self.send_json(400, {"error": str(error)})
        except sqlite3.Error as error:
            self.send_json(500, {"error": f"Database error: {error}"})

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        try:
            if path.startswith("/api/contacts/"):
                item_id = int(path.rsplit("/", 1)[-1])
                with connect() as connection:
                    cursor = connection.execute("DELETE FROM contacts WHERE id = ?", (item_id,))
                if cursor.rowcount == 0:
                    self.send_json(404, {"error": "Contact not found"})
                    return
                self.send_json(200, {"ok": True})
            elif path.startswith("/api/medications/"):
                item_id = int(path.rsplit("/", 1)[-1])
                with connect() as connection:
                    cursor = connection.execute("DELETE FROM medications WHERE id = ?", (item_id,))
                if cursor.rowcount == 0:
                    self.send_json(404, {"error": "Medication not found"})
                    return
                self.send_json(200, {"ok": True})
            else:
                self.send_json(404, {"error": "Endpoint not found"})
        except ValueError:
            self.send_json(400, {"error": "Invalid item ID"})
        except sqlite3.Error as error:
            self.send_json(500, {"error": f"Database error: {error}"})

    def log_message(self, format_string: str, *args: object) -> None:
        print(f"[storage] {self.address_string()} - {format_string % args}")


if __name__ == "__main__":
    initialize_database()
    server = ThreadingHTTPServer((HOST, PORT), CareBotStorageHandler)
    print(f"CareBot storage backend listening on http://{HOST}:{PORT}")
    server.serve_forever()
