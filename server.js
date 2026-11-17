/**
 * server.js
 * Agente 2 — Core & Streaming Engine
 * Servidor HTTP nativo P2P — punto de entrada principal.
 *
 * Uso:
 *   node server.js [port]
 *   node server.js 3000
 *
 * Endpoints:
 *   GET  /                        → UI del emisor (HTML embebido)
 *   POST /api/share               → Registra archivo, devuelve token + URL
 *   GET  /api/info/:token         → Metadatos del archivo (sin consumir el token)
 *   GET  /api/download/:token     → Streaming del archivo al receptor
 *   DELETE /api/revoke/:token     → Cancela un token activo
 *   GET  /receive/:token          → UI del receptor (HTML embebido)
 */

'use strict';

const http     = require('http');
const fs       = require('fs');
const path     = require('path');
const crypto   = require('crypto');

const { getLocalIP }                             = require('./lib/network.js');
const { createToken, resolveToken, peekToken, revokeToken, activeCount } = require('./lib/tokenStore.js');

// ─── Configuración ────────────────────────────────────────────────────────────
const PORT    = parseInt(process.argv[2] || process.env.PORT || '3000', 10);
const HOST    = '0.0.0.0'; // escuchar en todas las interfaces
const LOCAL_IP = getLocalIP();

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

