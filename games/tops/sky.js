import * as THREE from 'three'

// Two octaves of drifting cloud banks and a second, much slower layer of
// stars. The sky is continuous around the headset, with no flat backplate.
export function nightSky() {
  let seed = 59173
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  const bytes = Uint8Array.from({ length: 256 * 256 }, () => random() * 256)
  const grain = new THREE.DataTexture(bytes, 256, 256, THREE.RedFormat)
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping
  grain.minFilter = grain.magFilter = THREE.LinearFilter
  grain.needsUpdate = true
  const clock = { value: 0 }
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(180, 56, 32),
    new THREE.ShaderMaterial({
      uniforms: { clock, grain: { value: grain } },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /*glsl*/ `
      varying vec3 local;
      void main(){
        local=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: /*glsl*/ `
      uniform float clock;
      uniform sampler2D grain;
      varying vec3 local;
      float clouds(vec2 p) {
        float f=0.;
        float a=.56;
        mat2 turn=mat2(1.85,1.07,-1.07,1.85);
        for(int i=0;i<6;i++) {
          f+=a*texture2D(grain,p).r;
          p=turn*p+vec2(.81,.12);
          a*=.52;
        }
        return f;
      }
      void main(){
        vec3 eye=normalize(local);
        float h=clamp(.44+eye.y*1.55,0.,1.);
        vec2 p=eye.xz/(1.+eye.y+.14);
        p*=vec2(.060,.148);
        p+=vec2(.00061*clock,.00013*clock);
        float cloud=clouds(p+.27);
        float mask=smoothstep(.51,.82,cloud)*smoothstep(.02,.49,abs(eye.x)+.075);
        float plume=smoothstep(.47,.81,clouds(p*.83-.85+cloud*.022+vec2(.00052*clock,0.)));
        vec3 navy=mix(vec3(.046,.154,.412),vec3(.004,.017,.117),smoothstep(.05,.71,h));
        vec3 lit=mix(vec3(.06,.30,.88),vec3(.021,.142,.527),h);
        vec3 color=navy+mask*(.27+plume)*lit*.83+plume*vec3(.007,.033,.086);
        gl_FragColor=vec4(color,1.);
      }
    `,
    }),
  )
  sky.renderOrder = -100
  const directions = [],
    seeds = []
  for (let i = 0; i < 9300; i++) {
    const y = -0.26 + random() * 1.26,
      r = Math.sqrt(1 - y * y),
      a = 2 * Math.PI * random()
    directions.push(155 * r * Math.cos(a), 155 * y, 155 * r * Math.sin(a))
    seeds.push(random(), random(), random())
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(directions, 3))
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 3))
  const stars = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { clock },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /*glsl*/ `
      uniform float clock;
      attribute vec3 seed;
      varying float strength;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=1.62+3.75*seed.x*seed.x;
        strength=(.25+.41*seed.y+.24*sin(clock*(1.+seed.y)+seed.z*60.))*(.47+.71*seed.x);
      }`,
      fragmentShader: /*glsl*/ `
      varying float strength;
      void main(){
        vec2 uv=gl_PointCoord.xy-.5;
        float alpha=1.-smoothstep(.0,.46,length(uv));
        gl_FragColor=vec4(.63,.84,1.,alpha*strength);
      }`,
    }),
  )
  sky.add(stars)
  return {
    sky,
    update(t) {
      clock.value = t
      stars.rotation.y = t * 0.0019
    },
  }
}
