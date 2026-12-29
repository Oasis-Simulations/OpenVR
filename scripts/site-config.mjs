// One hostname drives the client, exact-origin checks, URLs and game routing.
// Deliberately pass only this public value through to esbuild.
export function siteConfig(host = 'openvr.dev') {
  if (typeof host !== 'string' || host.length > 221 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) {
    throw Error('OPENVR_HOST must be a lowercase DNS name, such as games.example.org, without a scheme, path or port.')
  }
  return {
    host,
    define: { __OPENVR_HOST__: JSON.stringify(host) },
    vercel(config) {
      const match = config.routes.find(route => route.dest === '/api/play')?.missing?.find(item => item.type === 'host')
      if (!match) throw Error('Missing game host route')
      // Every other host is a game. Anchored, so a name in front never counts.
      match.value = '^' + host.replaceAll('.', '\\.') + '$'
      for (const group of config.headers ?? []) for (const header of group.headers) {
        if (header.key === 'Content-Security-Policy') header.value = header.value.replaceAll('*.play.openvr.dev', '*.play.' + host).replace('https://electrical.openvr.dev', "'none'")
      }
      return config
    },
  }
}
