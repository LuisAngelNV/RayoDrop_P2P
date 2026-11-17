/**
 * server.js
 * Agente 2 — Core & Streaming Engine
 * Servidor HTTP nativo P2P — punto de entrada principal.
 *
 * Características:
 * - Streaming en tiempo real punto a punto directo al socket del receptor.
 * - Soporte P2P nativo de navegador a navegador a través del gateway local (sin subir archivos al disco).
 * - Cero dependencias externas (módulos nativos de Node.js).
 * - Detección automática de IP LAN para acceso multidispositivo.
 */

'use strict';

const http   = require('http');
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const { getLocalIP } = require('./lib/network.js');
const { createToken, resolveToken, peekToken, revokeToken, getToken, getPin, activeCount } = require('./lib/tokenStore.js');

// ─── Configuración ────────────────────────────────────────────────────────────
const PORT     = parseInt(process.argv[2] || process.env.PORT || '3000', 10);
const HOST     = '0.0.0.0';
const LOCAL_IP = getLocalIP();

// ─── Canales SSE y Streams activos (en memoria, efímeros) ─────────────────────
// sseChannels: Map<token, http.ServerResponse>
const sseChannels = new Map();
// activeStreams: Map<downloadId, { receiverRes, token, req } >
const activeStreams = new Map();

// ─── Tipos MIME básicos ────────────────────────────────────────────────────────
const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.pdf':  'application/pdf',
  '.zip':  'application/zip',
  '.txt':  'text/plain; charset=utf-8',
  '.mp4':  'video/mp4',
  '.mp3':  'audio/mpeg',
  '.webm': 'video/webm',
};

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

// ─── Helpers de respuesta ──────────────────────────────────────────────────────
function sendJSON(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJSON(res, statusCode, { error: message });
}

function readJSONBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1_048_576) {
        req.destroy();
        reject(new Error('Payload demasiado grande'));
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

// ─── Seguridad: prevención de Path Traversal ─────────────────────────────────
function validateFilePath(filePath) {
  if (/\.\.[\\/]/.test(filePath) || filePath.includes('\0')) {
    return { valid: false, reason: 'Ruta inválida: posible Path Traversal' };
  }

  let resolved;
  try {
    resolved = path.resolve(filePath);
  } catch {
    return { valid: false, reason: 'Ruta no resoluble' };
  }

  if (!fs.existsSync(resolved)) {
    return { valid: false, reason: 'El archivo no existe' };
  }

  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    return { valid: false, reason: 'La ruta no apunta a un archivo' };
  }

  return { valid: true, resolved };
}

// ─── Servidor HTTP ─────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');

  const url      = new URL(req.url, `http://${req.headers.host}`);
  const method   = req.method.toUpperCase();
  const pathname = url.pathname;

  try {
    // ── GET / → UI del Emisor ───────────────────────────────────────────────
    if (method === 'GET' && pathname === '/') {
      return serveSenderUI(req, res);
    }

    // ── GET /receive/:token → UI del Receptor ──────────────────────────────
    if (method === 'GET' && pathname.startsWith('/receive/')) {
      const token = pathname.slice('/receive/'.length);
      return serveReceiverUI(req, res, token);
    }

    // ── GET /qr.js → Script QR puro en JS ──────────────────────────────────
    if (method === 'GET' && pathname === '/qr.js') {
      const fp = path.join(__dirname, 'public', 'qr.js');
      if (!fs.existsSync(fp)) return sendError(res, 404, 'qr.js no encontrado');
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return fs.createReadStream(fp).pipe(res);
    }

    // ── POST /api/share → Registrar archivo para compartir ─────────────────
    if (method === 'POST' && pathname === '/api/share') {
      return handleShare(req, res);
    }

    // ── GET /api/channel/:token → Canal SSE para emisor ────────────────────
    if (method === 'GET' && pathname.startsWith('/api/channel/')) {
      const token = pathname.slice('/api/channel/'.length);
      return handleSSEChannel(req, res, token);
    }

    // ── GET /api/info/:token → Metadatos del archivo ───────────────────────
    if (method === 'GET' && pathname.startsWith('/api/info/')) {
      const token = pathname.slice('/api/info/'.length);
      return handleInfo(req, res, token);
    }

    // ── GET /api/download/:token → Descarga directa en streaming ───────────
    if (method === 'GET' && pathname.startsWith('/api/download/')) {
      const token = pathname.slice('/api/download/'.length);
      return handleDownload(req, res, token);
    }

    // ── POST /api/chunk/:token → Chunk de streaming desde navegador ────────
    if (method === 'POST' && pathname.startsWith('/api/chunk/')) {
      const token = pathname.slice('/api/chunk/'.length);
      const downloadId = url.searchParams.get('downloadId');
      return handleChunk(req, res, token, downloadId);
    }

    // ── POST /api/chunk-end/:token → Fin de transmisión desde navegador ───
    if (method === 'POST' && pathname.startsWith('/api/chunk-end/')) {
      const token = pathname.slice('/api/chunk-end/'.length);
      const downloadId = url.searchParams.get('downloadId');
      return handleChunkEnd(req, res, token, downloadId);
    }

    // ── DELETE /api/revoke/:token → Revocar token ──────────────────────────
    if (method === 'DELETE' && pathname.startsWith('/api/revoke/')) {
      const token = pathname.slice('/api/revoke/'.length);
      cleanupToken(token);
      return sendJSON(res, 200, { ok: true });
    }

    // ── 404 ─────────────────────────────────────────────────────────────────
    return sendError(res, 404, 'Ruta no encontrada');

  } catch (err) {
    console.error('[Server] Error no manejado:', err);
    sendError(res, 500, 'Error interno del servidor');
  }
});

