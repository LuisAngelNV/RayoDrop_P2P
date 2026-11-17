/**
 * network.js
 * Agente 1 — Arquitectura y Red
 * Detecta la IP local LAN del equipo (primera interfaz IPv4 no loopback).
 */

'use strict';

const os = require('os');

/**
 * Devuelve la primera IP local LAN encontrada (ej. 192.168.x.x, 10.x.x.x, 172.16-31.x.x).
 * Si no encuentra ninguna, cae en 127.0.0.1 para desarrollo local.
 * @returns {string}
 */
function getLocalIP() {
  const interfaces = os.networkInterfaces();

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (
        iface.family === 'IPv4' &&
        !iface.internal &&            // descarta loopback
        isPrivateIP(iface.address)    // asegura que sea una IP de red privada
      ) {
        return iface.address;
      }
    }
  }

  return '127.0.0.1'; // fallback para desarrollo local
}

/**
 * Verifica si la IP pertenece a un rango privado (RFC 1918).
 * @param {string} ip
 * @returns {boolean}
 */
function isPrivateIP(ip) {
  const parts = ip.split('.').map(Number);
  return (
    parts[0] === 10 ||                                     // 10.0.0.0/8
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || // 172.16.0.0/12
    (parts[0] === 192 && parts[1] === 168)                 // 192.168.0.0/16
  );
}

module.exports = { getLocalIP };
