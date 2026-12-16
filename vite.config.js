import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    // Arena serves the dev app through a per-session preview hostname.
    allowedHosts: true,
  },
});
