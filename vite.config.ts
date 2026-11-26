import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Nur auf diesem Rechner erreichbar (Q11): kein Zugriff aus dem Netzwerk.
// Beim Entwickeln (`npm run dev`) leitet Vite Daten- und Medienanfragen an den Server weiter (`npm run server`).
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:4800', '/medien': 'http://127.0.0.1:4800' },
  },
  preview: { host: '127.0.0.1', port: 4173 },
});