// ─── Handler: POST /api/share ─────────────────────────────────────────────────
async function handleShare(req, res) {
  let body;
  try {
    body = await readJSONBody(req);
  } catch (err) {
    return sendError(res, 400, err.message);
  }

  const { type = 'file', text, filePath, fileName: rawName, fileSize: rawSize, mimeType: rawMime, ttlMs } = body;

  let resolvedPath = null;
  let fileName     = rawName;
  let fileSize     = rawSize;
  let mimeType     = rawMime || 'application/octet-stream';
  let textContent  = null;

  if (type === 'text') {
    if (!text || typeof text !== 'string') {
      return sendError(res, 400, 'El campo text es requerido');
    }
    textContent = text;
    fileName    = rawName || 'nota.txt';
    fileSize    = Buffer.byteLength(text, 'utf8');
    mimeType    = 'text/plain; charset=utf-8';
  } else if (filePath && typeof filePath === 'string') {
    const check = validateFilePath(filePath);
    if (!check.valid) {
      return sendError(res, 400, check.reason);
    }
    resolvedPath = check.resolved;
    fileName     = path.basename(resolvedPath);
    fileSize     = fs.statSync(resolvedPath).size;
    mimeType     = getMimeType(resolvedPath);
  } else if (!fileName || typeof fileSize !== 'number' || fileSize < 0) {
    return sendError(res, 400, 'Se requiere un archivo (fileName y fileSize) o un texto válido');
  }

  const token = createToken({
    type,
    textContent,
    filePath: resolvedPath,
    fileName,
    fileSize,
    mimeType,
    ttlMs: typeof ttlMs === 'number' && ttlMs > 0 ? ttlMs : undefined,
  });

  const info = peekToken(token);
  const pin  = info ? info.pin : token;
  const downloadURL = `http://${LOCAL_IP}:${PORT}/receive/${pin}`;

  console.log(`[Share] Tipo: ${type.toUpperCase()} "${fileName}" (${formatBytes(fileSize)}) | PIN: ${pin} | Token: ${token.slice(0, 8)}... | Modo: ${type === 'text' ? 'Texto Rápido' : (resolvedPath ? 'Disco Local' : 'P2P Browser Stream')}`);

  return sendJSON(res, 200, {
    token,
    pin,
    downloadURL,
    type,
    fileName,
    fileSize,
    mimeType,
    activeTokens: activeCount(),
  });
}

// ─── Handler: GET /api/channel/:token (SSE para emisor) ────────────────────────
function handleSSEChannel(req, res, token) {
  const info = peekToken(token);
  if (!info) {
    return sendError(res, 404, 'Token inválido o expirado');
  }

  const canonicalToken = info.token || token;

  res.writeHead(200, {
    'Content-Type':  'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection':    'keep-alive',
  });
  res.write(': connected\n\n');

  sseChannels.set(canonicalToken, res);

  const keepAliveInterval = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAliveInterval);
    if (sseChannels.get(canonicalToken) === res) {
      sseChannels.delete(canonicalToken);
    }
  });
}

// ─── Handler: GET /api/info/:token ────────────────────────────────────────────
function handleInfo(req, res, token) {
  if (!token) return sendError(res, 400, 'Token requerido');

  const info = peekToken(token);
  if (!info) return sendError(res, 404, 'Token inválido, expirado o ya utilizado');

  return sendJSON(res, 200, info);
}

