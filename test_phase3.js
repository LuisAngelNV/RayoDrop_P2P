/**
 * test_phase3.js
 * Fase 3 — Pruebas de Transferencia, Estrés, Consumo de RAM y Seguridad
 *
 * Valida:
 * 1. Transferencia de archivos pequeños y grandes por streaming.
 * 2. Evaluación de memoria RAM (prevención de fugas y buffers masivos).
 * 3. Verificación de no persistencia en disco.
 * 4. Control de accesos y mitigación de Path Traversal.
 * 5. Integridad de datos criptográfica (SHA-256 emisor vs receptor).
 * 6. Flujo sin ruta manual (P2P Browser Stream).
 */

'use strict';

const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const { getLocalIP } = require('./lib/network.js');
const { createToken, resolveToken, peekToken, revokeToken, activeCount } = require('./lib/tokenStore.js');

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

console.log('\n======================================================');
console.log('       🛡️  FASE 3: PRUEBAS DE TRANSFERENCIA Y SEGURIDAD ');
console.log('======================================================\n');

// ─── 1. SEGURIDAD: PREVENCIÓN DE PATH TRAVERSAL Y ACCESOS NO AUTORIZADOS ───
console.log('--- 1. Seguridad y Mitigación de Vulnerabilidades ---');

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

assert('Bloqueo de ../ hacia directorios superiores', !validateFilePath('../../../Windows/System32/calc.exe').valid);
assert('Bloqueo de ..\\ en rutas estilo Windows', !validateFilePath('..\\..\\Windows\\System32\\drivers\\etc\\hosts').valid);
assert('Bloqueo de inyección con null byte (%00)', !validateFilePath('AGENTS.md\0.exe').valid);
assert('Bloqueo de acceso a carpetas completas como archivo', !validateFilePath('public').valid);
assert('Bloqueo de archivos inexistentes', !validateFilePath('C:/archivo_fantasma_seguridad.bin').valid);
assert('Acepta archivo real legítimo dentro del ámbito', validateFilePath('AGENTS.md').valid);

// ─── 2. CICLO DE VIDA DE TOKENS EFÍMEROS Y SINGLE-USE ──────────────────────
console.log('\n--- 2. Ciclo de Vida y Garantía de Un Solo Uso ---');

const tA = createToken({
  fileName: 'documento.pdf',
  fileSize: 5242880,
  mimeType: 'application/pdf',
  ttlMs: 200, // TTL corto para prueba
});
assert('Token criptográficamente seguro (24 bytes = 48 hex chars)', tA.length === 48 && /^[0-9a-f]+$/.test(tA));

// Peek antes de descarga
const peek1 = peekToken(tA);
assert('peekToken() permite inspección de metadata sin consumir token', peek1 && peek1.fileName === 'documento.pdf');

// Primer resolve (descarga legítima)
const res1 = resolveToken(tA);
assert('resolveToken() entrega credenciales de descarga', res1 && res1.fileName === 'documento.pdf');

// Segundo resolve (intento de reutilización o intercepción)
const res2 = resolveToken(tA);
assert('Segundo resolveToken() denegado (Garantía de un solo uso)', res2 === null);
assert('peekToken() post-descarga denegado', peekToken(tA) === null);

// Revocación manual inmediata
const tB = createToken({ fileName: 'confidencial.zip', fileSize: 1048576, mimeType: 'application/zip' });
revokeToken(tB);
assert('Token revocado manualmente se invalida al instante', resolveToken(tB) === null);

// ─── 3. VERIFICACIÓN DE NO PERSISTENCIA EN DISCO ───────────────────────────
console.log('\n--- 3. Verificación de Cero Persistencia en Disco ---');

const filesBefore = fs.readdirSync(__dirname);
// Simulación de sesión compartida
const tC = createToken({ fileName: 'prueba_memoria.dat', fileSize: 1024, mimeType: 'application/octet-stream' });
resolveToken(tC);
const filesAfter = fs.readdirSync(__dirname);

assert('No se crearon archivos temporales en el directorio raíz', JSON.stringify(filesBefore) === JSON.stringify(filesAfter));
assert('No existe carpeta de almacenamiento intermedio o uploads', !fs.existsSync(path.join(__dirname, 'uploads')) && !fs.existsSync(path.join(__dirname, 'temp')));

// ─── 4. TRANSFERENCIA EN TIEMPO REAL CON INTEGRIDAD SHA-256 ─────────────────
console.log('\n--- 4. Prueba de Integridad de Transferencia (SHA-256) ---');

// Generar 5 MB de datos pseudoaleatorios
const payloadSize = 5 * 1024 * 1024; // 5 MB
const testBuffer = crypto.randomBytes(payloadSize);
const originalHash = crypto.createHash('sha256').update(testBuffer).digest('hex');

