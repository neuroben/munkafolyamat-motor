/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { visualizer } from 'rollup-plugin-visualizer'
import path from 'node:path'

const shouldOpenVisualizer = process.env.VITE_VISUALIZER_OPEN === 'true'
const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET ?? 'http://localhost:8088'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), visualizer({ open: shouldOpenVisualizer })],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'form-builder',
              test: (id) =>
                id.includes('@ginkgo-bioworks/react-json-schema-form-builder') ||
                id.includes('src/vendor/react-json-schema-form-builder') ||
                id.includes('src\\vendor\\react-json-schema-form-builder'),
            },
            {
              name: 'rjsf-vendor',
              test: (id) => id.includes('@rjsf/') || id.includes('ajv'),
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@ginkgo-bioworks/react-json-schema-form-builder': path.resolve(
        import.meta.dirname,
        'src/vendor/react-json-schema-form-builder/src/index.ts'
      ),
    },
    dedupe: ['react', 'react-dom']
  },
  test: {
    setupFiles: ['./src/test/setup.ts'],
    // Its icon imports have no file extension, which Node cannot resolve on its own.
    server: { deps: { inline: [/@rjsf\/react-bootstrap/] } },
  },
  preview: {
    host: true,
    allowedHosts: ['localhost', '127.0.0.1', 'szakdoga.bencearon.hu', 'www.szakdoga.bencearon.hu'],
  },
  server: {
    allowedHosts: ['localhost', '127.0.0.1', 'szakdoga.bencearon.hu', 'www.szakdoga.bencearon.hu'],
    proxy: {
      '/api': {
        target: devProxyTarget,
        changeOrigin: true
      }
    }
  }
})
