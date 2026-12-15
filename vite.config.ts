import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/* Gera dist/sw.js com a lista de todos os arquivos do build (offline real). */
function serviceWorker(): Plugin {
  return {
    name: 'navegagestao-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const doBuild = Object.keys(bundle).filter((f) => !f.endsWith('.map'))
      const publicos: string[] = []
      const varrer = (dir: string, prefixo = '') => {
        for (const f of readdirSync(dir)) {
          const p = join(dir, f)
          if (statSync(p).isDirectory()) varrer(p, prefixo + f + '/')
          else publicos.push(prefixo + f)
        }
      }
      varrer('public')
      const arquivos = ['./', './index.html', ...new Set([...doBuild, ...publicos].map((f) => './' + f))]
      const versao = createHash('sha1').update(arquivos.join('|') + Date.now()).digest('hex').slice(0, 10)
      const sw = readFileSync('sw-template.js', 'utf8')
        .replace('__VERSAO__', versao)
        .replace('__ARQUIVOS__', JSON.stringify(arquivos))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
    },
  }
}

// base './' permite publicar no GitHub Pages (subpasta) e em qualquer servidor.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), serviceWorker()],
  build: { chunkSizeWarningLimit: 900 },
  test: { environment: 'node' },
} as Parameters<typeof defineConfig>[0])
