import { defineConfig } from 'vite'
import { speechApi } from './server/speech.mjs'

export default defineConfig({
  plugins: [speechApi()],
})
