#!/usr/bin/env python3
"""
Servidor local liviano para el Panel Diario de Ofertas Steam.
Sirve el panel en http://localhost:8765 y expone POST /api/refresh
para actualizar los precios en vivo desde el botón del navegador.
"""

from __future__ import annotations

import json
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from update_deals import update_deals

BASE_DIR = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "8765"))


class PanelHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def do_POST(self) -> None:
        if self.path == "/api/refresh":
            try:
                payload = update_deals()
                body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as exc:
                err = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(500)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)
            return

        self.send_error(404, "Endpoint no encontrado")


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", PORT), PanelHandler)
    print(f"Panel de Ofertas Steam disponible en http://localhost:{PORT}")
    print("Presiona Ctrl+C para detener el servidor.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
        server.server_close()


if __name__ == "__main__":
    main()
