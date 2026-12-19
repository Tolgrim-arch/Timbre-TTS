# Timbre-TTS

Browser-based TTS voice synthesis studio, voice designer, multitrack editor, and audio export suite.

**Live demo:** https://tolgrim-arch.github.io/Timbre-TTS/

## Key Features

- **Modular TTS synthesis (`engine/`):** Supports multiple providers, including Web Speech API, Kokoro, and a compatible local backend.
- **Voice Designer (`components/voiceDesigner/`):** Signal chain rack with EQ, dynamics, saturation, and precision rotary controls.
- **Waveform & multitrack editor (`components/waveform/`, `components/multitrack/`):** Clip editing, voice activity detection (VAD), waveform peak pyramids, and real-time mixing (`components/mixer/`).
- **Scripts & batch generation (`script/`):** Script editor, pronunciation dictionary, script importers, and batch synthesis.
- **Pro audio export (`audio/core/export/`):** Export to WAV, MP3, FLAC, OGG/Opus, AAC/M4A, ZIP archives, and Ren'Py format, with BS.1770 loudness normalization.
- **Projects & presets (`storage/`, `presets/`, `library/`):** Voice library, command history, session recovery, and customizable keyboard shortcuts.
- **Internationalization (`i18n/`):** Multi-language UI support.

## Project Structure

- `audio/core/` — DSP engine, effects chain, analysis, BS.1770 loudness normalization, multitrack engine, and export encoders.
- `components/` — Studio UI views and panels (voice designer, mixer, multitrack, waveform editor, preferences, export).
- `engine/` — TTS provider registry and backend clients.
- `script/` — Text utilities, pronunciation dictionary, and batch generation.
- `storage/` / `presets/` / `library/` — Schemas, migrations, and local persistence.
- `tests/` — Unit tests using `node:test`.

## Local Development

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
npm run preview
```

## Deployment

This project is automatically built and deployed to **GitHub Pages** via GitHub Actions (`.github/workflows/deploy.yml`) on every push to `main`.
