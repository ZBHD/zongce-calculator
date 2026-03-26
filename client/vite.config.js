import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  base: '/project/zongce/',
  server: {
    proxy: {
      '/project/zongce/api': {
        target: 'http://localhost:3000',
        rewrite: (path) => path.replace('/project/zongce/api', '/api'),
      },
      '/project/zongce/uploads': {
        target: 'http://localhost:3000',
        rewrite: (path) => path.replace('/project/zongce/uploads', '/uploads'),
      },
    },
  },
})
