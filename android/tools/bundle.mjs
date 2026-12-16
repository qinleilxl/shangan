import { build } from 'esbuild'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const site = '../sites/shangan/web'
const out = process.argv[2] || 'build/assets'
await mkdir(out, { recursive: true })
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['src/app.tsx'],
  outfile: out + '/pad.js',
  bundle: true,
  minify: true,
  target: 'chrome76',
  jsx: 'automatic',
  define: { __SHANGAN_TABLET__: 'true', 'process.env.NODE_ENV': '"production"' },
  // Use a single React instance even when the Sites checkout has its own node_modules.
  alias: { react: '../node_modules/react', 'react-dom': '../node_modules/react-dom' },
  plugins: [
    {
      name: 'guest-store',
      setup(builder) {
        builder.onResolve({ filter: /^\/guest\.js$/ }, () => ({ path: resolve(site, 'src/guest.js') }))
      },
    },
  ],
  external: ['/icons/*', '/chongqing.webp'],
})
await cp(site + '/public/icons', out + '/icons', { recursive: true })
await cp(site + '/public/chongqing.webp', out + '/chongqing.webp')
const startup = (await readFile('src/startup.js', 'utf8')).replace(/\r\n/g, '\n')
const hash = createHash('sha256').update(startup).digest('base64')
await writeFile(
  out + '/index.html',
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'sha256-${hash}'; object-src 'none'; base-uri 'none'; frame-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://fb.fenbike.cn https://fb.fbstatic.cn">
<title>上岸手记</title><link rel="stylesheet" href="/pad.css">
<script defer src="/pad.js"></script></head><body><div id="root"><main class="startup">
<img src="/icons/brand.png" width="62" alt=""><strong>正在打开上岸手记…</strong>
</main></div>
<main class="startup" id="startup-error" role="alert" hidden>
<strong>上岸手记未能打开</strong><span id="startup-detail"></span>
<small>请重新打开。若仍失败，请反馈上方信息和设备型号。请勿清除应用数据。</small>
<a href="/">重新打开</a></main>
<script>${startup}</script></body></html>`,
)
// Use the exact vector outlines from the iPad toolbar.
const assets = '../iPad/Shangan/Assets.xcassets'
let symbols = ''
for (const folder of await readdir(assets)) {
  const name = /^ink-(\w+)\.imageset$/.exec(folder)?.[1]
  if (!name) continue
  const svg = await readFile(assets + '/' + folder + '/' + name + '.svg', 'utf8')
  symbols += svg
    .trim()
    .replace('<svg ', '<symbol id="' + name + '" ')
    .replace('</svg>', '</symbol>')
    .replaceAll('"black"', '"currentColor"')
}
await writeFile(out + '/icons/pad.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + symbols + '</svg>')
const notices = await Promise.all(
  ['react', 'react-dom', 'scheduler', 'dompurify', 'lucide-react', 'fflate'].map(async (name) => {
    const license = await readFile('../node_modules/' + name + '/LICENSE', 'utf8')
    return name + '\n' + license
  }),
)
await writeFile(out + '/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'))
