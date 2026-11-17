# ⚡ RayoDrop P2P

> **Transferencia de archivos y notas ultrarrápida punto a punto en tu red local (Wi-Fi / LAN).**  
> Cero almacenamiento en servidor, cero persistencia en disco y **0 dependencias externas** (Node.js nativo puro).

---

<p align="center">
  <img src="docs/screenshots/rayodrop-browser.png" alt="RayoDrop en ejecución en navegador integrado" width="100%" style="border-radius: 14px; box-shadow: 0 16px 36px rgba(0,0,0,0.4);" />
</p>
<p align="center">
  <em>⚡ RayoDrop en ejecución real: Detección automática de dispositivos en la red Wi-Fi y carga directa por arrastre.</em>
</p>

<p align="center">
  <img src="docs/screenshots/rayodrop-dashboard.jpg" alt="RayoDrop Dashboard Emisor con QR y PIN" width="68%" style="border-radius: 14px; vertical-align: middle; box-shadow: 0 16px 36px rgba(0,0,0,0.4);" />
  &nbsp;
  <img src="docs/screenshots/rayodrop-mobile-receive.png" alt="RayoDrop Móvil Receptor Real" width="28%" style="border-radius: 14px; vertical-align: middle; box-shadow: 0 16px 36px rgba(0,0,0,0.4);" />
</p>
<p align="center">
  <em>Izquierda: Modo de compartición dual (QR para móviles y PIN de 6 dígitos para PC) &nbsp;|&nbsp; Derecha: Vista móvil responsiva real del receptor</em>
</p>

---

## 🎯 Objetivo y Filosofía

**RayoDrop** elimina la fricción de pasar fotos, PDFs, instaladores, textos y enlaces entre dispositivos cercanos (iPhone, Android, Mac, Windows, Linux) sin necesidad de cables, cuentas, nubes ni aplicaciones de terceros:

- **🔒 Cero Almacenamiento en Servidor:** Los archivos nunca se almacenan en el disco ni en intermediarios.
- **⚡ Streaming en Tiempo Real:** Los datos viajan en bloques (*chunks* de 512 KB) directamente desde el navegador del emisor hacia el socket HTTP del receptor con un consumo de RAM plano e invariable.
- **🌐 Detección Automática en Wi-Fi:** Al abrir RayoDrop en dos dispositivos de la misma red, se detectan entre sí automáticamente para enviar con 1 solo clic.
- **📦 0 Dependencias:** Creado 100% con APIs estándar de Node.js (`http`, `fs`, `crypto`, `os`, `path`) y Vanilla JavaScript. No requiere `node_modules` ni `npm install`.

---

## ✨ 3 Formas de Compartir (Diseñadas para Cada Caso)

### 1. 📡 Dispositivos detectados en tu Wi-Fi (Auto-descubrimiento)
- Si ambos dispositivos tienen abierta la página en la misma red Wi-Fi, **se detectan automáticamente**.
- Haz clic en **"▷ Enviar directo"** en la tarjeta del receptor (ej. *iPhone de Andrea*, *MacBook Air*, *PC Windows*).
- Al receptor le aparece un aviso en pantalla: *"¿Aceptar transferencia?"* $\rightarrow$ Aceptar y descarga instantánea.

### 2. 📲 Opción A: Celulares y Tablets (Código QR Nativo)
- Abre la cámara nativa de cualquier teléfono (iOS, Android, iPadOS) y escanea el código QR en pantalla.
- La descarga inicia directamente en el navegador del móvil sin instalar apps.
- Motor QR propio programado en JS nativo con aritmética de campos de Galois GF(256) y Reed-Solomon.

### 3. 💻 Opción B: Otra Computadora o Navegador (PIN de 6 dígitos o Enlace Corto)
- ¿No tienes cámara en tu PC o no tienes Teams/WhatsApp a mano para enviar un link largo?
- Solo dile el PIN de 6 dígitos al receptor (ej: `391 936`).
- El receptor entra a la dirección base `http://<IP_LOCAL>:3000`, ingresa el PIN y descarga.
- También incluye enlace directo corto: `http://<IP_LOCAL>:3000/receive/391936`.

