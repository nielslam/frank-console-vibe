import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, request as upstreamRequest } from 'node:http';
import { connect as tcpConnect } from 'node:net';
import { extname, resolve, sep } from 'node:path';

function localPort(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535)
    throw new Error(`Ongeldige lokale poort: ${name}`);
  return value;
}

// Standaard de lokale testinstantie (18084, ingebedde console). FRANK_BACKEND_PORT=18090 of
// FRANK_BACKEND_BASE=http://127.0.0.1:18090 wijst naar de losse clusterconsole (compose.cluster.yml);
// die levert de API ook onder /iaf/api.
const backend = process.env.FRANK_BACKEND_BASE
  ? new URL(process.env.FRANK_BACKEND_BASE)
  : new URL(`http://127.0.0.1:${localPort('FRANK_BACKEND_PORT', 18084)}`);
if (backend.protocol !== 'http:') throw new Error('FRANK_BACKEND_BASE moet een http-URL zijn');
const root = resolve(process.env.FRANK_STATIC_DIR ?? 'dist/frank-console/browser');
const base = '/iaf/gui/';
// Proefuitrol (#13): de upstream-console van Frank blijft naast de nieuwe bereikbaar, en
// FRANK_CONSOLE=upstream schakelt /iaf/gui/ terug naar de upstream-console (terugval).
const upstreamBase = '/iaf/gui-upstream/';
const consoleMode = process.env.FRANK_CONSOLE ?? 'new';
if (consoleMode !== 'new' && consoleMode !== 'upstream')
  throw new Error('FRANK_CONSOLE moet new of upstream zijn');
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

function proxy(req, response, path = req.url) {
  const upstream = connect(req, path, (incoming) => {
    const headers = { ...incoming.headers };
    if (headers.location?.startsWith(backend.origin + '/')) {
      headers.location = headers.location.slice(backend.origin.length);
    }
    if (path !== req.url && headers.location?.startsWith(base))
      headers.location = upstreamBase + headers.location.slice(base.length);
    response.writeHead(incoming.statusCode ?? 502, headers);
    incoming.pipe(response);
  });
  upstream.on('error', () => {
    // Na een afgebroken stream (zoals een gesloten iframe) zijn de headers al verstuurd.
    if (response.headersSent) return response.destroy();
    reply(response, 502, 'De lokale Frank-testinstantie is niet bereikbaar.');
  });
  req.pipe(upstream);
}

async function staticFile(req, response, filename) {
  try {
    const file = await stat(filename);
    if (!file.isFile()) return reply(response, 404, 'File not found.');
    response.writeHead(200, {
      'content-type': mimetypes[extname(filename)] ?? 'application/octet-stream',
      'content-length': file.size,
    });
    if (req.method === 'HEAD') return response.end();
    createReadStream(filename).pipe(response);
  } catch {
    reply(response, 404, 'File not found. Run npm run build if needed.');
  }
}

const server = createServer((req, response) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/' || path === '/iaf/gui') {
    response.writeHead(302, { location: base });
    return response.end();
  }
  // API, de ingebedde testservlets (#11) en Frank!Doc als custom view (#12) hebben eigen rechten.
  if (/^\/iaf\/(?:api|larva|ladybug|testtool|frankdoc)(?:\/|$)/.test(path))
    return proxy(req, response);
  // De upstream-console bepaalt zijn API-pad uit de locatie vóór "/iaf/gui", dus beide paden werken.
  if (path === upstreamBase.slice(0, -1)) {
    response.writeHead(302, { location: upstreamBase });
    return response.end();
  }
  if (path.startsWith(upstreamBase))
    return proxy(req, response, base + req.url.slice(upstreamBase.length));
  if (consoleMode === 'upstream' && path.startsWith(base)) return proxy(req, response);
  if (!path.startsWith(base)) return reply(response, 404, 'Page not found.');
  if (req.method !== 'GET' && req.method !== 'HEAD')
    return reply(response, 405, 'Method not supported.');

  if (path === base || path === base + 'index.html') {
    // Use Frank's own browser challenge to protect the shell in the local live setup.
    const upstream = connect(req, '/iaf/api/server/info', (incoming) => {
      incoming.resume();
      if (incoming.statusCode === 401 && incoming.headers['www-authenticate']) {
        response.writeHead(401, { 'www-authenticate': incoming.headers['www-authenticate'] });
        return response.end('Frank!Console requires login.');
      }
      // A reachable app can still explain an upstream outage or a denied role.
      void staticFile(req, response, resolve(root, 'index.html'));
    });
    upstream.on('error', () => {
      void staticFile(req, response, resolve(root, 'index.html'));
    });
    return upstream.end();
  }

  // Deep link zonder hash (/iaf/gui/settings): geen bestand in dist, dus naar dezelfde route in
  // de app, die met #/ routeert. Bestanden (ook ontbrekende .js/.css) houden hun eigen antwoord.
  const rest = path.slice(base.length);
  const filename = resolve(root, rest);
  if (!filename.startsWith(root + sep)) return reply(response, 404, 'File not found.');
  // Een ontbrekend asset (.js, .css, …) blijft een 404; een route als logging/console/x.log niet.
  const asset = /\.(?:js|mjs|css|map|ico|svg|png|jpe?g|webp|woff2?|ttf|html|txt|json)$/i.test(rest);
  void stat(filename).then(
    (file) => (file.isFile() ? staticFile(req, response, filename) : deepLink()),
    () => (asset ? staticFile(req, response, filename) : deepLink()),
  );
  function deepLink() {
    const search = new URL(req.url, 'http://127.0.0.1').search;
    response.writeHead(302, { location: base + '#/' + rest.replace(/\/+$/, '') + search });
    response.end();
  }
});

// WebSocket-test (#12): de STOMP-upgrade op /iaf/api/ws gaat ongewijzigd door naar Frank.
server.on('upgrade', (req, socket, head) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path !== '/iaf/api/ws') return socket.destroy();
  const upstream = tcpConnect(Number(backend.port), backend.hostname, () => {
    const headers = { ...req.headers, host: backend.host };
    upstream.write(
      `${req.method} ${req.url} HTTP/1.1\r\n` +
        Object.entries(headers)
          .flatMap(([key, value]) =>
            (Array.isArray(value) ? value : [value]).map((v) => `${key}: ${v}\r\n`),
          )
          .join('') +
        '\r\n',
    );
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

server.listen(port, '127.0.0.1', () =>
  console.log(
    `Frank!Console (${consoleMode === 'new' ? 'nieuw' : 'upstream'}) op http://127.0.0.1:${port}${base} tegen ${backend.origin}; upstream ook op ${upstreamBase}`,
  ),
);
