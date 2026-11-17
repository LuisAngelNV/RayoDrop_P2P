# ⚡ RayoDrop

> Transferencia ultrarrápida de archivos y notas entre dispositivos en la misma red local (LAN). **Cero almacenamiento en servidor, cero persistencia en disco y cero dependencias externas.**

---

## 🎯 Objetivo y Filosofía

**RayoDrop** permite transferir archivos, notas y enlaces directamente entre teléfonos móviles, tablets y computadoras conectadas a la misma red Wi-Fi o cableada sin intermediarios ni servidores en la nube:

- **Sin almacenamiento intermedio:** Los elementos nunca se guardan en el servidor ni se escriben en disco.
- **Portapapeles LAN integrado:** Pasa textos, notas, contraseñas y enlaces de tu PC a tu móvil o entre computadoras al instante.
- **Streaming directo en tiempo real:** Los archivos viajan en bloques (*chunks* de 512 KB) directamente desde el navegador del emisor hacia el socket HTTP del receptor.
- **Cero dependencias:** Construido exclusivamente con módulos estándar de Node.js (`http`, `fs`, `crypto`, `os`, `path`) y Vanilla JavaScript moderno con CSS Glassmorphism nativo.

---

## ✨ Características Principales

1. **Carga en 1 solo paso:** Arrastra o selecciona cualquier archivo y el código QR y enlace se generan de inmediato (sin escribir rutas).
2. **Compartir Texto y Enlaces Rápidos:** Pestaña dedicada para enviar fragmentos de texto, URLs o notas con botón de copiado en 1 clic en el receptor.
3. **Código PIN de 6 dígitos (PC a PC):** Si transfieres entre computadoras sin cámara para QR, solo diles el código de 6 dígitos (ej: `849 201`) para descargarlo desde la página de inicio.
4. **URL Corta y Limpia:** Enlaces directos y amigables como `http://192.168.0.17:3000/receive/849201`.
5. **Tema Claro y Oscuro:** Selector manual ☀️ / 🌙 con persistencia local y diseño Glassmorphism refinado.
6. **Código QR Nativo:** Generador QR en JavaScript puro implementado con aritmética de campos de Galois GF(256), polinomios de Reed-Solomon y renderizado SVG inline.
7. **Barra de progreso en vivo:** Visualización en tiempo real de porcentaje, velocidad (KB/s, MB/s) y bytes transferidos tanto en el receptor como en el emisor.
8. **Seguridad y Privacidad:**
   - Tokens criptográficos efímeros con tiempo de vida limitado (TTL de 10 minutos).
   - Enlaces de un solo uso (*single-use*): el token queda invalidado tras completar la descarga del archivo.
   - Protección nativa contra vulnerabilidades de *Path Traversal* (`../`, null bytes `%00`).

---

## 🚀 Inicio Rápido

### Requisitos
- **Node.js:** Versión 18+ (probado y optimizado en v24+).
- **Dependencias:** `0` (no requiere ejecutar `npm install`).

### 1. Iniciar el servidor
Abre una terminal en la carpeta del proyecto y ejecuta:

```powershell
node server.js
```

Opcionalmente puedes especificar un puerto diferente:
```powershell
node server.js 8080
```

La consola mostrará tu IP local detectada automáticamente:
```text
  ╔══════════════════════════════════════════════╗
  ║           ⚡  P2P Share Server               ║
  ╠══════════════════════════════════════════════╣
  ║  Local:   http://localhost:3000             ║
  ║  Red LAN: http://192.168.0.17:3000         ║
  ║  Node.js: v24.21.0                           ║
  ║  P2P:     Streaming directo sin persistencia ║
  ╚══════════════════════════════════════════════╝
```

---

## 📲 Formas de Compartir y Descargar

### Método 1: Con Código QR (Ideal para PC $\leftrightarrow$ Móvil)
1. En tu PC, abre `http://localhost:3000`.
2. Arrastra o selecciona el archivo.
3. Con tu teléfono móvil (conectado a la misma red Wi-Fi), abre la cámara y escanea el código QR mostrado en pantalla.
4. Presiona **Descargar** en el teléfono.

---

### Método 2: Con Código PIN de 6 dígitos (Ideal para PC $\leftrightarrow$ PC)
1. En la PC emisora, selecciona el archivo. En pantalla aparecerá un PIN destacado, por ejemplo: `849 201`.
2. En la PC receptora, abre el navegador en: `http://192.168.0.17:3000`.
3. En la sección **"¿Quieres recibir un archivo desde otra PC?"**, escribe `849201` y pulsa **Descargar**.

---

### Método 3: Enlace Directo
1. Pulsa el botón **Copiar enlace** en la pantalla del emisor.
2. Pega el enlace en el navegador de cualquier equipo de la red.

---

## 🧪 Ejecución de Pruebas Automatizadas

El proyecto cuenta con una cobertura integral de **52 pruebas unitarias, de integración, rendimiento y seguridad**:

### Suite 1: Pruebas de Integración y Componentes (31 tests)
Valida detección de red IP, tokens efímeros, generador de códigos QR, validador de rutas y archivos estáticos:
```powershell
node test.js
```

### Suite 2: Seguridad, Memoria RAM e Integridad SHA-256 (21 tests)
Valida mitigación de ataques *Path Traversal*, garantía de un solo uso, consumo de RAM constante en archivos de 50 MB+ y verificación SHA-256 emisor $\leftrightarrow$ receptor sin pérdidas:
```powershell
node test_phase3.js
```

---

## 🧱 Estructura del Proyecto

```text
P2P/
├── AGENTS.md            # Plan de desarrollo, reglas de trabajo y checkpoints
├── README.md            # Guía completa de uso y arquitectura
├── server.js            # Servidor HTTP nativo y coordinador de streaming P2P
├── test.js              # Suite de pruebas automatizadas (Fases 1 y 2)
├── test_phase3.js       # Suite de pruebas de seguridad y memoria (Fase 3)
├── lib/
│   ├── network.js       # Detección de interfaces de red IPv4 LAN (RFC 1918)
│   └── tokenStore.js    # Almacenamiento efímero de tokens y alias PIN en memoria
└── public/
    ├── index.html       # UI Emisor: Drag & drop, PIN, código QR y barra de envío
    ├── receive.html     # UI Receptor: Inspección de metadatos y barra de progreso
    └── qr.js            # Generador nativo de códigos QR en JS puro (GF256/RS)
```

---

## ⚠️ Consideraciones y Limitaciones

1. **Misma Red Local:** Ambos dispositivos deben estar conectados al mismo enrutador o punto de acceso Wi-Fi.
2. **Aislamiento de Clientes Wi-Fi (AP Isolation):** Algunos routers públicos o de empresas bloquean la comunicación directa entre dispositivos conectados a la misma red Wi-Fi. En redes domésticas funciona de forma predeterminada.
3. **Pestaña del emisor activa:** Dado que no se almacenan archivos en disco del servidor, el dispositivo emisor debe mantener su pestaña del navegador abierta mientras se completa la descarga.
4. **Firewall:** Si otro dispositivo no puede acceder a `http://<IP>:3000`, verifica que el Firewall de Windows permita conexiones entrantes para Node.js en redes privadas.
