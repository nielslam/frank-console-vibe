import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, request as upstreamRequest } from 'node:http';
import { extname, resolve, sep } from 'node:path';

function localPort(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535)
    throw new Error(`Ongeldige lokale poort: ${name}`);
  return value;
}

const backend = new URL(`http://127.0.0.1:${localPort('FRANK_BACKEND_PORT', 18084)}`);
const root = resolve(process.env.FRANK_STATIC_DIR ?? 'dist/frank-console/browser');
const base = '/iaf/gui/';
const port = localPort('FRANK_PREVIEW_PORT', 4201);
const mimetypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

function reply(response, status, message) {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(message);
}

function connect(req, path, callback) {
  const headers = { ...req.headers, host: backend.host };
  delete headers.connection;
  delete headers['proxy-authorization'];
  const upstream = upstreamRequest(backend, { path, method: req.method, headers }, callback);
  upstream.setTimeout(8000, () => upstream.destroy(new Error('Frank reageert niet')));
  return upstream;
}

function proxy(req, response) {
  const upstream = connect(req, req.url, (incoming) => {
    const headers = { ...incoming.headers };
    if (headers.location?.startsWith(backend.origin + '/')) {
      headers.location = headers.location.slice(backend.origin.length);
    }
    response.writeHead(incoming.statusCode ?? 502, headers);
    incoming.pipe(response);
  });
  upstream.on('error', () =>
    reply(response, 502, 'De lokale Frank-testinstantie is niet bereikbaar.'),
  );
  req.pipe(upstream);
}

async function staticFile(req, response, filename) {
  try {
    const file = await stat(filename);
    if (!file.isFile()) return reply(response, 404, 'Bestand niet gevonden.');
    response.writeHead(200, {
      'content-type': mimetypes[extname(filename)] ?? 'application/octet-stream',
      'content-length': file.size,
    });
    if (req.method === 'HEAD') return response.end();
    createReadStream(filename).pipe(response);
  } catch {
    reply(response, 404, 'Bestand niet gevonden. Draai indien nodig npm run build.');
  }
}

const server = createServer((req, response) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/' || path === '/iaf/gui') {
    response.writeHead(302, { location: base });
    return response.end();
  }
  // API en de ingebedde testservlets (#11): Larva, Ladybug en legacy Ladybug hebben eigen rechten.
  if (/^\/iaf\/(?:api|larva|ladybug|testtool)(?:\/|$)/.test(path)) return proxy(req, response);
  if (!path.startsWith(base)) return reply(response, 404, 'Pagina niet gevonden.');
  if (req.method !== 'GET' && req.method !== 'HEAD')
    return reply(response, 405, 'Methode niet ondersteund.');

  if (path === base || path === base + 'index.html') {
    // Use Frank's own browser challenge to protect the shell in the local live setup.
    const upstream = connect(req, '/iaf/api/server/info', (incoming) => {
      incoming.resume();
      if (incoming.statusCode === 401 && incoming.headers['www-authenticate']) {
        response.writeHead(401, { 'www-authenticate': incoming.headers['www-authenticate'] });
        return response.end('Frank!Console vereist aanmelding.');
      }
      // A reachable app can still explain an upstream outage or a denied role.
      void staticFile(req, response, resolve(root, 'index.html'));
    });
    upstream.on('error', () => {
      void staticFile(req, response, resolve(root, 'index.html'));
    });
    return upstream.end();
  }

  const filename = resolve(root, path.slice(base.length));
  if (!filename.startsWith(root + sep)) return reply(response, 404, 'Bestand niet gevonden.');
  void staticFile(req, response, filename);
});

server.listen(port, '127.0.0.1', () =>
  console.log(`Frank!Console op http://127.0.0.1:${port}${base}`),
);
