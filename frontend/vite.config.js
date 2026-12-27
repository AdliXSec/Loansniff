import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  if (command === 'build' && !loadEnv(mode, import.meta.dirname).VITE_API_URL) {
    console.warn('VITE_API_URL is not set: this build looks for the API on its own address.');
  }
  // On your own computer the page and the API share one address, so no other settings are needed.
  const proxy = { '/api': process.env.API || 'http://localhost:8080' };
  const port = Number(process.env.PORT) || 5173;
  return { plugins: [react()], server: { port, proxy }, preview: { port, proxy } };
});
