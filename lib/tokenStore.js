/**
 * tokenStore.js
 * Agente 1 — Arquitectura y Red
 * Gestiona tokens de descarga efímeros.
 *
 * Características:
 * - Tokens de un solo uso: se invalidan al primer acceso.
 * - TTL configurable (por defecto 10 minutos).
 * - Almacenamiento en memoria: nunca se persiste en disco.
 */

'use strict';

const crypto = require('crypto');

// Map<token, FileEntry>
// FileEntry: { filePath, fileName, fileSize, mimeType, createdAt, ttl, used }
const store = new Map();

/** TTL por defecto en milisegundos (10 minutos) */
const DEFAULT_TTL_MS = 10 * 60 * 1000;

/**
 * Crea un token efímero para un archivo y lo almacena en memoria.
 *
 * @param {object} options
 * @param {string} options.filePath   - Ruta absoluta del archivo a compartir.
 * @param {string} options.fileName   - Nombre del archivo (para el receptor).
 * @param {number} options.fileSize   - Tamaño en bytes.
 * @param {string} options.mimeType   - Tipo MIME del archivo.
 * @param {number} [options.ttlMs]    - Tiempo de vida del token en ms.
 * @returns {string}  El token generado.
 */
function createToken({ filePath, fileName, fileSize, mimeType, ttlMs = DEFAULT_TTL_MS }) {
  const token = crypto.randomBytes(24).toString('hex'); // 48 chars hex, criptográficamente seguro

  store.set(token, {
    filePath,
    fileName,
    fileSize,
    mimeType,
    createdAt: Date.now(),
    ttl: ttlMs,
    used: false,
  });

  // Programar autodestrucción al expirar el TTL
  setTimeout(() => {
    store.delete(token);
    console.log(`[TokenStore] Token expirado y eliminado: ${token.slice(0, 8)}...`);
  }, ttlMs);

  return token;
}

/**
 * Resuelve y valida un token.
 * - Devuelve la entrada si el token existe, no ha expirado y no ha sido usado.
 * - Marca el token como usado al accederlo (un solo uso).
 * - Devuelve null si no es válido.
 *
 * @param {string} token
 * @returns {{ filePath, fileName, fileSize, mimeType } | null}
 */
function resolveToken(token) {
  if (!store.has(token)) return null;

  const entry = store.get(token);
  const now = Date.now();

  // Verificar expiración manual (el setTimeout puede no haber corrido aún)
  if (now - entry.createdAt > entry.ttl) {
    store.delete(token);
    return null;
  }

  // Token ya usado → inválido
  if (entry.used) {
    return null;
  }

  // Marcar como usado (un solo uso)
  entry.used = true;

  return {
    filePath: entry.filePath,
    fileName: entry.fileName,
    fileSize: entry.fileSize,
    mimeType: entry.mimeType,
  };
}

/**
 * Consulta metadatos del token sin marcarlo como usado.
 * Útil para que el receptor vea la info antes de iniciar la descarga.
 *
 * @param {string} token
 * @returns {{ fileName, fileSize, mimeType } | null}
 */
function peekToken(token) {
  if (!store.has(token)) return null;

  const entry = store.get(token);
  const now = Date.now();

  if (now - entry.createdAt > entry.ttl) {
    store.delete(token);
    return null;
  }

  if (entry.used) return null;

  return {
    fileName: entry.fileName,
    fileSize: entry.fileSize,
    mimeType: entry.mimeType,
    expiresIn: Math.max(0, entry.ttl - (now - entry.createdAt)),
  };
}

/**
 * Revoca manualmente un token (ej. el emisor cancela el envío).
 * @param {string} token
 */
function revokeToken(token) {
  store.delete(token);
}

/**
 * Número de tokens activos (para diagnóstico).
 * @returns {number}
 */
function activeCount() {
  return store.size;
}

module.exports = { createToken, resolveToken, peekToken, revokeToken, activeCount };
