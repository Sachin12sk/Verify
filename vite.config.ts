import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function normalizeBasePath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function resolveViteBasePath(): string {
  // Explicit override (useful for custom domains, e.g. VITE_BASE_PATH=/, or manual CI builds)
  if (process.env.VITE_BASE_PATH && process.env.VITE_BASE_PATH.trim() !== '') {
    return normalizeBasePath(process.env.VITE_BASE_PATH);
  }
  // Automatically derive base path inside GitHub Actions from owner/repo
  if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_REPOSITORY) {
    const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');
    if (owner && repo) {
      if (repo.toLowerCase() === `${owner.toLowerCase()}.github.io`) {
        return '/';
      }
      return normalizeBasePath(repo);
    }
  }
  return '/';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default defineConfig(() => {
  const basePath = resolveViteBasePath();
  const escapedBase = escapeRegExp(basePath);
  let resolvedOutDir = path.resolve(import.meta.dirname, 'dist');
  const pkgJson = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')
  ) as { version?: string };
  const appVersion = pkgJson.version || '1.0.0';
  let appVersionCode = 1;
  try {
    const gradlePath = path.resolve(import.meta.dirname, 'android/app/build.gradle');
    if (fs.existsSync(gradlePath)) {
      const gradleContent = fs.readFileSync(gradlePath, 'utf8');
      const match = gradleContent.match(/^\s*versionCode\s+(\d+)/m);
      if (match) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isInteger(parsed) && parsed >= 1) {
          appVersionCode = parsed;
        }
      }
    }
  } catch {
    appVersionCode = 1;
  }

  return {
    base: basePath,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_VERSION_CODE__: JSON.stringify(appVersionCode),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // Prompt user safely before activating a new version so cart and unsaved edits are never lost
        registerType: 'prompt',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'offline.html',
        ],
        manifest: {
          id: basePath,
          name: 'VEGIFY',
          short_name: 'VEGIFY',
          description:
            'Farm-fresh vegetables, leafy greens, herbs, and seasonal produce delivered fast in IST with WhatsApp checkout.',
          theme_color: '#157A45',
          background_color: '#FCFCFA',
          display: 'standalone',
          orientation: 'portrait',
          start_url: basePath,
          scope: basePath,
          lang: 'en-IN',
          categories: ['shopping', 'food', 'lifestyle'],
          icons: [
            {
              src: `${basePath}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${basePath}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          globPatterns: [
            '**/*.{js,css,html,ico,svg,woff,woff2}',
            'pwa-*.png',
            'apple-touch-icon.png',
            'offline.html',
          ],
          globIgnores: ['**/vendor-recharts-*.js', '**/vendor-xlsx-*.js'],
          navigateFallback: `${basePath}index.html`,
          navigateFallbackDenylist: [
            /^\/api\//,
            new RegExp(`^${escapedBase}sw\\.js$`),
            new RegExp(`^${escapedBase}offline\\.html$`),
            new RegExp(`^${escapedBase}404\\.html$`),
          ],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            // Strictly never cache private admin, delivery, order, or auth endpoints
            {
              urlPattern: /\/api\/(?:admin|delivery|orders|auth|customer|firebase)(?:\/|$|\?)/i,
              handler: 'NetworkOnly',
            },
            // Public catalog uses NetworkFirst so live prices load whenever online
            {
              urlPattern: /\/api\/store\/public/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'vegify-store-public-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 5,
                  maxAgeSeconds: 60 * 60 * 6,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: /\/src\/assets\/images\/.*\.(?:jpg|jpeg|png|webp)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'vegify-catalog-images-cache',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/uploads\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'vegify-uploads-cache',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs resolved via resolveAssetUrl()
      // (including under GitHub Pages subpaths) always exist in production builds,
      // and writes dist/404.html SPA fallback for GitHub Pages direct route navigation.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        configResolved(resolvedConfig): void {
          resolvedOutDir = path.resolve(resolvedConfig.root, resolvedConfig.build.outDir);
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = resolvedOutDir;
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const distIndex = path.resolve(distDir, 'index.html');
          const dist404 = path.resolve(distDir, '404.html');
          if (fs.existsSync(distIndex)) {
            fs.copyFileSync(distIndex, dist404);
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 950,
      modulePreload: {
        resolveDependencies: (_url, deps) =>
          deps.filter(
            (dep) =>
              !dep.includes('vendor-recharts') &&
              !dep.includes('vendor-xlsx')
          ),
      },
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-xlsx',
                test: /node_modules[\\/]xlsx[\\/]/,
              },
              {
                name: 'vendor-recharts',
                test: /node_modules[\\/]recharts[\\/]/,
              },
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](@?firebase)[\\/]/,
              },
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
              {
                name: 'vendor-icons',
                test: /node_modules[\\/]lucide-react[\\/]/,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
