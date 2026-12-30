import * as T from 'three'

// How the camera turns light into a picture: the AgX curve, with a little more
// contrast and color. Highlights fade to white instead of clipping to a hue.
export const FILM = `
vec3 filmCurve(vec3 x) { vec3 a = x * x, b = a * a; return 15.5 * b * a - 40.14 * b * x + 31.96 * b - 6.868 * a * x + 0.4298 * a + 0.1191 * x - 0.00232; }
vec3 film(vec3 c) {
  const mat3 toWide = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956), toHere = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  const mat3 pull = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 push = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  c = pull * (toWide * c); c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0); c = filmCurve(c);
  c = pow(max(c, 0.0), vec3(1.24)) * 1.06; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = l + (c - l) * 1.22;
  return clamp(toHere * pow(max(push * c, 0.0), vec3(2.2)), 0.0, 1.0);
}`
const C = T.ShaderChunk
C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\( ?vec3 color ?\) ?\{[^}]*\}/, FILM + '\nvec3 CustomToneMapping( vec3 color ) { return film( color * toneMappingExposure ); }')
if (!C.tonemapping_pars_fragment.includes('film(')) throw Error('The stock tone mapping has changed')

// A headlight has a hot center and a wide, weak skirt, without the clean rim of a stage light.
const cone = 'return smoothstep( coneCosine, penumbraCosine, angleCosine );'
if (!C.lights_pars_begin.includes(cone)) throw Error('The stock spot light has changed')
C.lights_pars_begin = C.lights_pars_begin.replace(cone, 'float k = smoothstep( coneCosine, penumbraCosine, angleCosine ); k *= k; return k * ( 0.12 + 0.88 * k * k );')
