import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import viteCompression from 'vite-plugin-compression'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    viteCompression({
      algorithm: 'gzip',
      ext: '.gz',
      threshold: 10240
    })
  ],
  base: '/zongce/',
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/element-plus')) return 'element-plus'
          if (id.includes('node_modules/@element-plus')) return 'element-plus'
          if (id.includes('node_modules/xlsx')) return 'xlsx'
          if (id.includes('node_modules/vue') || id.includes('node_modules/vue-router') || id.includes('node_modules/axios')) return 'vendor'
        }
      }
    },
    chunkSizeWarningLimit: 1000
  },
  server: {
    proxy: {
      '/zongce/api': {
        target: 'http://localhost:3000',
        rewrite: (path) => path.replace('/zongce/api', '/api'),
      },
      '/zongce/uploads': {
        target: 'http://localhost:3000',
        rewrite: (path) => path.replace('/zongce/uploads', '/uploads'),
      },
    },
  },
})
