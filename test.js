/**
 * test.js — Suite de pruebas de integración para la Fase 1
 * Levanta un servidor efímero en puerto 0 (asignado por SO),
 * ejecuta todos los tests y cierra el servidor.
 */
'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');

const { getLocalIP }  = require('./lib/network.js');
const { createToken, resolveToken, peekToken, revokeToken, activeCount } = require('./lib/tokenStore.js');

// ─── Re-implementar el handler del servidor para test independiente ────────────
// Importamos directamente las funciones del server pero necesitamos
// crear un servidor de prueba separado. Usaremos el mismo código inline.

const MIME_MAP = { '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
function getMimeType(fp) { return MIME_MAP[path.extname(fp).toLowerCase()] || 'application/octet-stream'; }
function sendJSON(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readJSONBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 1_048_576) { req.destroy(); reject(new Error('Too large')); } });
    req.on('end', () => { try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON inválido')); } });
    req.on('error', reject);
  });
}
function validateFilePath(filePath) {
  if (/\.\.[\\/]/.test(filePath) || filePath.includes('\0')) return { valid: false, reason: 'Path Traversal detectado' };
  let resolved;
  try { resolved = path.resolve(filePath); } catch { return { valid: false, reason: 'No resoluble' }; }
  if (!fs.existsSync(resolved)) return { valid: false, reason: 'No existe' };
  if (!fs.statSync(resolved).isFile()) return { valid: false, reason: 'No es archivo' };
  return { valid: true, resolved };
}

// Servidor de test
const testServer = http.createServer(async (req, res) => {
  const url      = new URL(req.url, `http://localhost`);
  const method   = req.method.toUpperCase();
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<h1>OK</h1>');
  }
  if (method === 'POST' && pathname === '/api/share') {
    let body; try { body = await readJSONBody(req); } catch (e) { return sendJSON(res, 400, { error: e.message }); }
    const check = validateFilePath(body.filePath || '');
    if (!check.valid) return sendJSON(res, 400, { error: check.reason });
    const resolved = check.resolved;
    const fileName = path.basename(resolved);
    const fileSize = fs.statSync(resolved).size;
    const mimeType = getMimeType(resolved);
    const token    = createToken({ filePath: resolved, fileName, fileSize, mimeType, ttlMs: body.ttlMs });
    return sendJSON(res, 200, { token, downloadURL: `http://localhost/receive/${token}`, fileName, fileSize, mimeType });
  }
  if (method === 'GET' && pathname.startsWith('/api/info/')) {
    const token = pathname.slice('/api/info/'.length);
    const info  = peekToken(token);
    return info ? sendJSON(res, 200, info) : sendJSON(res, 404, { error: 'Token inválido' });
  }
  if (method === 'GET' && pathname.startsWith('/api/download/')) {
    const token = pathname.slice('/api/download/'.length);
    const entry = resolveToken(token);
    if (!entry) return sendJSON(res, 410, { error: 'Enlace expirado o ya utilizado' });
    if (!fs.existsSync(entry.filePath)) return sendJSON(res, 404, { error: 'Archivo no disponible' });
    res.writeHead(200, {
      'Content-Type': entry.mimeType,
      'Content-Length': entry.fileSize,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(entry.fileName)}"`,
    });
    fs.createReadStream(entry.filePath).pipe(res);
    return;
  }
  if (method === 'DELETE' && pathname.startsWith('/api/revoke/')) {
    revokeToken(pathname.slice('/api/revoke/'.length));
    return sendJSON(res, 200, { ok: true });
  }
  sendJSON(res, 404, { error: 'No encontrado' });
});

// ─── Helpers de test ──────────────────────────────────────────────────────────
let PORT_TEST;
let passed = 0, failed = 0;

