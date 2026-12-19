import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/Timbre-TTS/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
