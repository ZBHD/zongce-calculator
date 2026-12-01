import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
  ],
  base: '/',
  build: {
    // 语法降级目标：与 package.json 的 browserslist 对齐。Vue 3 的底线是
    // ES2015 + Proxy（iOS 12 / Chrome 61 起），再往下无法 polyfill。
    // 不配 target 时 Vite 会按较新的基线产出，老内核（微信/国产浏览器）会直接白屏。
    target: ['es2015', 'chrome61', 'safari12', 'firefox60', 'edge18'],
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@element-plus/icons-vue')) return 'element-icons'
          if (id.includes('node_modules/element-plus') || id.includes('node_modules/@element-plus')) return 'element-plus'
          if (id.includes('node_modules/xlsx')) return 'xlsx'
          if (id.includes('node_modules/vue') || id.includes('node_modules/vue-router') || id.includes('node_modules/axios')) return 'vendor'
        }
      }
    },
    chunkSizeWarningLimit: 1000
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
      },
      '/uploads': {
        target: 'http://localhost:3000',
      },
    },
  },
})
