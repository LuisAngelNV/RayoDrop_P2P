/**
 * tokenStore.js
 * Agente 1 — Arquitectura y Red
 * Gestiona tokens de descarga efímeros con soporte de PIN corto (6 dígitos).
 *
 * Características:
 * - Tokens criptográficos de 48 caracteres hexadecimales.
 * - Alias PIN de 6 dígitos numéricos (ej. 849201) para fácil escritura entre PCs.
 * - Tokens de un solo uso: se invalidan al primer acceso.
 * - TTL configurable (por defecto 10 minutos).
 * - Almacenamiento en memoria: nunca se persiste en disco.
 */

'use strict';

const crypto = require('crypto');

// Map<token, FileEntry>
const store = new Map();
// Map<pin, token> (Alias de acceso rápido)
const pinMap = new Map();

/** TTL por defecto en milisegundos (10 minutos) */
const DEFAULT_TTL_MS = 10 * 60 * 1000;

/**
 * Crea un token efímero y un PIN corto para un archivo y lo almacena en memoria.
 *
 * @param {object} options
 * @param {string} [options.filePath] - Ruta absoluta opcional del archivo.
 * @param {string} options.fileName   - Nombre del archivo.
 * @param {number} options.fileSize   - Tamaño en bytes.
 * @param {string} options.mimeType   - Tipo MIME del archivo.
 * @param {number} [options.ttlMs]    - Tiempo de vida en ms.
 * @returns {string} El token criptográfico principal (48 chars hex).
 */
function createToken({ filePath, fileName, fileSize, mimeType, ttlMs = DEFAULT_TTL_MS }) {
  const token = crypto.randomBytes(24).toString('hex'); // 48 chars hex

  // Generar un PIN de 6 dígitos único para fácil tipeo humano
  let pin;
  do {
    pin = Math.floor(100000 + Math.random() * 900000).toString();
  } while (pinMap.has(pin));

  const entry = {
    token,
    pin,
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

  // Programar autodestrucción al expirar el TTL
  setTimeout(() => {
    pinMap.delete(pin);
    store.delete(token);
    console.log(`[TokenStore] Token y PIN expirados y eliminados: PIN ${pin}`);
  }, ttlMs);

  return token;
}

/**
 * Resuelve y valida un token o PIN.
 * - Devuelve la entrada si existe, no ha expirado y no ha sido usado.
 * - Marca el token como usado al accederlo (un solo uso).
 *
 * @param {string} tokenOrPin
 * @returns {{ token, pin, filePath, fileName, fileSize, mimeType } | null}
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

  if (entry.used) {
    return null;
  }

  // Marcar como usado (un solo uso)
  entry.used = true;

  return {
    token: entry.token,
    pin: entry.pin,
    filePath: entry.filePath,
    fileName: entry.fileName,
    fileSize: entry.fileSize,
    mimeType: entry.mimeType,
  };
}

/**
 * Consulta metadatos del token o PIN sin consumirlo.
 *
 * @param {string} tokenOrPin
 * @returns {{ token, pin, fileName, fileSize, mimeType, expiresIn } | null}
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

/**
 * Retorna el PIN asociado a un token (o el mismo token si es PIN).
 * @param {string} tokenOrPin
 * @returns {string | null}
 */
function getPin(tokenOrPin) {
  const info = peekToken(tokenOrPin);
  return info ? info.pin : null;
}

/**
 * Retorna el token principal asociado a un token o PIN.
 * @param {string} tokenOrPin
 * @returns {string | null}
 */
function getToken(tokenOrPin) {
  const info = peekToken(tokenOrPin);
  return info ? info.token : null;
}

/**
 * Número de tokens activos.
 * @returns {number}
 */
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
