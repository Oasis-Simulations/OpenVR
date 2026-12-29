import * as T from 'three'
import spray from './assets/splash.webp'
import bubbles from './assets/foam.webp'
import foliage from './assets/scrub.webp'
import bay from './assets/palm-bay.webp'
import port from './assets/port-solis.webp'
import palms from './assets/palms.webp'
import stone from './assets/surfaces.webp'
import harbor from './assets/harbor.webp'
import { canvasMap } from './mesh.js'

export async function loadAssets() {
  const loader = new T.TextureLoader()
  const env = []
  const [day, night, trees, land, piers, scrub, foam, splash] = await Promise.all(
    [bay, port, palms, stone, harbor, foliage, bubbles, spray].map(async (url) => {
      const tex = await loader.loadAsync(url)
      // The light probe needs the source orientation. Decode the sky and
      // water textures in GPU orientation so switching arenas does not
      // synchronously decode a panorama on the first frame.
      const sky = url === bay || url === port
      if (sky) env[Number(url === port)] = environment(tex.image, url === port)
      if ((sky || url === spray || url === bubbles) && typeof createImageBitmap === 'function') {
        try {
          tex.image = await createImageBitmap(tex.image, {
            imageOrientation: 'flipY',
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          })
          tex.flipY = false
        } catch {
          await tex.image.decode?.()
        }
      }
      tex.colorSpace = T.SRGBColorSpace
      tex.anisotropy = 4
      return tex
    }),
  )
  function tile(image, x, y, w = 0.5, h = 0.5) {
    const src = image.image
    const pixels = canvasMap(Math.round(w * src.width), Math.round(h * src.height), (ctx, width, height) => {
      ctx.drawImage(src, x * src.width + 2, y * src.height + 2, width - 4, height - 4, 0, 0, width, height)
    })
    pixels.wrapS = pixels.wrapT = T.MirroredRepeatWrapping
    pixels.userData.shared = true
    return pixels
  }
  const plants = [tile(trees, 0.024, 0, 0.334, 1), tile(trees, 0.358, 0, 0.333, 1), tile(trees, 0.69, 0, 0.31, 1)]
  const maps = [land, piers].flatMap((t) => [tile(t, 0, 0), tile(t, 0.5, 0), tile(t, 0, 0.5), tile(t, 0.5, 0.5)])
  foam.colorSpace = splash.colorSpace = T.NoColorSpace
  foam.wrapS = foam.wrapT = T.MirroredRepeatWrapping
  const leaves = [tile(scrub, 0, 0, 1, 0.5), tile(scrub, 0, 0.5, 1, 0.5)]
  return { images: [day, night], env, plants, maps, leaves, splash, foam }
}

// A wide panorama projects onto the upper hemisphere. Its lower strip
// matches the horizon of the animated sea. Use the same light and colors
// for the reflection probe with extra range for the sun and bright clouds.
function environment(image, night) {
  const w = 1024,
    h = 512
  const map = canvasMap(w, h, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h)
    gradient.addColorStop(0, night ? '#5363b0' : '#2375bd')
    gradient.addColorStop(0.499, night ? '#ff966a' : '#edfaff')
    gradient.addColorStop(0.5, night ? '#162045' : '#0e657d')
    gradient.addColorStop(0.97, night ? '#0f1726' : '#1ab4ab')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, w, h)
    const horizon = night ? 0.733 : 0.774
    for (let i = 0; i < 2; i++) {
      ctx.save()
      ctx.translate(i ? 1024 : 0, 0)
      if (i) ctx.scale(-1, 1)
      ctx.drawImage(image, 0, 0, image.width, image.height * horizon, 0, 72, 512, 184)
      ctx.restore()
    }
    const color = night ? '#ffefc3' : '#fffdee'
    ctx.fillStyle = color
    ctx.fillRect(144, 88, 110, 11)
    ctx.fillRect(604, 97, 160, 19)
    ctx.fillRect(839, 125, 27, 144)
    ctx.fillRect(317, 217, 113, 7)
    ctx.fillRect(953, 223, 69, 6)
    ctx.fillRect(468, 62, 7, 142)
    ctx.fillStyle = '#07111e'
    ctx.fillRect(0, 260, 1024, 19)
  })
  const px = map.image.getContext('2d').getImageData(0, 0, w, h).data
  const data = new Uint16Array(px.length),
    half = T.DataUtils.toHalfFloat
  for (let i = 0; i < data.length; i += 4) {
    const hot = px[i] > 246 && px[i + 1] > 237 && px[i + 2] > 180
    const f = hot ? 4.8 : 1.13
    for (let j = 0; j < 3; j++) data[i + j] = half((px[i + j] / 255) ** 2.2 * f)
    data[i + 3] = half(1)
  }
  const env = new T.DataTexture(data, w, h, T.RGBAFormat, T.HalfFloatType)
  env.flipY = true
  env.mapping = T.EquirectangularReflectionMapping
  env.needsUpdate = true
  map.dispose()
  return env
}

