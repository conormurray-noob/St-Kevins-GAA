// Bundles everything editable in /admin into content/live.json, which the
// site loads straight from GitHub. Publishing from the editor then shows up
// on the site without a Netlify rebuild (each rebuild costs credits).
// Run by .github/workflows/live-content.yml after every editor publish.
//
//   node scripts/build-live-content.mjs
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const dir = new URL('../content/', import.meta.url)
// fixtures and lotto have their own nightly sync and are loaded separately
const SKIP = new Set(['live.json', 'fixtures.json', 'lotto.json'])

const content = {}
for (const f of readdirSync(dir).sort()) {
  if (f.endsWith('.json') && !SKIP.has(f)) content[f.slice(0, -5)] = JSON.parse(readFileSync(new URL(f, dir), 'utf8'))
}
content.news = {}
for (const f of readdirSync(new URL('news/', dir)).sort()) {
  if (f.endsWith('.json')) content.news[`content/news/${f}`] = JSON.parse(readFileSync(new URL(`news/${f}`, dir), 'utf8'))
}

// When the content last changed; the site ignores this file if its own build is newer
const contentTime = Number(execFileSync('git', ['log', '-1', '--format=%ct', '--', ...CONTENT_PATHS()]).toString().trim() || 0)

writeFileSync(new URL('live.json', dir), JSON.stringify({ contentTime, content }) + '\n')
console.log(`content/live.json: ${Object.keys(content).length} sections, ${Object.keys(content.news).length} news stories`)

function CONTENT_PATHS() {
  return ['content', 'public/uploads', ':!content/live.json', ':!content/fixtures.json', ':!content/lotto.json']
}
