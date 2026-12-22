// A single portable HTML page and the iPad runtime. No external resources,
// user data, exam material, private site identity or server required.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const web = 'sites/shangan/web'
const guest = web + '/src/guest.js'
const options = {
  write: false,
  platform: 'browser',
  format: 'iife',
  bundle: true,
  minify: true,
  charset: 'utf8',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
}
const native = await build({
  ...options,
  entryPoints: [guest],
  target: 'ios16',
  inject: ['./scripts/ipad-webkit.mjs'],
  footer: { js: '/*! fflate\n' + (await readFile('node_modules/fflate/LICENSE', 'utf8')) + '*/' },
  define: { ...options.define, __SHANGAN_TABLET__: 'true' },
})
// esbuild can turn lookbehind literals into RegExp constructors, but cannot make them work on 16.0.
if (/\(\?<[!=]/.test(native.outputFiles[0].text))
  throw Error('The iPad runtime requires a lookbehind-free bundle')
await writeFile('iPad/Shangan/Resources/Offline.txt', native.outputFiles[0].text)
if (process.argv.includes('--ipad-only')) process.exit(0)
const images = {}
for (const name of [
  'chongqing.webp',
  ...(await readdir(web + '/public/icons')).filter((n) => n.endsWith('.png')).map((n) => 'icons/' + n),
]) {
  const data = await readFile(web + '/public/' + name)
  images['/' + name] = 'data:image/' + name.split('.').at(-1) + ';base64,' + data.toString('base64')
}
const svg = await readFile(web + '/public/icons/controls.svg', 'utf8')
const result = await build({
  ...options,
  entryPoints: [web + '/src/main.tsx'],
  jsx: 'automatic',
  outdir: 'dist',
  external: ['/icons/*'],
  plugins: [
    {
      name: 'offline',
      setup(b) {
        b.onResolve({ filter: /^\/guest\.js$/ }, () => ({ path: resolve(guest) }))
        b.onLoad({ filter: /\/web\/src\/.*\.tsx$/ }, async ({ path }) => {
          const src = await readFile(path, 'utf8')
          const contents = src
            .replaceAll('/icons/controls.svg#', '#')
            .replace(/src="(\/icons\/[\w-]+\.png|\/chongqing\.webp)"/g, 'src={window.offlineImages["$1"]}')
            .replace(/src=\{([^{}\n]+\/icons\/[^{}\n]+)\}/g, (_, expr) =>
              expr.includes('offlineImages')
                ? 'src={' + expr + '}'
                : 'src={window.offlineImages[' + expr + ']}',
            )
          return { loader: 'tsx', contents }
        })
      },
    },
  ],
})
const css = result.outputFiles
  .find((f) => f.path.endsWith('.css'))
  .text.replaceAll('/icons/figure.png', images['/icons/figure.png'])
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script')
const html =
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="shangan-standalone"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; worker-src \'self\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>上岸手记 · 离线练习</title><style>' +
  css +
  '</style><div hidden>' +
  svg +
  '</div><div id="root">正在打开本机题库…</div><script>window.offlineImages=' +
  JSON.stringify(images) +
  ';' +
  js +
  '</script></html>'
await mkdir('data/offline', { recursive: true })
await writeFile('data/offline/Shangan.html', html)
// Serve these two files together from a dedicated HTTPS origin. Never include
// anything else from data/offline (in particular, the private bank).
const webDir = 'data/offline/web'
await mkdir(webDir, { recursive: true })
const sw = await readFile(web + '/offline-sw.js', 'utf8')
const version = createHash('sha256').update(sw).update(html).digest('hex')
await writeFile(webDir + '/index.html', html)
await writeFile(
  webDir + '/offline-sw.js',
  sw.replace('__SHELL__', '["/","/index.html"]').replace('__VERSION__', JSON.stringify(version)),
)
execFileSync('zip', ['-q', '-X', '-FS', '../Shangan-Web.zip', 'index.html', 'offline-sw.js'], { cwd: webDir })
console.log('Created data/offline/Shangan.html, Shangan-Web.zip and the bundled iPad runtime')