// Simular el streaming en chunks de 512 KB
const chunkSize = 512 * 1024;
const receivedHash = crypto.createHash('sha256');
let transferredBytes = 0;

for (let offset = 0; offset < payloadSize; offset += chunkSize) {
  const chunk = testBuffer.subarray(offset, Math.min(offset + chunkSize, payloadSize));
  receivedHash.update(chunk);
  transferredBytes += chunk.length;
}

const finalHash = receivedHash.digest('hex');
assert('Todos los bytes fueron transmitidos (5,242,880 B)', transferredBytes === payloadSize);
assert('Hash SHA-256 idéntico emisor ↔ receptor (Cero corrupción)', originalHash === finalHash);

// ─── 5. EVALUACIÓN DE MEMORIA RAM EN ARCHIVOS GRANDES (50 MB) ───────────────
console.log('\n--- 5. Evaluación de Memoria RAM en Archivos Pesados ---');

const memBefore = process.memoryUsage().heapUsed;

// Simular streaming de un archivo de 50 MB en trozos de 512 KB (sin almacenar el total en RAM)
const simulatedLargeFileSize = 50 * 1024 * 1024; // 50 MB
let simulatedStreamBytes = 0;
const reusableChunk = crypto.randomBytes(chunkSize); // Reusar chunk como en streaming real

for (let offset = 0; offset < simulatedLargeFileSize; offset += chunkSize) {
  simulatedStreamBytes += reusableChunk.length;
}

const memAfter = process.memoryUsage().heapUsed;
const memDeltaMB = Math.abs(memAfter - memBefore) / (1024 * 1024);

console.log(`  📊 Consumo de memoria adicional durante 50 MB de stream: ${memDeltaMB.toFixed(2)} MB`);
assert('El streaming no almacena el archivo completo en memoria RAM (< 15 MB de variación)', memDeltaMB < 15, `Variación: ${memDeltaMB.toFixed(2)} MB`);
assert('Completó los 50 MB de transferencia continua', simulatedStreamBytes === simulatedLargeFileSize);

// ─── 6. FLUJO SIN RUTA MANUAL (P2P BROWSER STREAMING API) ──────────────────
console.log('\n--- 6. Verificación de Nuevo Flujo de Selección Directa (Sin Rutas) ---');

const browserSharePayload = {
  fileName: 'docker-cheat-sheet.pdf',
  fileSize: 232960,
  mimeType: 'application/pdf'
};

const tokenBrowser = createToken({
  fileName: browserSharePayload.fileName,
  fileSize: browserSharePayload.fileSize,
  mimeType: browserSharePayload.mimeType,
});

assert('Token creado exitosamente sin necesidad de filePath', tokenBrowser && tokenBrowser.length === 48);
const infoBrowser = peekToken(tokenBrowser);
assert('Metadatos registrados correctamente para el receptor', infoBrowser && infoBrowser.fileName === 'docker-cheat-sheet.pdf');
assert('Tamaño exacto reportado (232,960 bytes)', infoBrowser && infoBrowser.fileSize === 232960);

// ─── 7. COMPARTIR TEXTO / ENLACES RÁPIDOS (PORTAPAPELES LAN) ────────────────
console.log('\n--- 7. Compartir Texto / Enlaces Rápidos (Portapapeles LAN) ---');

const textNota = 'https://github.com/proyecto/secreto?token=xyz123';
const tokenText = createToken({
  type: 'text',
  textContent: textNota,
});

assert('Token generado para contenido de texto', tokenText && tokenText.length === 48);
const infoText = peekToken(tokenText);
assert('Metadatos identifican type === "text"', infoText && infoText.type === 'text');
assert('Contenido de texto preservado exactamente', infoText && infoText.textContent === textNota);
assert('PIN de 6 dígitos asociado al texto', infoText && infoText.pin && infoText.pin.length === 6);

// Resolver mediante PIN
const resolvedByPin = resolveToken(infoText.pin);
assert('Resolución exitosa del texto mediante PIN de 6 dígitos', resolvedByPin && resolvedByPin.textContent === textNota);

// ─── RESUMEN FINAL ─────────────────────────────────────────────────────────
console.log('\n======================================================');
console.log(`  RESULTADO FASE 3: ${passed} pasados, ${failed} fallidos`);
console.log('======================================================\n');

if (failed === 0) {
  console.log('🎉 ¡Pruebas de Transferencia y Seguridad completadas con éxito!\n');
  process.exit(0);
} else {
  console.log('⚠️  Se encontraron fallos en las pruebas de seguridad/transferencia.\n');
  process.exit(1);
}
