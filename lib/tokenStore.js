/**
 * tokenStore.js
 * Agente 1 — Arquitectura y Red
 * Gestiona tokens de descarga efímeros con soporte de PIN corto (6 dígitos),
 * tanto para archivos como para notas/textos rápidos.
 *
 * Características:
 * - Tokens criptográficos de 48 caracteres hexadecimales.
 * - Alias PIN de 6 dígitos numéricos (ej. 849201) para fácil tipeo.
 * - Soporte para archivos (streaming) y textos/enlaces rápidos (portapapeles LAN).
 * - TTL configurable y almacenamiento en memoria (cero persistencia).
 */

'use strict';

const crypto = require('crypto');

// Map<token, Entry>
const store = new Map();
// Map<pin, token>
const pinMap = new Map();

/** TTL por defecto en milisegundos (10 minutos) */
const DEFAULT_TTL_MS = 10 * 60 * 1000;

/**
 * Crea un token efímero y un PIN corto para un archivo o texto.
 *
 * @param {object} options
 * @param {string} [options.type]        - 'file' | 'text' (default: 'file')
 * @param {string} [options.textContent] - Contenido si type === 'text'
 * @param {string} [options.filePath]    - Ruta del archivo si está en disco local
 * @param {string} [options.fileName]    - Nombre del archivo o etiqueta del texto
 * @param {number} [options.fileSize]    - Tamaño en bytes
 * @param {string} [options.mimeType]    - Tipo MIME
 * @param {number} [options.ttlMs]       - Tiempo de vida en ms
 * @returns {string} El token criptográfico principal (48 chars hex)
 */
function createToken({
  type = 'file',
  textContent = null,
  filePath = null,
  fileName = 'archivo.bin',
  fileSize = 0,
  mimeType = 'application/octet-stream',
  ttlMs = DEFAULT_TTL_MS,
}) {
  const token = crypto.randomBytes(24).toString('hex');

  // Si es texto, auto-calcular tamaño y nombre por defecto si no vienen
  if (type === 'text') {
    fileName = fileName || 'nota.txt';
    fileSize = Buffer.byteLength(textContent || '', 'utf8');
    mimeType = 'text/plain; charset=utf-8';
  }

  // Generar un PIN de 6 dígitos único
  let pin;
  do {
    pin = Math.floor(100000 + Math.random() * 900000).toString();
  } while (pinMap.has(pin));

  const entry = {
    token,
    pin,
    type,
    textContent,
    filePath: filePath || null,
    fileName,
    fileSize,
    mimeType,
    createdAt: Date.now(),
    ttl: ttlMs,
    used: false,
  };

  store.set(token, entry);
  pinMap.set(pin, token);

  // Autodestrucción por TTL
  setTimeout(() => {
    pinMap.delete(pin);
    store.delete(token);
    console.log(`[TokenStore] Token y PIN expirados: PIN ${pin}`);
  }, ttlMs);

  return token;
}

/**
 * Resuelve y valida un token o PIN.
 * @param {string} tokenOrPin
 * @returns {object | null}
 */
function resolveToken(tokenOrPin) {
  if (!tokenOrPin) return null;
  const token = pinMap.get(tokenOrPin) || tokenOrPin;

  if (!store.has(token)) return null;

  const entry = store.get(token);
  const now = Date.now();

  if (now - entry.createdAt > entry.ttl) {
    pinMap.delete(entry.pin);
    store.delete(token);
    return null;
  }

  if (entry.used) return null;

  // Marcar como usado si es archivo; para texto permitimos lectura
  if (entry.type === 'file') {
    entry.used = true;
  }

  return {
    token: entry.token,
    pin: entry.pin,
    type: entry.type,
    textContent: entry.textContent,
    filePath: entry.filePath,
    fileName: entry.fileName,
    fileSize: entry.fileSize,
    mimeType: entry.mimeType,
  };
}

/**
 * Consulta metadatos del token o PIN sin consumirlo.
 * @param {string} tokenOrPin
 * @returns {object | null}
 */
function peekToken(tokenOrPin) {
  if (!tokenOrPin) return null;
  const token = pinMap.get(tokenOrPin) || tokenOrPin;

  if (!store.has(token)) return null;

  const entry = store.get(token);
  const now = Date.now();

  if (now - entry.createdAt > entry.ttl) {
    pinMap.delete(entry.pin);
    store.delete(token);
    return null;
  }

  if (entry.used) return null;

  return {
    token: entry.token,
    pin: entry.pin,
    type: entry.type,
    textContent: entry.textContent,
    fileName: entry.fileName,
    fileSize: entry.fileSize,
    mimeType: entry.mimeType,
    expiresIn: Math.max(0, entry.ttl - (now - entry.createdAt)),
  };
}

/**
 * Revoca manualmente un token o PIN.
 * @param {string} tokenOrPin
 */
function revokeToken(tokenOrPin) {
  if (!tokenOrPin) return;
  const token = pinMap.get(tokenOrPin) || tokenOrPin;
  if (store.has(token)) {
    const entry = store.get(token);
    pinMap.delete(entry.pin);
    store.delete(token);
  }
}

function getPin(tokenOrPin) {
  const info = peekToken(tokenOrPin);
  return info ? info.pin : null;
}

function getToken(tokenOrPin) {
  const info = peekToken(tokenOrPin);
  return info ? info.token : null;
}

function activeCount() {
  return store.size;
}

module.exports = {
  createToken,
  resolveToken,
  peekToken,
  revokeToken,
  getPin,
  getToken,
  activeCount,
};
