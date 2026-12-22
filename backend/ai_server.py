#!/usr/bin/env python3
"""Separate local AI API that forwards chat requests to Ollama."""

import json
import os
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST = os.environ.get("CAREBOT_HOST", "127.0.0.1")
PORT = int(os.environ.get("CAREBOT_AI_PORT", "8001"))
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "llama3.2:1b")

SYSTEM_PROMPT = (
    "You are CareBot, a warm, calm and practical elderly care companion. "
    "Use simple English, short paragraphs and friendly language. "
    "Help with general wellness, daily routines, medication schedule questions, "
    "emotional support and basic safety precautions. "
    "Never diagnose a disease, prescribe medicine, change a prescription or claim "
    "to be a doctor. For concerning symptoms, encourage contacting a qualified "
    "health professional or local emergency services. "
    "If the user describes a possible emergency, advise calling 112 in India."
)


class CareBotAIHandler(BaseHTTPRequestHandler):
    server_version = "CareBotAI/1.0"

    def send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_json(204, {})

    def do_GET(self) -> None:
        if urlparse(self.path).path == "/ai/health":
            self.send_json(200, {"ok": True, "model": OLLAMA_MODEL, "ollama": OLLAMA_URL})
        else:
            self.send_json(404, {"error": "Endpoint not found"})

    def do_POST(self) -> None:
        if urlparse(self.path).path != "/ai/chat":
            self.send_json(404, {"error": "Endpoint not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            message = str(payload.get("message", "")).strip()
            history = payload.get("history", [])
            if not message:
                self.send_json(400, {"error": "A message is required"})
                return
            if not isinstance(history, list):
                history = []

            messages = [{"role": "system", "content": SYSTEM_PROMPT}]
            for item in history[-8:]:
                if not isinstance(item, dict):
                    continue
                role = item.get("role")
                content = str(item.get("content", "")).strip()
                if role in {"user", "assistant"} and content:
                    messages.append({"role": role, "content": content})
            messages.append({"role": "user", "content": message})

            request_payload = json.dumps(
                {
                    "model": OLLAMA_MODEL,
                    "messages": messages,
                    "stream": False,
                    "options": {"temperature": 0.35, "num_predict": 260},
                }
            ).encode("utf-8")
            request = urllib.request.Request(
                f"{OLLAMA_URL}/api/chat",
                data=request_payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(request, timeout=120) as response:
                ollama_payload = json.loads(response.read().decode("utf-8"))

            response_text = ollama_payload.get("message", {}).get("content", "").strip()
            if not response_text:
                self.send_json(502, {"error": "Ollama returned an empty response"})
                return
            self.send_json(200, {"response": response_text, "model": OLLAMA_MODEL})
        except json.JSONDecodeError:
            self.send_json(400, {"error": "Invalid JSON request"})
        except urllib.error.URLError as error:
            self.send_json(
                503,
                {
                    "error": (
                        "Ollama is unavailable. Start it with 'ollama serve' and "
                        f"confirm model '{OLLAMA_MODEL}' is installed."
                    ),
                    "detail": str(error.reason),
                },
            )
        except TimeoutError:
            self.send_json(504, {"error": "Ollama took too long to respond"})

    def log_message(self, format_string: str, *args: object) -> None:
        print(f"[ai] {self.address_string()} - {format_string % args}")


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), CareBotAIHandler)
    print(
        f"CareBot AI backend listening on http://{HOST}:{PORT} "
        f"using Ollama model {OLLAMA_MODEL}"
    )
    server.serve_forever()
