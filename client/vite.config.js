import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  base: '/zongce/',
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
