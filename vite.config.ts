import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5176,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    emptyOutDir: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three-vendor';
          }
        },
      },
    },
  },
});
