"""Static frontend and same-origin proxy to the Java classroom API."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from urllib.error import HTTPError, URLError
import argparse
import json
import socket
import ipaddress

ROOT = Path(__file__).resolve().parent
def invitation_address(bind_address):
    if bind_address != '0.0.0.0':
        return None if ipaddress.ip_address(bind_address).is_loopback else bind_address
    try:
        # Select the default route without sending UDP packets.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(('192.0.2.1', 80))
            address = probe.getsockname()[0]
        ip = ipaddress.ip_address(address)
        return None if ip.is_loopback or ip.is_unspecified or ip.is_link_local else address
    except OSError:
        return None

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)
    def handle_request(self):
        # Java serves the current frontend and WebSocket from one origin.
        if self.command == "GET" and urlsplit(self.path).path in ("/", "/index.html", "/team.html", "/login"):
            self.send_response(302)
            self.send_header("Location", self.server.backend + "/")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.command == 'GET' and urlsplit(self.path).path == '/api/invitation-address':
            body = json.dumps({'address': invitation_address(self.server.server_address[0]),
                               'port': self.server.server_port}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if urlsplit(self.path).path.startswith('/api/') or urlsplit(self.path).path in ('/login', '/logout'):
            try:
                length=int(self.headers.get('Content-Length', 0))
                if length > 32768:
                    self.send_error(413); return
                headers={k:self.headers[k] for k in ('Content-Type','Authorization','X-Classroom-Token','Cookie','X-CSRF-TOKEN','X-XSRF-TOKEN') if k in self.headers}
                data=self.rfile.read(length) if length else None
                req=Request(self.server.backend+self.path, data=data, headers=headers, method=self.command)
                try:
                    response=build_opener(ProxyHandler({}), NoRedirect).open(req, timeout=10)
                except HTTPError as e:
                    response=e
                with response:
                    body=response.read()
                    self.send_response(response.code)
                    for key in ('Content-Type','Content-Disposition'):
                        if response.headers.get(key):self.send_header(key,response.headers[key])
                    for cookie in response.headers.get_all('Set-Cookie', []):
                        self.send_header('Set-Cookie', cookie)
                    location = response.headers.get('Location')
                    if location:
                        parsed = urlsplit(location)
                        destination = parsed.path + ('?' + parsed.query if parsed.query else '')
                        if destination not in ('/login', '/login?error', '/login?logout'):
                            destination = '/team.html'
                        self.send_header('Location', destination)
                    self.send_header('Cache-Control','no-store')
                    self.send_header('Content-Length',str(len(body)))
                    self.end_headers();self.wfile.write(body)
            except (URLError, TimeoutError, OSError) as error:
                self.log_error('Backend request failed: %s', error)
                body=json.dumps({'message':f'Java 后端未连接：{self.server.backend}。请启动团队课堂后端。'},ensure_ascii=False).encode()
                self.send_response(502);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        elif self.command=='GET':
            super().do_GET()
        else:self.send_error(405)
    do_GET=handle_request
    do_POST=handle_request
    do_PUT=handle_request
    do_PATCH=handle_request
    do_DELETE=handle_request

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8765)
    parser.add_argument('--host',default='0.0.0.0')
    parser.add_argument('--backend',default='http://127.0.0.1:8080')
    args=parser.parse_args()
    server=ThreadingHTTPServer((args.host,args.port),Handler)
    server.backend=args.backend.rstrip('/')
    browser_host = '127.0.0.1' if args.host == '0.0.0.0' else args.host
    print(f'Open classroom: http://{browser_host}:{server.server_port}/', flush=True)
    lan_address = invitation_address(args.host)
    if lan_address:
        print(f'LAN classroom: http://{lan_address}:{server.server_port}/', flush=True)
    print(f'Backend API: {server.backend}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('Frontend stopped.', flush=True)
    finally:
        server.server_close()
