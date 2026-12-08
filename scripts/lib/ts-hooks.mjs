// Resolver kecil agar `node --import ./scripts/lib/register-ts.mjs file.ts` bisa
// menjalankan modul src/ yang memakai alias `@/` dan import relatif tanpa ekstensi.
// Node ≥ 22.18 sudah menjalankan TypeScript (type stripping) secara bawaan.
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const candidates = (base) => [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]

export async function resolve(specifier, context, next) {
  let base = null
  if (specifier.startsWith('@/')) base = path.join(root, 'src', specifier.slice(2))
  else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
  }
  if (base) {
    const hit = candidates(base).find(file => existsSync(file) && statSync(file).isFile())
    if (hit) return next(pathToFileURL(hit).href, context)
  }
  return next(specifier, context)
}
