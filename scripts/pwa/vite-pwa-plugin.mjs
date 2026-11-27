// Vite 插件：构建结束时按 dist 内容生成 Service Worker（版本号由内容哈希决定）
// 只做预缓存清单生成，不做任何运行时依赖注入，保持最小依赖方案。
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const INCLUDE = /\.(html|js|css|svg|png|webmanifest|ico|webp|woff2?)$/i
const EXCLUDE = [/^sw\.js$/, /\.map$/i]

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, acc)
    else acc.push(path)
  }
  return acc
}

export function prhPwa({ outDir = 'dist', templatePath = 'scripts/pwa/sw-template.js' } = {}) {
  return {
    name: 'prh-pwa-service-worker',
    apply: 'build',
    closeBundle() {
      const distDir = resolve(outDir)
      const files = walk(distDir).filter(
        (file) => INCLUDE.test(file) && !EXCLUDE.some((pattern) => pattern.test(relative(distDir, file))),
      )
      const urls = files
        .map((file) => '/' + relative(distDir, file).split(/[\\/]/).join('/'))
        .sort()

      for (const required of ['/index.html', '/offline.html', '/manifest.webmanifest']) {
        if (!urls.includes(required)) urls.unshift(required)
      }

      const hash = createHash('sha256')
      for (const url of urls) {
        const file = join(distDir, url.replace(/^\//, ''))
        hash.update(url)
        try {
          hash.update(readFileSync(file))
        } catch {
          hash.update('missing')
        }
      }
      const version = hash.digest('hex').slice(0, 12)

      const template = readFileSync(resolve(templatePath), 'utf8')
      const output = template
        .replace('__PRH_SW_VERSION__', version)
        .replace('__PRH_PRECACHE__', JSON.stringify(urls, null, 2))

      writeFileSync(join(distDir, 'sw.js'), output, 'utf8')
      console.log(`\n[prh-pwa] sw.js 已生成：version=${version}，预缓存 ${urls.length} 个静态资源`)
    },
  }
}