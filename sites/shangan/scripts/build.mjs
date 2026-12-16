import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
const ui = await build({
  entryPoints: ['web/src/main.tsx'],
  external: ['/icons/*', '/guest.js'],
  bundle: true,
  write: false,
  outdir: 'dist/ui',
  jsx: 'automatic',
  target: 'es2022',
  format: 'esm',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
})
const guest = await build({
  entryPoints: ['web/src/guest.js'], bundle: true, write: false,
  target: 'es2022', format: 'esm', minify: true,
})
const assets = { '/guest.js': ['text/javascript;charset=utf-8', guest.outputFiles[0].text] }
for (const file of ui.outputFiles) {
  const ext = file.path.split('.').at(-1)
  assets['/study.' + ext] = [
    ext === 'js' ? 'text/javascript;charset=utf-8' : 'text/css;charset=utf-8',
    file.text,
  ]
}
const icons = readdirSync('web/public/icons').filter((file) => /\.(?:png|svg)$/.test(file))
for (const key of ['logo.svg', 'avatar.svg', 'chongqing.webp', ...icons.map((file) => 'icons/' + file)]) {
  const binary = !key.endsWith('.svg')
  assets['/' + key] = [
    key.endsWith('.png') ? 'image/png' : binary ? 'image/webp' : 'image/svg+xml',
    readFileSync('web/public/' + key, binary ? 'base64' : 'utf8'),
    binary,
  ]
}
assets['/'] = [
  'text/html;charset=utf-8',
  readFileSync('web/index.html', 'utf8')
    .replace('/src/main.tsx', '/study.js')
    .replace('</head>', '<link rel="stylesheet" href="/study.css"></head>'),
]
const shell = Object.keys(assets)
const sw = readFileSync('web/offline-sw.js','utf8')
const version = createHash('sha256').update(sw).update(JSON.stringify(shell.map(path=>assets[path]))).digest('hex')
assets['/offline-sw.js'] = ['text/javascript;charset=utf-8',sw.replace('__SHELL__',JSON.stringify(shell)).replace('__VERSION__',JSON.stringify(version))]
mkdirSync('dist/server', { recursive: true })
mkdirSync('dist/.openai', { recursive: true })
copyFileSync(existsSync('.openai/hosting.json') ? '.openai/hosting.json' : 'hosting.example.json', 'dist/.openai/hosting.json')
await build({
  entryPoints: ['worker/index.js'],
  outfile: 'dist/server/index.js',
  target: 'es2022',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  minify: true,
  define: { __ASSETS__: JSON.stringify(assets) },
})
console.log('Built Sites worker and embedded UI')
