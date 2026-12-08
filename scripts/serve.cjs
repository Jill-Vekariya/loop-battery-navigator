'use strict';

// A dependency-free local development server. Deploy public/ with a static host;
// this loopback-only helper is not a production server.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const publicDirectory = fs.realpathSync(path.resolve(__dirname, '../public'));
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json'
};

function insidePublic(file) {
  const relative = path.relative(publicDirectory, file);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

function reply(request, response, status, message, headers = {}) {
  const body = message + '\n';
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

function createServer() {
  return http.createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      reply(request, response, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }

    let pathname;
    try {
      // Decode before checking segments. Avoid URL normalization, which can
      // remove traversal segments before the request has been validated.
      pathname = decodeURIComponent((request.url || '/').split(/[?#]/, 1)[0]);
    } catch {
      reply(request, response, 400, 'Malformed request path');
      return;
    }
    if (!pathname.startsWith('/') || pathname.includes('\0') || pathname.includes('\\')) {
      reply(request, response, 400, 'Invalid request path');
      return;
    }
    if (pathname.split('/').some(segment => segment.startsWith('.'))) {
      reply(request, response, 403, 'Path not permitted');
      return;
    }

    let file = path.resolve(publicDirectory, '.' + pathname);
    if (!insidePublic(file)) {
      reply(request, response, 403, 'Path not permitted');
      return;
    }

    try {
      let stat = await fs.promises.stat(file);
      if (stat.isDirectory()) {
        file = path.join(file, 'index.html');
        stat = await fs.promises.stat(file);
      }
      if (!stat.isFile()) {
        reply(request, response, 404, 'Not found');
        return;
      }
      const realFile = await fs.promises.realpath(file);
      const realSegments = path.relative(publicDirectory, realFile).split(path.sep);
      if (!insidePublic(realFile) || realSegments.some(segment => segment.startsWith('.'))) {
        reply(request, response, 403, 'Path not permitted');
        return;
      }
      response.writeHead(200, {
        'Content-Type': mimeTypes[path.extname(realFile).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      if (request.method === 'HEAD') {
        response.end();
        return;
      }
      const stream = fs.createReadStream(realFile);
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
    } catch (error) {
      if (response.headersSent) response.destroy();
      else if (error.code === 'ENOENT' || error.code === 'ENOTDIR') reply(request, response, 404, 'Not found');
      else if (error.code === 'EACCES' || error.code === 'EPERM') reply(request, response, 403, 'Path not permitted');
      else reply(request, response, 500, 'Unable to serve this resource');
    }
  });
}

if (require.main === module) {
  const port = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT must be an integer from 1 to 65535.');
    process.exitCode = 1;
  } else {
    const server = createServer();
    server.on('error', error => {
      console.error('Development server: ' + error.message);
      process.exitCode = 1;
    });
    server.listen(port, '127.0.0.1', () => {
      console.log('Loop Battery Navigator: http://127.0.0.1:' + port);
      console.log('Local development only. Press Ctrl+C to stop.');
    });
    let stopping = false;
    function stop() {
      if (stopping) return;
      stopping = true;
      console.log('\nStopping the development server.');
      const deadline = setTimeout(() => server.closeAllConnections(), 5000);
      deadline.unref();
      server.close(() => clearTimeout(deadline));
    }
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  }
}

module.exports = { createServer };
