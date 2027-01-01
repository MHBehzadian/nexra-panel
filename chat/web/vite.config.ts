import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'

export default defineConfig({
    plugins: [
        react(),
        {
            // The Go binary embeds dist/, so the folder has to exist in git.
            name: 'keep-dist',
            closeBundle: () => writeFileSync(new URL('./dist/.gitkeep', import.meta.url), ''),
        },
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { port: 5174, proxy: { '/api': 'http://127.0.0.1:8090' } },
})