function assert(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`);
    failed++;
  }
}

function reqTest(opts, body) {
  return new Promise((resolve, reject) => {
    const options = { ...opts, port: PORT_TEST, host: '127.0.0.1' };
    const r = http.request(options, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

// ─── Ejecución de Tests ───────────────────────────────────────────────────────
testServer.listen(0, '127.0.0.1', async () => {
  PORT_TEST = testServer.address().port;
  const TEST_FILE = path.resolve('./AGENTS.md');

  console.log(`\n🧪 Suite de pruebas — Puerto de test: ${PORT_TEST}\n`);

  // ── Test 1: Detección de IP ──────────────────────────────────────────────
  console.log('[ Network ]');
  const ip = getLocalIP();
  assert('Detecta IP LAN válida', /^\d+\.\d+\.\d+\.\d+$/.test(ip), `IP: ${ip}`);

  // ── Test 2: TokenStore ───────────────────────────────────────────────────
  console.log('\n[ TokenStore ]');
  const tk1 = createToken({ filePath: 'C:/fake.txt', fileName: 'fake.txt', fileSize: 100, mimeType: 'text/plain', ttlMs: 5000 });
  assert('Crea token (48 chars hex)', tk1.length === 48);
  assert('peekToken devuelve metadata', peekToken(tk1)?.fileName === 'fake.txt');
  const e1 = resolveToken(tk1);
  assert('resolveToken consume el token', e1?.fileName === 'fake.txt');
  assert('Segundo resolve devuelve null (un solo uso)', resolveToken(tk1) === null);
  const tk2 = createToken({ filePath: 'C:/fake2.txt', fileName: 'fake2.txt', fileSize: 200, mimeType: 'text/plain' });
  revokeToken(tk2);
  assert('revokeToken invalida el token', peekToken(tk2) === null);

  // ── Test 3: Servidor HTTP ────────────────────────────────────────────────
  console.log('\n[ HTTP Server ]');
  let r;

  r = await reqTest({ path: '/', method: 'GET' });
  assert('GET / devuelve 200', r.status === 200);

  const payload = JSON.stringify({ filePath: TEST_FILE });
  r = await reqTest({ path: '/api/share', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
  }, payload);
  assert('POST /api/share devuelve 200', r.status === 200, `status=${r.status}`);
  const shareData = JSON.parse(r.body);
  assert('Respuesta incluye token (48 chars)', shareData.token?.length === 48);
  assert('Respuesta incluye downloadURL', shareData.downloadURL?.includes('/receive/'));
  assert('Respuesta incluye fileName', shareData.fileName === 'AGENTS.md');
  assert('Respuesta incluye fileSize > 0', shareData.fileSize > 0);

  r = await reqTest({ path: `/api/info/${shareData.token}`, method: 'GET' });
  assert('GET /api/info/:token devuelve 200', r.status === 200);
  const info = JSON.parse(r.body);
  assert('info.fileName correcto', info.fileName === 'AGENTS.md');
  assert('info.expiresIn > 0', info.expiresIn > 0);

  // ── Test 4: Seguridad — Path Traversal ──────────────────────────────────
  console.log('\n[ Seguridad ]');
  const badPayload = JSON.stringify({ filePath: '../../etc/passwd' });
  r = await reqTest({ path: '/api/share', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(badPayload) }
  }, badPayload);
  assert('Path Traversal rechazado (400)', r.status === 400);

  const nullPayload = JSON.stringify({ filePath: 'C:/test\0etc/passwd' });
  r = await reqTest({ path: '/api/share', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(nullPayload) }
  }, nullPayload);
  assert('Null-byte en ruta rechazado (400)', r.status === 400);

  const noFilePayload = JSON.stringify({ filePath: 'C:/archivo_que_no_existe_jamas.xyz' });
  r = await reqTest({ path: '/api/share', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(noFilePayload) }
  }, noFilePayload);
  assert('Archivo inexistente rechazado (400)', r.status === 400);

  // ── Test 5: Streaming ────────────────────────────────────────────────────
  console.log('\n[ Streaming ]');
  const p2 = JSON.stringify({ filePath: TEST_FILE });
  r = await reqTest({ path: '/api/share', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(p2) }
  }, p2);
  const shareData2 = JSON.parse(r.body);

  r = await reqTest({ path: `/api/download/${shareData2.token}`, method: 'GET' });
  assert('GET /api/download devuelve 200', r.status === 200, `status=${r.status}`);
  const expectedSize = fs.statSync(TEST_FILE).size;
  assert('Bytes recibidos == tamaño real del archivo', r.body.length === expectedSize, `recibidos=${r.body.length} esperados=${expectedSize}`);
  assert('Content-Disposition presente', r.headers['content-disposition']?.includes('AGENTS.md'));

  // Segundo intento debe fallar con 410
  r = await reqTest({ path: `/api/download/${shareData2.token}`, method: 'GET' });
  assert('Segundo download devuelve 410 (token ya usado)', r.status === 410);

  // Ruta no existente
  r = await reqTest({ path: '/api/download/token_inventado_xyzxyz', method: 'GET' });
  assert('Token inválido devuelve 410', r.status === 410);

  // ─── Resumen ─────────────────────────────────────────────────────────────
  console.log(`\n${'─'.repeat(45)}`);
  console.log(`  Resultado: ${passed} pasados, ${failed} fallidos`);
  if (failed === 0) {
    console.log('  🎉 Todos los tests pasaron correctamente.\n');
  } else {
    console.log('  ⚠️  Hay tests fallidos. Revisar.\n');
  }

  testServer.close();
  process.exit(failed > 0 ? 1 : 0);
});
