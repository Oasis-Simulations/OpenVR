// Pure functions shared by the CLI, browser uploader and trusted server. The
// server recomputes every result. A client-supplied review never grants access.
const MiB = 1024 ** 2
export const limits = Object.freeze({
  zip: 4096 * MiB, total: 5120 * MiB, file: 1024 * MiB, entries: 25_000, chunk: 3 * MiB,
  manifest: 3500 * 1024, projects: 12, versions: 12, projectBytes: 12 * 1024 * MiB,
  ownerBytes: 12 * 1024 * MiB, dailyBytes: 16 * 1024 * MiB,
  text: 64 * MiB, html: 4 * MiB,
})

export class BuildError extends Error {
  constructor(code, message, fix = 'Check the built export and try again.', path) {
    super(message)
    this.name = 'BuildError'
    this.code = code
    this.fix = fix
    if (path) this.path = path
  }
}
const reject = (...args) => { throw new BuildError(...args) }
const allowed = /\.(?:html?|js|mjs|json|webmanifest|wasm|css|txt|md|csv|xml|tmx|tsx|fnt|atlas|obj|mtl|glsl|vert|frag|wgsl|png|jpe?g|gif|webp|avif|svg|ico|ktx2?|glb|gltf|mp3|ogg|oga|opus|wav|m4a|aac|flac|mp4|m4v|weba|webm|ogv|woff2?|ttf|otf|bin|data|buf|drc|fbx|stl|ply|hdr|exr|dds|tga|basis|vox|vrm|cube|splat|pck|rpgmvp|bytes|unityweb|ske|skel|anim|pack|tilemap|shader|spv|webvtt|vtt|cap|cbor|midi?)$/i
const docs = /(?:^|\/)(?:licen[cs]e|notice|copying|copyright|authors|readme)$/i
export const scanText = name => /\.(?:html?|[cm]?js|css)$/i.test(name)
const label = path => String(path).replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 160)
const utf8 = new TextEncoder()

export function validateEntries(entries) {
  if (!Array.isArray(entries) || !entries.length) reject('empty', 'The export is empty.', 'Choose your built folder or ZIP.')
  if (entries.length > limits.entries) reject('file_limit', 'The export has more than 25,000 files.', 'Combine static assets before exporting.')
  let size = 0, code = 0
  const names = new Set()
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2) reject('invalid_manifest', 'Invalid file list.')
    const [path, bytes] = entry
    if (typeof path !== 'string') reject('unsafe_path', 'Expected a file path.')
    const shown = label(path)
    if (!path || path.length > 512 ||
        /[\x00-\x1f\x7f\\:?#]/.test(path) || path.split('/').some(part => !part || part.startsWith('.') || part === 'node_modules')) {
      reject('unsafe_path', 'Unsafe file path “' + shown + '”.', 'Check hidden files, empty directories and parent paths. Upload a clean web export.', shown)
    }
    if (names.has(path)) reject('duplicate_file', 'Repeated file “' + shown + '”.', 'Give each file a unique path.', shown)
    names.add(path)
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > limits.file) {
      reject('file_size', 'Invalid size for “' + shown + '”.', 'Keep each asset within 1 GB.', shown)
    }
    if ((!allowed.test(path) && !docs.test(path)) || /(?:^|\/)(?:package(?:-lock)?|openvr|tsconfig|vercel)\.json$|\.tsx$/i.test(path)) {
      reject('unsupported_file', 'Cannot serve “' + shown + '”.', 'Choose the built game only. Check for source, maps, configuration and unsupported file types.', shown)
    }
    size += bytes
    if (size > limits.total) reject('total_size', 'Unpacked game exceeds 5 GB.', 'Compress large media and export again.')
    if (scanText(path)) code += bytes
    if (/\.html?$/i.test(path) && bytes > limits.html) reject('html_size', 'Large HTML page “' + shown + '”.', 'Move assets out of the HTML to keep each page within 4 MB.', shown)
    if (code > limits.text) reject('code_size', 'The combined HTML, CSS and JavaScript exceeds 64 MB.', 'Store large embedded data in separate files.')
  }
  if (!names.has('index.html')) reject('missing_index', 'Missing index.html at the top of the export.', 'Choose the folder containing index.html or ZIP its contents directly.', 'index.html')
  if (!size) reject('empty', 'Your game contains no data.', 'Rebuild the export.')
  if (utf8.encode(JSON.stringify(entries)).length > limits.manifest) reject('manifest_size', 'The file list exceeds 3.4 MB.', 'Shorten filenames or group assets.')
  return size
}

const clean = (s, n) => typeof s === 'string' ? s.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, n) : ''
export function suggestions(input = {}) {
  const result = {}
  for (const [key, size] of Object.entries({ title: 80, description: 400, genre: 32, controls: 500, players: 80 })) {
    const value = key === 'players' && typeof input?.players === 'number' ? String(input.players) : input?.[key]
    const text = clean(value, size)
    if (text && text.toLowerCase() !== 'auto') result[key] = text
  }
  return result
}

