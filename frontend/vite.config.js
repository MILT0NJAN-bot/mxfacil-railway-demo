import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const previewApi = mode === 'local-preview' ? 'http://[::1]:3001' : 'http://localhost:3001'

  return {
    plugins: [react()],
    server: {
      port: 5173,
      historyApiFallback: true,   // React Router: sirve index.html en cualquier ruta
      proxy: {
        '/uploads': previewApi,
        '/api': {
          target: previewApi,
          changeOrigin: true,
        },
      },
    }
  }
})
