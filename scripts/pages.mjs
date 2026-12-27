// Copy reviewed browser files. Never evaluate submissions or run their build scripts.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { archive } from './games.mjs'
import { runs } from '../app/runs.mjs'

const site = 'https://puri-adityakumar.github.io/one-level-web/'
const policy = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; base-uri 'none'; form-action 'none'"
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function hostedHTML(id, html) {
  if (id === 'ebb') {
    // Only patch the hosted copy of startRun. Resume already calls ui.show(null).
    const before = 'c.state="play",a.show(!0),a.setCrosshair(!0)'
    if (html.split(before).length !== 2) throw new Error('Review EBB menu fix against this build')
    html = html.replace(before, 'c.state="play",me.show(null),a.show(!0),a.setCrosshair(!0)')
  }
  if (!html.includes('<head>')) throw new Error('Missing HTML head in ' + id)
  return html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">')
}

function card(game, build, image) {
  const title = escape(game.title)
  const url = 'play/' + game.id + '/'
  return `<article>
    <a class="art" href="${url}" aria-label="Play ${title}"><img src="${image}" alt="${escape(game.media[0].alt)}" width="1280" height="720"></a>
    <div class="caption"><small>${escape(game.model)}</small><h2>${title}</h2>
    <p>${escape(build.summary)}</p><p class="keys">${escape(build.controls)}</p>
    <div class="buttons"><a class="play" href="${url}" aria-label="Play ${title}">Play game <span>↗</span></a>
    <a href="${escape(game.source)}">Source ↗</a></div>
    ${build.note ? '<p class="note">' + escape(build.note) + '</p>' : ''}</div>
  </article>`
}

function plainFile(file) {
  if (!fs.lstatSync(file).isFile()) throw new Error('Expected plain file ' + file)
  return file
}

export function publish(root, output) {
  const games = archive(root)
  const records = runs(root)
  const pages = path.join(root, 'pages')
  const builds = JSON.parse(fs.readFileSync(path.join(pages, 'builds.json')))
  const media = path.join(pages, 'media')
  if (!fs.lstatSync(media).isDirectory()) throw new Error('Expected a plain media directory')
  fs.mkdirSync(output)
  const cards = []
  const copied = new Set()
  for (const game of records) {
    const { id } = game
    const build = builds[id]
    if (!build && !game.play?.startsWith(site)) continue
    if (!build || !games.has(id) || !game.source || game.play !== site + 'play/' + id + '/' ||
        !build.files.includes('index.html') || game.media[0]?.kind !== 'image')
      throw new Error('Missing or inconsistent game release for ' + id)
    const dest = path.join(output, 'play', id)
    for (const file of build.files) {
      if (!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:html|css|js|woff2|txt)$/.test(file))
        throw new Error('Invalid runtime path ' + file)
      const source = plainFile(path.join(games.get(id), file))
      const target = path.join(dest, file)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      if (file === 'index.html')
        fs.writeFileSync(target, hostedHTML(id, fs.readFileSync(source, 'utf8')))
      else fs.copyFileSync(source, target)
    }
    for (const item of game.media) {
      for (const [url, size] of [[item.src, item.bytes], [item.poster, item.posterBytes]]) {
        if (!url) continue
        const name = path.basename(url)
        if (!/^[a-z0-9-]+\.(?:webp|mp4|webm)$/.test(name) || url !== site + 'media/' + name)
          throw new Error('Invalid media URL for ' + id)
        const source = plainFile(path.join(media, name))
        if (fs.statSync(source).size !== size) throw new Error('Incorrect media size for ' + name)
        fs.mkdirSync(path.join(output, 'media'), { recursive: true })
        fs.copyFileSync(source, path.join(output, 'media', name))
      }
    }
    cards.push(card(game, build, game.media[0].src.slice(site.length)))
    copied.add(id)
  }
  if (!cards.length || Object.keys(builds).some((id) => !copied.has(id)))
    throw new Error('Every hosted game needs a public result')
  const html = fs.readFileSync(path.join(pages, 'index.html'), 'utf8')
  fs.writeFileSync(path.join(output, 'index.html'), html.replace('<!-- games -->', () => cards.join('\n')))
  return copied.size
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log('Prepared games for Pages', publish(process.cwd(), path.resolve('.pages')))
