import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:3001'

export default defineConfig(({ mode }) => {
  const isDev = mode === 'development'

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    build: {
      sourcemap: isDev ? 'inline' : false,
      minify: !isDev,
    },
    server: {
      host: process.env.HOST || '0.0.0.0',
      port: Number.parseInt(process.env.VITE_PORT || '5173', 10),
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    preview: {
      host: process.env.HOST || '0.0.0.0',
      port: Number.parseInt(process.env.PREVIEW_PORT || '4173', 10),
    },
  }
})
