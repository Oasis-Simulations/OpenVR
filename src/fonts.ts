// A foreignObject image cannot use the document's web fonts. Preserve the
// metrics of loaded, self-hosted WOFF faces without contacting font CDNs.
const cache = new WeakMap<CSSFontFaceRule, Promise<string>>()
const family = (name: string) => name.trim().replace(/^["']|["']$/g, '').toLowerCase()

async function inline(rule: CSSFontFaceRule, base: string) {
  try {
    const path = rule.style.getPropertyValue('src').match(/url\(["']?([^"')]+\.woff2?(?:\?[^"')]*)?)["']?\)/i)?.[1]
    if (!path) return ''
    const url = new URL(path, base)
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return ''
    const response = await fetch(url, { mode: 'same-origin', cache: 'force-cache', signal: AbortSignal.timeout(2000) })
    if (!response.ok) return ''
    const font = await response.blob()
    if (font.size > 512 * 1024) return ''
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(font)
    })
    const style = rule.style
    return `@font-face{font-family:${style.fontFamily};font-style:${style.fontStyle || 'normal'};
      font-weight:${style.fontWeight || 'normal'};unicode-range:${style.getPropertyValue('unicode-range') || 'U+0-10FFFF'};src:url("${data}")}`
  } catch { return '' } // Keep the CSS fallback stack on restricted pages.
}

export async function panelFonts(families: Set<string>) {
  const active = new Set<string>()
  for (const face of document.fonts) {
    if (face.status === 'loaded' && families.has(family(face.family))) active.add(family(face.family))
  }
  if (!active.size) return ''
  const fonts = []
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList
    try { rules = sheet.cssRules } catch { continue }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule) || !active.has(family(rule.style.fontFamily))) continue
      if (!cache.has(rule)) cache.set(rule, inline(rule, sheet.href ?? document.baseURI))
      fonts.push(cache.get(rule))
      if (fonts.length >= 12) return (await Promise.all(fonts)).join('')
    }
  }
  return (await Promise.all(fonts)).join('')
}