export class Setting {
  constructor(scene, assets) {
    this.scene = scene
    this.env = assets.env
    this.images = assets.images
    for (const tex of this.images) tex.wrapS = T.MirroredRepeatWrapping
    this.sky = new T.Mesh(
      new T.SphereGeometry(10, 56, 32),
      new T.ShaderMaterial({
        uniforms: { picture: { value: this.images[0] }, night: { value: 0 }, span: { value: 1 } },
        vertexShader: `
      varying vec3 dir;
      void main(){
        dir=position;
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }`,
        fragmentShader: `
      uniform sampler2D picture;
      uniform float night,span;
      varying vec3 dir;
      void main(){
        vec3 d=normalize(dir);
        float a=atan(d.x,-d.z);
        float h=asin(d.y);
        float u=.567+span*a/3.14159265;
        float v=mix(.22,.26,night)+h*span*1.02;
        vec3 col;
        if(span>1.5)col=texture2D(picture,vec2(u,clamp(v,.05,.995))).rgb;
        else {
          // Overlap two long views. Foreshorten and cool the view facing
          // away from the sun without reflecting the mountains at the seam.
          float back=.5-.5*cos(a);
          float arc=.507+.902*a/3.14159265+.042*sin(a*2.);
          float fog=.18*back;
          v+=h*.56*back;
          vec2 uv=vec2(mod(arc,.902),clamp(v,.05,.994));
          // Explicit LOD keeps the derivative discontinuity at the wrap
          // from selecting the smallest mip for a single column of pixels.
          vec3 first=textureLod(picture,uv,.25).rgb;
          vec3 last=textureLod(picture,uv+vec2(.902,0.),.25).rgb;
          float join=smoothstep(.014,.084,uv.x+.01*sin(h*42.));
          col=mix(last,first,join);
          col=mix(col,col*vec3(.56,.77,1.03),night*back);
          col=mix(col,mix(vec3(.38,.65,.83),vec3(.29,.22,.39),night),fog);
        }
        col=mix(col,mix(vec3(.018,.245,.638),vec3(.018,.025,.092),night),smoothstep(.93,1.36,v));
        if(span<1.5)col=mix(col,mix(vec3(.42,.66,.88),vec3(.44,.17,.16),night),.27*(1.-smoothstep(.0,.34,h)));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
        depthWrite: false,
        side: T.BackSide,
      }),
    )
    this.sky.frustumCulled = false
    this.sky.renderOrder = -100
    this.hemi = new T.HemisphereLight()
    this.key = new T.DirectionalLight()
    this.rim = new T.DirectionalLight()
    scene.add(this.sky, this.hemi, this.key, this.rim)
    this.set(0)
  }
  cover(depth, d) {
    if (!depth && !this.depth) return
    this.depth = depth
    const pulse = Math.cos(d * 0.19)
    this.key.intensity = 2.65 - depth * (1.88 + pulse * 0.14)
    this.key.color.set(0xffbc86).lerp(this.tubeLight, depth)
    this.rim.intensity = 1.54 + depth * (1.1 + pulse * 0.55)
    this.hemi.intensity = 0.95 - depth * 0.59
    this.scene.environmentIntensity = 0.96 - depth * 0.52
  }
  set(theme, marina = true) {
    this.depth = 0
    this.tubeLight ??= new T.Color(0x32eeff)
    const uniforms = this.sky.material.uniforms
    uniforms.picture.value = this.images[theme]
    uniforms.night.value = theme
    uniforms.span.value = marina ? 1.77 : 1.24
    this.scene.environment = this.env[theme]
    this.scene.environmentIntensity = theme ? 0.96 : 0.8
    this.scene.fog = new T.FogExp2(theme ? 0xbd8294 : 0xb6e3fa, theme ? 0.00245 : 0.00223)
    this.key.color.set(theme ? 0xffbc86 : 0xfff7e9)
    this.key.intensity = theme ? 2.65 : 2.49
    this.key.position.set(theme ? 6 : -8, theme ? 6 : 10, theme ? -6 : 2)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(2048, 2048)
    Object.assign(this.key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.24, far: 44 })
    this.key.shadow.camera.updateProjectionMatrix()
    this.key.shadow.normalBias = 0.008
    this.key.shadow.bias = -0.00019
    this.key.shadow.radius = 3
    this.rim.position.set(4, 3, -7)
    this.rim.color.set(theme ? 0x9fbaff : 0xd2f6ff)
    this.rim.intensity = theme ? 1.54 : 1.03
    if (theme) this.rim.position.set(-4, 3, 5)
    this.hemi.color.set(theme ? 0x9caeff : 0xedf8ff)
    this.hemi.groundColor.set(theme ? 0x596297 : 0x7adddf)
    this.hemi.intensity = theme ? 0.95 : 0.72
  }
}
