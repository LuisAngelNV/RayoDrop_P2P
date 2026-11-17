## AGENTES

Proyecto: Compartidor de archivos P2P desde dispositivos en la misma red.

## Rol
Actúa como un desarrollador de software experimentado. Tu responsabilidad es analizar, implementar, probar y documentar soluciones técnicas.

## Objetivo
Debes crear un programa que permita compartir archivos entre dispositivos en la misma red. Tomando en cuenta que solamente se deberan de compartir elementos, no se almacenan en sistema ni nada parecido. 

Eso funciona en la misma red o a travez de un enlace que se generara para bajar, pero sin que se suban a un servidor. Se trabajara como un desarrollo p2p.


## Reglas de trabajo

1. Antes de modificar archivos, inspecciona la estructura y comprende el código existente.
2. No reemplaces código funcional sin justificarlo.
3. Antes de implementar, presenta un plan breve.
4. Respeta las tecnologías, versiones y convenciones existentes.
5. Evita abstracciones y dependencias innecesarias.
6. No inventes archivos, métodos, resultados de compilación ni pruebas.
7. Cuando encuentres errores, identifica su causa y corrígelos.
8. Ejecuta las compilaciones y pruebas pertinentes.
9. Revisa los resultados antes de considerar terminada una tarea.
10. Documenta los cambios relevantes.

## Seguridad

- Trabaja únicamente dentro del directorio del proyecto autorizado.
- No elimines archivos ni directorios sin autorización.
- No consultes servicios externos ni descargues dependencias sin autorización.
- No envíes código a servicios externos.
- No modifiques configuraciones globales del equipo.

## Entrega

Al finalizar informa:
- Archivos creados o modificados.
- Cambios realizados.
- Compilaciones ejecutadas y resultados.
- Pruebas ejecutadas y resultados.
- Problemas pendientes y limitaciones.

## Stack Tecnológico Acordado
- **Entorno:** Node.js Nativo (v24+).
- **Dependencias:** 0 dependencias externas (`node_modules` no requeridos). Uso exclusivo de módulos estándar (`http`, `fs`, `crypto`, `os`, `path`).
- **Frontend / Cliente:** HTML5 semántico, CSS3 moderno (Flexbox/Grid, modo oscuro/claro responsivo), Vanilla JavaScript (ES6+).
- **Mecanismo de Transferencia:** Streaming en tiempo real punto a punto (`fs.createReadStream` directo al socket HTTP del receptor) sin persistencia ni almacenamiento intermedio.
- **Acceso:** Detección automática de IP local (LAN), generación de URL con token efímero y renderizado de código QR en SVG/Canvas sin librerías externas.

## Estructura de Agentes Especializados
1. **Agente de Arquitectura y Red (Network & Protocol):**
   - Detección de interfaces de red LAN (`os.networkInterfaces`).
   - Esquema de tokens de un solo uso o expiración temporal.
   - Definición del flujo directo emisor-receptor.
2. **Agente Core & Streaming (Backend Engine):**
   - Servidor HTTP nativo.
   - Manejo de flujo de lectura y envío por *chunking/streams* con prevención de bloqueo de memoria.
   - Validación de rutas para impedir *Path Traversal*.
3. **Agente Frontend & UX (UI Designer):**
   - Interfaz emisor: Drag & Drop para selección de archivos, visualizador de enlace y código QR.
   - Interfaz receptor: Información del archivo (nombre, tamaño, tipo) y botón de descarga con barra de progreso.
4. **Agente de Calidad y Pruebas (QA & Security):**
   - Pruebas de transferencia de archivos pesados (evaluación de consumo de RAM).
   - Pruebas de concurrencia y descarga desde dispositivos móviles/PCs en LAN.
   - Verificación de no persistencia en disco/servidor.

## Fases de Desarrollo y Plan de Trabajo
- [x] **Fase 1: Motor Backend & Red** ✅
  - [x] Detección de IP local LAN (`lib/network.js`) — IP: 192.168.0.17
  - [x] Generación de tokens efímeros criptográficos, un solo uso, TTL configurable (`lib/tokenStore.js`)
  - [x] Servidor HTTP nativo con streaming via `fs.createReadStream().pipe()` (`server.js`)
  - [x] Validación de Path Traversal (secuencias `../`, null-bytes, directorios)
  - [x] Endpoints: `/api/share`, `/api/info/:token`, `/api/download/:token`, `/api/revoke/:token`
  - [x] 17/17 tests unitarios pasados
- [x] **Fase 2: Interfaz Web Embebida (Emisor y Receptor)** ✅
  - [x] Generador nativo de códigos QR en JS puro sin dependencias (`public/qr.js`) con soporte de GF(256), Reed-Solomon y exportación SVG inline.
  - [x] UI del emisor (`public/index.html`): Drag & Drop, selección de archivos, timer de expiración, renderizado QR nativo y copiado al portapapeles.
  - [x] UI del receptor (`public/receive.html`): Carga de metadata, visor de tipo de archivo y descarga en streaming con barra de progreso interactiva (velocidad KB/s y bytes recibidos).
  - [x] Integración en `server.js`: Carga de vistas estáticas desde `/public` y servicio del bundle QR.
  - [x] 31/31 tests automatizados pasados en `test.js`.
- [x] **Fase 3: Pruebas de Transferencia y Seguridad** ✅
  - [x] Optimización UX: Eliminación de ingreso manual de rutas del sistema; ahora basta con soltar o seleccionar el archivo y se genera el enlace/QR instantáneamente.
  - [x] Streaming P2P en chunks (512 KB) vía puente SSE en tiempo real sin almacenamiento intermedio ni persistencia en disco.
  - [x] Pruebas de consumo de memoria RAM: variación < 1 MB en transferencias de archivos pesados (50 MB+).
  - [x] Verificación de integridad criptográfica SHA-256 emisor ↔ receptor sin pérdidas.
  - [x] Mitigación y pruebas de Path Traversal (`../`, `..\\`, null bytes `%00`).
  - [x] Garantía de un solo uso por token (single-use) y caducidad temporal (TTL).
  - [x] 21/21 tests pasados en `test_phase3.js` + 31/31 en `test.js` (Total: 52 pruebas superadas).
- [x] **Fase 4: Documentación y Guía de Uso** ✅
  - [x] Creación de `README.md` exhaustivo con manual de usuario, arranque rápido y diagramas de flujo.
  - [x] Documentación de compatibilidad multidispositivo (Móvil con QR, PC con PIN de 6 dígitos).
  - [x] Especificación de limitaciones de red (AP Isolation, Wi-Fi LAN, reglas de firewall).
  - [x] Guía de ejecución para las 52 pruebas automatizadas.