/** Lee el body de una petición POST como texto y lo parsea como JSON. */
function readJSONBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1_048_576) { // límite: 1 MB para metadatos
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
/**
 * Valida que la ruta del archivo exista, sea un fichero regular,
 * y no contenga secuencias de traversal.
 * @param {string} filePath
 * @returns {{ valid: boolean, resolved?: string, reason?: string }}
 */
function validateFilePath(filePath) {
  // Rechazar secuencias de traversal antes de resolver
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
  // Headers de seguridad en todas las respuestas
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');

  const url    = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method.toUpperCase();
  const pathname = url.pathname;

  console.log(`[${new Date().toISOString()}] ${method} ${pathname}`);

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

    // ── POST /api/share → Registrar archivo ────────────────────────────────
    if (method === 'POST' && pathname === '/api/share') {
      return handleShare(req, res);
    }

    // ── GET /api/info/:token → Metadatos del archivo ───────────────────────
    if (method === 'GET' && pathname.startsWith('/api/info/')) {
      const token = pathname.slice('/api/info/'.length);
      return handleInfo(req, res, token);
    }

    // ── GET /api/download/:token → Streaming del archivo ──────────────────
    if (method === 'GET' && pathname.startsWith('/api/download/')) {
      const token = pathname.slice('/api/download/'.length);
      return handleDownload(req, res, token);
    }

    // ── DELETE /api/revoke/:token → Revocar token ──────────────────────────
    if (method === 'DELETE' && pathname.startsWith('/api/revoke/')) {
      const token = pathname.slice('/api/revoke/'.length);
      revokeToken(token);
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

  const { filePath, ttlMs } = body;

  if (!filePath || typeof filePath !== 'string') {
    return sendError(res, 400, 'filePath es requerido');
  }

  const check = validateFilePath(filePath);
  if (!check.valid) {
    return sendError(res, 400, check.reason);
  }

  const resolvedPath = check.resolved;
  const fileName     = path.basename(resolvedPath);
  const fileSize     = fs.statSync(resolvedPath).size;
  const mimeType     = getMimeType(resolvedPath);

  const token = createToken({
    filePath: resolvedPath,
    fileName,
    fileSize,
    mimeType,
    ttlMs: typeof ttlMs === 'number' && ttlMs > 0 ? ttlMs : undefined,
  });

  const downloadURL = `http://${LOCAL_IP}:${PORT}/receive/${token}`;

  console.log(`[Share] Archivo: "${fileName}" (${formatBytes(fileSize)}) | Token: ${token.slice(0, 8)}...`);

  return sendJSON(res, 200, {
    token,
    downloadURL,
    fileName,
    fileSize,
    mimeType,
    activeTokens: activeCount(),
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

  const { filePath, fileName, fileSize, mimeType } = entry;

  // Verificación final de existencia del archivo
  if (!fs.existsSync(filePath)) {
    return sendError(res, 404, 'El archivo ya no está disponible en el origen');
  }

  console.log(`[Download] Iniciando stream: "${fileName}" (${formatBytes(fileSize)})`);

  res.writeHead(200, {
    'Content-Type':        mimeType,
    'Content-Length':      fileSize,
    'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
    'Cache-Control':       'no-store',
    'X-Content-Type-Options': 'nosniff',
  });

  const stream = fs.createReadStream(filePath);

  stream.on('open', () => {
    console.log(`[Download] Stream abierto: "${fileName}"`);
  });

  stream.on('error', (err) => {
    console.error(`[Download] Error durante stream de "${fileName}":`, err.message);
    // Si los headers ya fueron enviados no podemos cambiarlos, solo cortamos la conexión
    if (!res.headersSent) {
      sendError(res, 500, 'Error al leer el archivo');
    } else {
      res.destroy();
    }
  });

  stream.on('end', () => {
    console.log(`[Download] Stream completado: "${fileName}"`);
  });

  // Manejo de desconexión del cliente
  req.on('close', () => {
    if (!stream.destroyed) {
      stream.destroy();
      console.log(`[Download] Cliente desconectado. Stream de "${fileName}" cancelado.`);
    }
  });

  // Pipe directo: archivo → socket HTTP (sin bufferizar en memoria)
  stream.pipe(res);
}

// ─── UI: Emisor (placeholder para Fase 2) ────────────────────────────────────
function serveSenderUI(req, res) {
  const html = buildSenderPlaceholder();
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

// ─── UI: Receptor (placeholder para Fase 2) ───────────────────────────────────
function serveReceiverUI(req, res, token) {
  const html = buildReceiverPlaceholder(token);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

// ─── Placeholders de UI (Fase 2 los reemplazará) ─────────────────────────────
function buildSenderPlaceholder() {
  return /* html */ `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>P2P Share — Emisor</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0;
           display: flex; flex-direction: column; align-items: center;
           justify-content: center; min-height: 100vh; gap: 1.5rem; padding: 2rem; }
    h1  { font-size: 1.8rem; color: #38bdf8; }
    p   { color: #94a3b8; font-size: 0.95rem; text-align: center; max-width: 480px; }
    .badge { background: #1e293b; border: 1px solid #334155; border-radius: 8px;
             padding: 0.75rem 1.5rem; font-family: monospace; font-size: 0.9rem; color: #7dd3fc; }
    .status { font-size: 0.8rem; color: #64748b; margin-top: 0.5rem; }
  </style>
</head>
<body>
  <h1>⚡ P2P Share</h1>
  <p>Motor backend activo. La interfaz de usuario (Fase 2) se construirá próximamente.</p>
  <div class="badge">Servidor corriendo en http://${LOCAL_IP}:${PORT}</div>
  <p class="status">Node.js ${process.version} · Sin dependencias externas</p>
</body>
</html>`;
}

function buildReceiverPlaceholder(token) {
  return /* html */ `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>P2P Share — Receptor</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0;
           display: flex; flex-direction: column; align-items: center;
           justify-content: center; min-height: 100vh; gap: 1.5rem; padding: 2rem; }
    h1 { font-size: 1.8rem; color: #34d399; }
    p  { color: #94a3b8; font-size: 0.95rem; text-align: center; max-width: 480px; }
    a  { display: inline-block; margin-top: 1rem; padding: 0.75rem 2rem;
         background: #0ea5e9; color: #fff; border-radius: 8px; text-decoration: none;
         font-weight: 600; font-size: 1rem; }
    a:hover { background: #0284c7; }
  </style>
</head>
<body>
  <h1>📥 Descargar Archivo</h1>
  <p>La interfaz completa de descarga se construirá en la Fase 2.<br>
     Por ahora puedes descargar directamente.</p>
  <a href="/api/download/${token}">⬇ Descargar ahora</a>
</body>
</html>`;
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
  console.log('  ║           ⚡  P2P Share Server               ║');
  console.log('  ╠══════════════════════════════════════════════╣');
  console.log(`  ║  Local:   http://localhost:${PORT}             ║`);
  console.log(`  ║  Red LAN: http://${LOCAL_IP}:${PORT}         ║`);
  console.log('  ║  Node.js: ' + process.version.padEnd(35) + '║');
  console.log('  ║  Deps:    0 dependencias externas            ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
  console.log('  Presiona Ctrl+C para detener el servidor.');
  console.log('');
});

// Manejo limpio de cierre
process.on('SIGINT', () => {
  console.log('\n[Server] Cerrando servidor...');
  server.close(() => {
    console.log('[Server] Servidor detenido correctamente.');
    process.exit(0);
  });
});

process.on('uncaughtException', (err) => {
  console.error('[Server] Error no capturado:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[Server] Promesa rechazada sin manejar:', reason);
});