---

## 📝 Portapapeles LAN (Texto y Enlaces Rápidos)

¿Solo quieres pasar una contraseña, un enlace largo o un fragmento de código entre tu PC y tu teléfono?
- Pega el texto en la pestaña de notas.
- Se genera un PIN y QR para el texto.
- En el receptor aparece formateado con un botón **"📋 Copiar texto al portapapeles"** en 1 clic.

---

## 🚀 Inicio Rápido

### Requisitos
- **Node.js:** Versión 18+ (optimizado y probado en Node.js v24+).
- **Dependencias:** `0` (no requiere `npm install`).

### 1. Iniciar el servidor
Abre una terminal en la carpeta del proyecto y ejecuta:

```powershell
node server.js
```

Opcionalmente puedes especificar un puerto:
```powershell
node server.js 8080
```

En consola verás tu IP local detectada automáticamente:
```text
  ╔══════════════════════════════════════════════╗
  ║               ⚡  RayoDrop                   ║
  ╠══════════════════════════════════════════════╣
  ║  Local:   http://localhost:3000             ║
  ║  Red LAN: http://192.168.0.17:3000         ║
  ║  Node.js: v24.21.0                           ║
  ║  P2P:     Archivos y Textos sin persistencia ║
  ║  Wi-Fi:   Detección de dispositivos activa   ║
  ╚══════════════════════════════════════════════╝
```

---

## 🧪 Pruebas Automatizadas (57/57 ✅)

El proyecto cuenta con suites automatizadas que validan todas las capas del sistema:

### Suite 1: Integración y Componentes (31 pruebas)
```powershell
node test.js
```
*Valida: interfaces de red, tokens efímeros, generador QR, validador de rutas y archivos estáticos.*

### Suite 2: Seguridad, Memoria RAM y Portapapeles (26 pruebas)
```powershell
node test_phase3.js
```
*Valida: mitigación de Path Traversal, garantía de un solo uso por token, consumo de memoria RAM plano en transferencias de 50 MB+, integridad criptográfica SHA-256 emisor $\leftrightarrow$ receptor y resolución de texto por PIN.*

---

## 🧱 Estructura del Proyecto

```text
P2P/
├── AGENTS.md                  # Reglas de trabajo, arquitectura y bitácora de fases
├── README.md                  # Manual completo con capturas y guía de arquitectura
├── server.js                  # Servidor HTTP nativo, presencia Wi-Fi y streaming P2P
├── test.js                    # Suite de pruebas automatizadas (Fases 1 y 2)
├── test_phase3.js             # Suite de pruebas de seguridad y memoria (Fase 3)
├── docs/
│   └── screenshots/
│       ├── rayodrop-browser.png        # Captura real en vivo desde el navegador
│       ├── rayodrop-dashboard.jpg      # Captura del dashboard con QR y PIN
│       └── rayodrop-mobile-receive.png # Captura real de la vista móvil receptora
├── lib/
│   ├── network.js             # Detección de IP local LAN IPv4 (RFC 1918)
│   └── tokenStore.js          # Almacenamiento efímero de tokens y alias PIN en RAM
└── public/
    ├── index.html             # Dashboard de emisor, presencia Wi-Fi, QR y PIN
    ├── receive.html           # Vista de receptor con barra de progreso y visor de texto
    └── qr.js                  # Motor generador de códigos QR puro en JS (GF256/RS)
```

---

## ⚠️ Consideraciones de Red

1. **Misma Red Wi-Fi:** Los dispositivos deben pertenecer a la misma subred local.
2. **Aislamiento de Clientes (AP Isolation):** En algunas redes públicas o de oficinas muy restringidas, el router puede bloquear la visibilidad entre clientes Wi-Fi. En redes domésticas funciona de forma predeterminada.
3. **Pestaña del Emisor Activa:** Como el archivo no se sube a ningún servidor, el emisor debe mantener su pestaña abierta mientras el receptor descarga.
