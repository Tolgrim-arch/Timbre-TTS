# Timbre-TTS

Estudio de síntesis de voz TTS, diseño vocal, edición multipista y exportación de audio en el navegador.

**Demo en vivo:** https://tolgrim-arch.github.io/Timbre-TTS/

## Características principales

- **Síntesis de voz (TTS) modular:** Soporte para múltiples proveedores (`engine/`), incluyendo Web Speech API, Kokoro y backend local compatible.
- **Diseño vocal (`components/voiceDesigner/`):** Cadena de señal con ecualizador, dinámica, saturación y controles rotativos de precisión.
- **Editor de onda y multipista (`components/waveform/`, `components/multitrack/`):** Edición de clips, detección de actividad de voz (VAD), picos de forma de onda y mezcla en tiempo real (`components/mixer/`).
- **Guiones y lotes (`script/`):** Editor de guiones, diccionario de pronunciación, importadores y generación por lotes.
- **Exportación profesional (`audio/core/export/`):** Exportación en WAV, MP3, FLAC, OGG/Opus, AAC/M4A, paquetes ZIP y exportación para Ren'Py, con normalización de sonoridad BS.1770.
- **Gestión de proyectos y presets (`storage/`, `presets/`, `library/`):** Biblioteca de voces, historial de comandos, recuperación de sesión y atajos de teclado configurables.
- **Internacionalización (`i18n/`):** Interfaz preparada para múltiples idiomas.

## Estructura del proyecto

- `audio/core/` — Motor DSP, efectos, análisis, normalización BS.1770, multipista y codificadores de exportación.
- `components/` — Vistas y paneles de la interfaz (estudio, diseñador vocal, mezclador, multipista, preferencias, exportación).
- `engine/` — Registro de proveedores TTS y clientes de backend.
- `script/` — Utilidades de texto, diccionario de pronunciación y generación por lotes.
- `storage/` / `presets/` / `library/` — Esquemas, migraciones y persistencia local.
- `tests/` — Pruebas unitarias con `node:test`.

## Desarrollo local

```bash
npm install
npm run dev
```

Para compilar la versión de producción:

```bash
npm run build
npm run preview
```

## Despliegue

El proyecto se despliega automáticamente en **GitHub Pages** mediante GitHub Actions (`.github/workflows/deploy.yml`) en cada push a la rama `main`.