// Static dependency checks are deliberately non-executing. The game CSP also
// blocks off-site fetches and service workers, including runtime-generated URLs.
export function scanExport(entries) {
  const names = new Set(entries.map(([path]) => path))
  const findings = []
  const details = {}
  const references = new Set()
  let overflow = false, webxr = false
  function report(path, message, fix) {
    if (findings.length < 12) findings.push({ path, message, fix, severity: 'error' })
  }
  function reference(file, raw) {
    if (findings.length >= 12 || overflow) return
    const url = raw.trim().replaceAll('&amp;', '&')
    if (!url || /^(?:data:|blob:|#)/i.test(url)) return
    const quoted = label(url)
    if (/^[a-z][a-z\d+.-]*:|^\/|\\/i.test(url)) {
      return report(file, 'The resource “' + quoted + '” is not relative.', 'Bundle this resource and reference it relative to ' + file + '.')
    }
    let resolved
    try {
      const directory = file.split('/').slice(0, -1).map(encodeURIComponent).join('/')
      const target = new URL(url, 'https://export.invalid/' + (directory ? directory + '/' : ''))
      if (target.origin !== 'https://export.invalid') throw new Error()
      resolved = decodeURIComponent(target.pathname.slice(1))
    } catch {
      return report(file, 'Malformed resource URL.', 'Check the path and URL encoding in ' + file + '.')
    }
    if (!resolved || resolved.endsWith('/')) resolved += 'index.html'
    if (references.has(resolved)) return
    if (references.size >= 50000) { overflow = true; return }
    references.add(resolved)
    if (!names.has(resolved)) report(file, 'Missing “' + label(resolved) + '”.', 'Include the file in your export and match the exact case of its name.')
  }
  function script(path, text) {
    if (/["'`]immersive-vr["'`]/.test(text)) webxr = true
    const imports = /(?:\bimport\s*(?:\(\s*)?|\bfrom\s*)["']([^"'\n]{1,1024})["']/g
    for (const [, value] of text.matchAll(imports)) {
      if (/^(\.|\/|[a-z][a-z\d+.-]*:)/i.test(value)) reference(path, value)
    }
  }
  function styles(path, text) {
    for (const [, value] of text.matchAll(/(?:\burl\(\s*|@import\s+)["']?([^"'\r\n\s)]{1,1024})["']?\s*\)?/gi)) reference(path, value)
  }
  function inspect(path, text) {
    if (findings.length >= 12) return
    if (/\.css$/i.test(path)) return styles(path, text)
    if (/\.m?js$/i.test(path)) return script(path, text)
    if (path === 'index.html') {
      if (!text.trim()) report(path, 'The entry page is empty.', 'Export a playable index.html.')
      const title = text.match(/<title\b[^<>]*>([^<]{1,500})<\/title>/i)?.[1]
      if (title) details.title = clean(title.replaceAll('&amp;', '&'), 80)
    }
    // A bounded forward scan skips comments and raw JS/CSS contents.
    // Repeated malformed opening tags must not trigger repeated full scans.
    const pattern = /<!--|<(?:script|style|img|video|audio|source|track|embed|object|iframe|base|link)\b[^<>]*>/gi
    for (let match; (match = pattern.exec(text)) && findings.length < 12;) {
      const tag = match[0]
      if (tag === '<!--') {
        const end = text.indexOf('-->', pattern.lastIndex)
        if (end < 0) break
        pattern.lastIndex = end + 3
        continue
      }
      if (/^<(?:iframe|embed|object|base)\b/i.test(tag)) {
        report(path, 'Embedded pages and base URL overrides are unsupported.', 'Export a standalone page with relative asset links.')
        continue
      }
      for (const attr of tag.matchAll(/\s(?:src|href|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
        reference(path, attr[1] ?? attr[2] ?? attr[3])
      }
      if (!/^<(?:script|style)\b/i.test(tag)) continue
      const style = /^<style\b/i.test(tag)
      const close = style ? /<\/style\s*>/gi : /<\/script\s*>/gi
      close.lastIndex = pattern.lastIndex
      const end = close.exec(text)
      if (!end) {
        report(path, 'Unclosed script or style element.', 'Add the closing tag and rebuild.')
        break
      }
      const code = text.slice(pattern.lastIndex, end.index)
      pattern.lastIndex = close.lastIndex
      if (style) styles(path, code)
      else if (/\bimportmap\b/i.test(tag)) {
        try {
          const map = JSON.parse(code)
          for (const mapping of [map.imports, ...Object.values(map.scopes || {})]) {
            for (const value of Object.values(mapping || {})) if (typeof value === 'string' && !value.endsWith('/')) reference(path, value)
          }
        } catch { report(path, 'Invalid import map.', 'Provide valid JSON for your module imports.') }
      } else script(path, code)
    }
  }
  function result() {
    if (overflow && findings.length < 12) report('index.html', 'Too many dependencies to verify.', 'Split the export into fewer static resources.')
    return { valid: !findings.length, findings, details, webxr, checks: [
      'Root index.html and safe file paths', 'File types and upload limits',
      references.size + ' distinct static asset references checked',
    ] }
  }
  return { inspect, result }
}
