/**
 * test.js — Suite de pruebas automatizadas P2P Share
 * Valida Fase 1 (Red, Tokens, Path Traversal, Streaming)
 * y Fase 2 (Generador QR nativo, UI Emisor y Receptor).
 */

'use strict';

const fs     = require('fs');
const path   = require('path');

const { getLocalIP }  = require('./lib/network.js');
const { createToken, resolveToken, peekToken, revokeToken, activeCount } = require('./lib/tokenStore.js');
const QR = require('./public/qr.js');

let passed = 0;
let failed = 0;

function assert(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.log(`  ❌ ${label}${detail ? ' → ' + detail : ''}`);
    failed++;
  }
}

console.log('\n========================================');
console.log('       🧪 SUITE DE PRUEBAS P2P SHARE     ');
console.log('========================================\n');

// ─── 1. MÓDULO DE RED ──────────────────────────────────────────────────────────
console.log('--- 1. Network & IP (lib/network.js) ---');
const ip = getLocalIP();
assert('Detecta IP LAN en formato IPv4', /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip), `IP detectada: ${ip}`);
assert('IP no es vacía ni inválida', ip !== '0.0.0.0' && ip.length >= 7);

// ─── 2. GESTIÓN DE TOKENS EFÍMEROS ───────────────────────────────────────────
console.log('\n--- 2. Token Store (lib/tokenStore.js) ---');
const token1 = createToken({
  filePath: path.resolve('./AGENTS.md'),
  fileName: 'AGENTS.md',
  fileSize: 1024,
  mimeType: 'text/markdown',
  ttlMs: 5000,
});
assert('Genera token de 48 caracteres hexadecimales', token1.length === 48);
assert('Token solo contiene caracteres hex [0-9a-f]', /^[0-9a-f]{48}$/.test(token1));

const peekData = peekToken(token1);
assert('peekToken() devuelve metadatos sin consumir el token', peekData !== null && peekData.fileName === 'AGENTS.md');
assert('peekToken() incluye expiresIn mayor a 0', peekData && peekData.expiresIn > 0);
assert('activeCount() reporta tokens activos', activeCount() >= 1);

const resolvedData = resolveToken(token1);
assert('resolveToken() entrega los datos y consume el token', resolvedData !== null && resolvedData.fileName === 'AGENTS.md');

const secondResolve = resolveToken(token1);
assert('Segundo resolveToken() devuelve null (un solo uso garantizado)', secondResolve === null);
assert('peekToken() post-consumo devuelve null', peekToken(token1) === null);

// Revocación manual
const token2 = createToken({
  filePath: path.resolve('./AGENTS.md'),
  fileName: 'AGENTS.md',
  fileSize: 2048,
  mimeType: 'text/markdown',
});
revokeToken(token2);
assert('revokeToken() invalida el token inmediatamente', peekToken(token2) === null);
assert('resolveToken() en token revocado devuelve null', resolveToken(token2) === null);

// ─── 3. SEGURIDAD: PREVENCIÓN DE PATH TRAVERSAL ──────────────────────────────
console.log('\n--- 3. Seguridad & Path Traversal (server.js logic) ---');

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

assert('Bloquea secuencias "../" relativas', !validateFilePath('../../etc/shadow').valid);
assert('Bloquea secuencias "..\\\\" en Windows', !validateFilePath('..\\..\\Windows\\System32').valid);
assert('Bloquea inyección de null-byte "\\0"', !validateFilePath('AGENTS.md\0.exe').valid);
assert('Bloquea archivos inexistentes', !validateFilePath('C:/archivo_fantasma_xyz.tmp').valid);
assert('Bloquea directorios completos', !validateFilePath('.').valid);
assert('Permite archivo real válido (AGENTS.md)', validateFilePath('./AGENTS.md').valid);

// ─── 4. GENERADOR DE CÓDIGOS QR NATIVO ────────────────────────────────────────
console.log('\n--- 4. Generador QR Nativo (public/qr.js) ---');
assert('Exporta funciones svg y qrSVG', typeof QR.svg === 'function' && typeof QR.qrSVG === 'function');

const testUrl1 = 'http://localhost:3000';
const svg1 = QR.svg(testUrl1);
assert('Genera SVG válido para URL corta', svg1.startsWith('<svg') && svg1.includes('</svg>') && svg1.includes('viewBox'));

const lanUrl = `http://${ip}:3000/receive/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6`;
const svg2 = QR.svg(lanUrl, { scale: 5, margin: 4 });
assert('Genera SVG para URL LAN con token (V4-V8)', svg2.includes('<svg') && svg2.includes('shape-rendering="crispEdges"'));
assert('El SVG tiene dimensiones y viewBox adecuados', svg2.includes('viewBox="0 0') && svg2.includes('width='));

// ─── 5. INTERFAZ WEB EMBEBIDA (FASE 2) ─────────────────────────────────────────
console.log('\n--- 5. Interfaz Web Embebida (Archivos UI) ---');

const indexHtmlPath = path.resolve('./public/index.html');
assert('public/index.html existe', fs.existsSync(indexHtmlPath));
const indexHtmlContent = fs.readFileSync(indexHtmlPath, 'utf8');
assert('index.html contiene zona Drag & Drop', indexHtmlContent.includes('drop-zone') || indexHtmlContent.includes('dropZone'));
assert('index.html carga script /qr.js', indexHtmlContent.includes('src="/qr.js"'));
assert('index.html contiene contenedor de código QR', indexHtmlContent.includes('qr-container') || indexHtmlContent.includes('qrContainer'));
assert('index.html incluye función para copiar enlace', indexHtmlContent.includes('clipboard') || indexHtmlContent.includes('btnCopy'));

const receiveHtmlPath = path.resolve('./public/receive.html');
assert('public/receive.html existe', fs.existsSync(receiveHtmlPath));
const receiveHtmlContent = fs.readFileSync(receiveHtmlPath, 'utf8');
assert('receive.html contiene barra de progreso de descarga', receiveHtmlContent.includes('progress-bar') || receiveHtmlContent.includes('progressBar') || receiveHtmlContent.includes('progress'));
assert('receive.html consulta /api/info/:token', receiveHtmlContent.includes('/api/info/'));
assert('receive.html inicia streaming /api/download/:token', receiveHtmlContent.includes('/api/download/'));

// ─── RESUMEN FINAL ────────────────────────────────────────────────────────────
console.log('\n========================================');
console.log(`  RESULTADO: ${passed} pasados, ${failed} fallidos`);
console.log('========================================\n');

if (failed === 0) {
  console.log('🎉 ¡Todas las pruebas pasaron satisfactoriamente!\n');
  process.exit(0);
} else {
  console.log('⚠️  Se detectaron errores en las pruebas.\n');
  process.exit(1);
}
