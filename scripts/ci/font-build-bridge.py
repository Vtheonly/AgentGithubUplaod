"""Google Fonts-only HTTPS CONNECT bridge across a loopback network namespace.

No arbitrary destinations, no plaintext HTTP, no credentials or request logs.
The Unix socket is accessible only to its owner. The relay exists only during build.
"""
import os
import select
import socket
import socketserver
import sys

ALLOWED = {b"fonts.googleapis.com:443", b"fonts.gstatic.com:443"}

def tunnel(a, b):
    while True:
        readable, _, _ = select.select([a, b], [], [], 60)
        if not readable:
            return
        for source in readable:
            chunk = source.recv(65536)
            if not chunk:
                return
            (b if source is a else a).sendall(chunk)

class RestrictedConnect(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            self.request.settimeout(15)
            header = b""
            while b"\r\n\r\n" not in header and len(header) < 8192:
                chunk = self.request.recv(4096)
                if not chunk:
                    return
                header += chunk
            head, sep, rest = header.partition(b"\r\n\r\n")
            first = head.split(b"\r\n", 1)[0].split()
            if not sep or len(first) != 3 or first[0] != b"CONNECT" or first[1] not in ALLOWED:
                self.request.sendall(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
                return
            host = first[1].split(b":")[0].decode("ascii")
            with socket.create_connection((host, 443), timeout=20) as upstream:
                self.request.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                if rest:
                    upstream.sendall(rest)
                tunnel(self.request, upstream)
        except (OSError, ValueError):
            return

class Relay(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as upstream:
                upstream.connect(self.server.bridge_path)
                tunnel(self.request, upstream)
        except OSError:
            return

class UnixServer(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True
    def handle_error(self, request, client_address):
        pass

class LocalServer(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True
    def handle_error(self, request, client_address):
        pass

if __name__ == "__main__":
    mode, path = sys.argv[1:3]
    if mode == "serve":
        os.umask(0o177)
        with UnixServer(path, RestrictedConnect) as server:
            server.serve_forever()
    elif mode == "relay":
        with LocalServer(("127.0.0.1", 18765), Relay) as server:
            server.bridge_path = path
            server.serve_forever()
    else:
        sys.exit(2)
