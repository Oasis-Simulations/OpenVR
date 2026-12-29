import * as THREE from '../vendor/three.module.js'

// Direction x/z, speed and height. The same table drives the shader and the boat.
const WAVES = [[0.21, 0.09, 0.9, 0.2], [-0.12, 0.27, 1.2, 0.14], [0.43, -0.31, 1.7, 0.07]]
export const waveHeight = (x, z, t) => WAVES.reduce((sum, [kx, kz, w, a]) => sum + a * Math.sin(kx * x + kz * z + w * t), 0)

const TONES = {
  zenith: [0x0d0f33, 0x5aa7d8], horizon: [0xc4596b, 0xffdc9e], deep: [0x16274f, 0x1b7d95],
  shoal: [0x2f6d86, 0x67d4c0], sun: [0xff9a5c, 0xfff0c0],
}
const pairs = Object.entries(TONES).map(([name, tones]) => [name, ...tones.map(tone => new THREE.Color(tone))])

export function createSea(scene, isles) {
  const uniforms = {
    time: { value: 0 }, boat: { value: new THREE.Vector3() }, flame: { value: 1 }, stars: { value: 1 },
    sunDirection: { value: new THREE.Vector3(0, 0.05, -1) },
    isles: { value: isles.map(isle => new THREE.Vector3(isle.x, isle.z, isle.r)) },
  }
  for (const [name] of pairs) uniforms[name] = { value: new THREE.Color() }

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320, 110, 110).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `
        uniform float time;
        varying vec3 vWorld;
        void main() {
          vec4 p = modelMatrix * vec4(position, 1.);
          p.y += ${WAVES.map(([kx, kz, w, a]) => `${a.toFixed(3)} * sin(${kx.toFixed(3)} * p.x + ${kz.toFixed(3)} * p.z + ${w.toFixed(3)} * time)`).join(' + ')};
          vWorld = p.xyz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: `
        uniform float time, flame;
        uniform vec3 boat, sunDirection, horizon, deep, shoal, sun, isles[${isles.length}];
        varying vec3 vWorld;
        void main() {
          vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
          n = normalize(n * sign(n.y) * vec3(2.2, 1., 2.2));
          vec3 toEye = cameraPosition - vWorld;
          float far = length(toEye);
          vec3 eye = toEye / far;
          float shore = 1e4;
          for (int i = 0; i < ${isles.length}; i++) shore = min(shore, distance(vWorld.xz, isles[i].xy) - isles[i].z);
          float fresnel = pow(1. - max(dot(n, eye), 0.), 3.);
          vec3 color = mix(deep, shoal, smoothstep(11., 0., shore) * .85);
          color = mix(color, horizon, fresnel * .62);
          color += sun * pow(max(dot(reflect(-sunDirection, n), eye), 0.), 40.) * .55;
          float ripple = sin(shore * 1.5 + time * 1.1 + sin(vWorld.x * .7) + sin(vWorld.z * .9));
          color = mix(color, vec3(.95, .9, .86), smoothstep(.72, .8, ripple) * smoothstep(5.5, .5, shore) * .6);
          vec2 away = vWorld.xz - boat.xz;
          color += vec3(1., .42, .12) * flame * exp(-dot(away, away) / 42.) * (.3 + .3 * n.y);
          color = mix(color, horizon, smoothstep(45., 150., far));
          gl_FragColor = vec4(color, 1.);
          #include <colorspace_fragment>
        }`,
    }))
  water.frustumCulled = false
  scene.add(water)

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 20),
    new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vRay; void main() { vRay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `
        uniform float stars;
        uniform vec3 zenith, horizon, sun, sunDirection;
        varying vec3 vRay;
        float hash(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main() {
          vec3 ray = normalize(vRay);
          float up = max(ray.y, 0.), facing = max(dot(ray, sunDirection), 0.);
          vec3 color = mix(horizon, zenith, smoothstep(0., .55, up));
          color += sun * (pow(facing, 7.) * .28 + pow(facing, 90.) * .35 + smoothstep(.9972, .998, facing));
          // Long flat cloud bands, thicker towards the horizon.
          float band = sin(ray.y * 34. + sin(ray.x * 5. + ray.z * 3.) * 1.6) * sin(ray.x * 7. - ray.z * 4. + ray.y * 9.);
          color = mix(color, mix(horizon, sun, .45), smoothstep(.25, .6, band) * smoothstep(.02, .1, up) * smoothstep(.42, .16, up) * .5);
          vec3 cell = floor(ray * 95.);
          color += stars * step(.9965, hash(cell)) * smoothstep(.12, .4, up) * smoothstep(.42, .1, length(fract(ray * 95.) - .5));
          gl_FragColor = vec4(color, 1.);
          #include <colorspace_fragment>
        }`,
    }))
  sky.renderOrder = -1
  sky.frustumCulled = false
  scene.add(sky)

  return {
    horizon: uniforms.horizon.value,
    /** `dawn` runs from 0 (nightfall) to 1 (every beacon lit). */
    update(time, boat, flame, dawn) {
      uniforms.time.value = time
      uniforms.boat.value.copy(boat)
      uniforms.flame.value = flame
      uniforms.stars.value = 1 - dawn
      uniforms.sunDirection.value.set(-0.25, 0.03 + dawn * 0.24, -1).normalize()
      for (const [name, dusk, day] of pairs) uniforms[name].value.lerpColors(dusk, day, dawn)
      // Move the grid in whole cells so the facets never swim.
      const cell = 320 / 110
      water.position.set(Math.round(boat.x / cell) * cell, 0, Math.round(boat.z / cell) * cell)
      sky.position.set(boat.x, 0, boat.z)
    },
  }
}