// ─── Handler: GET /api/download/:token ───────────────────────────────────────
function handleDownload(req, res, token) {
  if (!token) return sendError(res, 400, 'Token requerido');

  const entry = resolveToken(token);
  if (!entry) {
    return sendError(res, 410, 'El enlace ha expirado o ya fue utilizado');
  }

  const { type, textContent, filePath, fileName, fileSize, mimeType, token: canonicalToken } = entry;

  // Caso 0: Texto / Nota en memoria
  if (type === 'text') {
    res.writeHead(200, {
      'Content-Type':        'text/plain; charset=utf-8',
      'Content-Length':      Buffer.byteLength(textContent || '', 'utf8'),
      'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName || 'nota.txt')}"`,
      'Cache-Control':       'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.end(textContent || '');
  }

  // Caso 1: Archivo en disco local (CLI o integración directa)
  if (filePath) {
    if (!fs.existsSync(filePath)) {
      return sendError(res, 404, 'El archivo ya no está disponible en el origen');
    }

    console.log(`[Download] Iniciando stream desde disco: "${fileName}" (${formatBytes(fileSize)})`);

    res.writeHead(200, {
      'Content-Type':        mimeType,
      'Content-Length':      fileSize,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
      'Cache-Control':       'no-store',
      'X-Content-Type-Options': 'nosniff',
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
    req.on('close', () => stream.destroy());
    return;
  }

  // Caso 2: Streaming en tiempo real desde el navegador del emisor
  const sseRes = sseChannels.get(canonicalToken || token);
  if (!sseRes) {
    return sendError(res, 410, 'La pestaña del emisor fue cerrada. El archivo no se encuentra disponible.');
  }

  const downloadId = crypto.randomBytes(16).toString('hex');
  console.log(`[Download] Coordinando stream P2P: "${fileName}" (${formatBytes(fileSize)}) | ID: ${downloadId}`);

  res.writeHead(200, {
    'Content-Type':        mimeType,
    'Content-Length':      fileSize,
    'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
    'Cache-Control':       'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  activeStreams.set(downloadId, { receiverRes: res, token: canonicalToken, req });

  // Notificar al emisor que empiece a enviar los chunks del archivo
  sseRes.write(`data: ${JSON.stringify({ type: 'START_STREAM', downloadId, fileName, fileSize })}\n\n`);

  req.on('close', () => {
    if (activeStreams.has(downloadId)) {
      activeStreams.delete(downloadId);
      if (sseChannels.has(canonicalToken)) {
        sseChannels.get(canonicalToken).write(`data: ${JSON.stringify({ type: 'ABORT_STREAM', downloadId })}\n\n`);
      }
      console.log(`[Download] Receptor canceló la descarga (ID: ${downloadId})`);
    }
  });
}

// ─── Handler: POST /api/chunk/:token ─────────────────────────────────────────
function handleChunk(req, res, token, downloadId) {
  if (!downloadId || !activeStreams.has(downloadId)) {
    return sendError(res, 410, 'Descarga no activa o cancelada por el receptor');
  }

  const streamInfo = activeStreams.get(downloadId);
  const receiverRes = streamInfo.receiverRes;

  req.on('data', chunk => {
    if (!receiverRes.write(chunk)) {
      req.pause();
      receiverRes.once('drain', () => req.resume());
    }
  });

  req.on('end', () => {
    sendJSON(res, 200, { ok: true });
  });

  req.on('error', err => {
    console.error('[Stream] Error recibiendo chunk:', err);
    sendError(res, 500, 'Error procesando chunk');
  });
}

// ─── Handler: POST /api/chunk-end/:token ─────────────────────────────────────
function handleChunkEnd(req, res, token, downloadId) {
  if (downloadId && activeStreams.has(downloadId)) {
    const streamInfo = activeStreams.get(downloadId);
    streamInfo.receiverRes.end();
    activeStreams.delete(downloadId);
    console.log(`[Stream] Transferencia P2P completada con éxito (ID: ${downloadId})`);
  }
  sendJSON(res, 200, { ok: true });
}

// ─── Limpieza de token ────────────────────────────────────────────────────────
function cleanupToken(tokenOrPin) {
  const canonicalToken = getToken(tokenOrPin) || tokenOrPin;
  revokeToken(tokenOrPin);
  if (sseChannels.has(canonicalToken)) {
    try {
      sseChannels.get(canonicalToken).write(`data: ${JSON.stringify({ type: 'TOKEN_REVOKED' })}\n\n`);
      sseChannels.get(canonicalToken).end();
    } catch {}
    sseChannels.delete(canonicalToken);
  }
}

// ─── UI: Emisor ───────────────────────────────────────────────────────────────
function serveSenderUI(req, res) {
  const filePath = path.join(__dirname, 'public', 'index.html');
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(500); return res.end('Error cargando interfaz'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
}

// ─── UI: Receptor ─────────────────────────────────────────────────────────────
function serveReceiverUI(req, res, token) {
  const filePath = path.join(__dirname, 'public', 'receive.html');
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(500); return res.end('Error cargando interfaz'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
}

// ─── Utilitarios ──────────────────────────────────────────────────────────────
function formatBytes(bytes) {
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1_048_576)   return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
}

// ─── Inicio del servidor ───────────────────────────────────────────────────────
server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║               ⚡  RayoDrop                   ║');
  console.log('  ╠══════════════════════════════════════════════╣');
  console.log(`  ║  Local:   http://localhost:${PORT}             ║`);
  console.log(`  ║  Red LAN: http://${LOCAL_IP}:${PORT}         ║`);
  console.log('  ║  Node.js: ' + process.version.padEnd(35) + '║');
  console.log('  ║  P2P:     Archivos y Textos sin persistencia ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
});

process.on('SIGINT', () => {
  console.log('\n[Server] Cerrando servidor...');
  server.close(() => process.exit(0));
});
