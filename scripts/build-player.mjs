import { build } from 'esbuild'
import { threeBanner } from './build-ports.mjs'

// The optional computer-pairing player is only used by the hosted project.
await build({
  entryPoints: ['play/player.js'], outfile: 'dist/player.js', bundle: true,
  format: 'iife', target: 'es2022', minify: true, logLevel: 'info',
  banner: { js: await threeBanner() },
})
