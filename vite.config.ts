import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const rootDir = import.meta.dirname;
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, './src'),
        'lucide-react': path.resolve(rootDir, './src/components/ui/googleIconsCompat.tsx'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@supabase/supabase-js',
        'firebase/app',
        'firebase/auth',
        'clsx',
        'tailwind-merge',
        'framer-motion',
        'motion/react',
        'lenis',
        'socket.io-client',
        'date-fns',
        'date-fns/locale',
        'react-day-picker',
        '@radix-ui/react-slot',
        'class-variance-authority',
        '@vis.gl/react-google-maps',
        'exceljs',
        'xlsx',
        'jspdf',
        'html-to-image',
        'pdfjs-dist',
      ],
    },
    build: {
      modulePreload: { polyfill: false },
      cssCodeSplit: false,
      assetsInlineLimit: 8192,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('canonicalNetworkSeed')) return 'data-canonical-seed';
            if (!id.includes('node_modules')) return;
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('@supabase/')) return 'vendor-supabase';
            if (id.includes('pdfjs-dist')) return 'vendor-pdfjs';
            if (id.includes('jspdf') || id.includes('html-to-image') || id.includes('html2canvas')) return 'vendor-pdf';
            if (id.includes('exceljs') || id.includes('xlsx')) return 'vendor-excel';
            if (id.includes('googleIconsCompat')) return 'vendor-icons';
            if (id.includes('framer-motion') || id.includes('/motion/')) return 'vendor-motion';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify — file watching is disabled to prevent flickering during agent edits.
      hmr: hmrDisabled ? false : undefined,
      watch: hmrDisabled
        ? null
        : {
            ignored: [
              '**/data/**',
              '**/apps/**',
              '**/public/downloads/**',
              '**/.git/**',
              '**/*.sql',
            ],
          },
    },
  };
});
