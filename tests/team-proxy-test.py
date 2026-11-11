"""Verify session/CSRF forwarding and login redirects without a live Java server."""
import importlib.util
import threading
import unittest
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

spec = importlib.util.spec_from_file_location('frontend_server', Path(__file__).resolve().parents[1] / 'frontend-a/server.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class Backend(BaseHTTPRequestHandler):
    def do_POST(self):
        self.send_response(302)
        self.send_header('Set-Cookie', 'JSESSIONID=sample; Path=/; HttpOnly')
        self.send_header('Location', 'http://localhost:8080/backend-b-demo.html')
        self.end_headers()
    def do_PATCH(self):
        good = self.headers.get('Cookie') == 'JSESSIONID=sample' and self.headers.get('X-CSRF-TOKEN') == 'token'
        self.send_response(200 if good else 403)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(b'{}')
    def log_message(self, *args): pass

class ProxyTest(unittest.TestCase):
    def test_session_and_patch(self):
        backend = ThreadingHTTPServer(('127.0.0.1', 0), Backend)
        proxy = ThreadingHTTPServer(('127.0.0.1', 0), module.Handler)
        proxy.backend = 'http://127.0.0.1:' + str(backend.server_port)
        for server in (backend, proxy): threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            base = 'http://127.0.0.1:' + str(proxy.server_port)
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), module.NoRedirect)
            with self.assertRaises(urllib.error.HTTPError) as result:
                opener.open(urllib.request.Request(base+'/login', data=b'username=test'))
            self.assertEqual(result.exception.code, 302)
            self.assertEqual(result.exception.headers['Location'], '/team.html')
            self.assertIn('JSESSIONID=sample', result.exception.headers['Set-Cookie'])
            result.exception.close()
            request = urllib.request.Request(base+'/api/rooms/test/close', data=b'{}', method='PATCH', headers={'Cookie':'JSESSIONID=sample','X-CSRF-TOKEN':'token'})
            with opener.open(request) as response: self.assertEqual(response.status, 200)
        finally:
            for server in (proxy, backend): server.shutdown(); server.server_close()

if __name__ == '__main__': unittest.main()
