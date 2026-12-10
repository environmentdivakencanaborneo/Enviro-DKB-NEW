import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')
) as { version: string };

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    define: {
      __APP_VERSION__: JSON.stringify(pkgJson.version),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'react-vendor';
            }
            if (id.includes('/zod/')) {
              return 'zod';
            }
            if (id.includes('/motion/') || id.includes('/framer-motion/')) {
              return 'motion';
            }
            if (id.includes('/lucide-react/')) {
              return 'lucide';
            }
            if (id.includes('/recharts/') || id.includes('/d3-') || id.includes('/victory-vendor/')) {
              return 'recharts';
            }
            if (id.includes('/@firebase/webchannel-wrapper/') || id.includes('/@grpc/') || id.includes('/protobufjs/')) {
              return 'firebase-transport';
            }
            if (id.includes('@firebase/firestore/dist/common')) {
              return 'firebase-firestore-common';
            }
            if (id.includes('/@firebase/firestore/') || id.includes('/firebase/firestore')) {
              return 'firebase-firestore';
            }
            if (
              id.includes('/@firebase/storage/') ||
              id.includes('/@firebase/functions/') ||
              id.includes('/firebase/storage') ||
              id.includes('/firebase/functions')
            ) {
              return 'firebase-storage';
            }
            if (id.includes('/firebase/') || id.includes('/@firebase/')) {
              return 'firebase-core';
            }
          }
        }
      }
    }
  };
});
