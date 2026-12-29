import { BufferAttribute } from 'three'

// Batches and the offline light bake use triangle order. After the final
// color pass, submit each distinct vertex only once. Compare all attributes
// so hard edges, seams, different finishes and baked shadows stay intact.
export function indexSurface(geometry) {
  if (geometry.index || geometry.attributes.position.count < 480) return
  const { position, normal, uv, color } = geometry.attributes
  const n = position.count
  if (!color || !uv || !normal || Object.keys(geometry.attributes).length !== 4) return
  const pos = position.array,
    ns = normal.array,
    tex = uv.array,
    rgb = color.array
  const bits = (a) => new Uint32Array(a.buffer, a.byteOffset, a.length)
  const p = bits(pos),
    q = bits(ns)
  const mask = 2 ** Math.ceil(Math.log2(n * 1.35)) - 1
  const slots = new Uint32Array(mask + 1)
  const ids = new Uint32Array(n)
  let count = 0
  for (let i = 0; i < n; i++) {
    const a = i * 3,
      u = i * 2
    let hash =
      Math.imul(p[a] ^ q[a + 1], 73856093) ^
      Math.imul(p[a + 1] ^ q[a + 2], 19349663) ^
      Math.imul(p[a + 2] ^ q[a], 83492791)
    let slot = (hash ^ (hash >>> 16)) & mask
    while (slots[slot]) {
      const ix = slots[slot] - 1
      const b = ix * 3,
        v = ix * 2
      if (
        pos[a] === pos[b] &&
        pos[a + 1] === pos[b + 1] &&
        pos[a + 2] === pos[b + 2] &&
        ns[a] === ns[b] &&
        ns[a + 1] === ns[b + 1] &&
        ns[a + 2] === ns[b + 2] &&
        tex[u] === tex[v] &&
        tex[u + 1] === tex[v + 1] &&
        rgb[a] === rgb[b] &&
        rgb[a + 1] === rgb[b + 1] &&
        rgb[a + 2] === rgb[b + 2]
      )
        break
      slot = (slot + 1) & mask
    }
    if (!slots[slot]) {
      const b = count * 3,
        v = count * 2
      pos[b] = pos[a]
      pos[b + 1] = pos[a + 1]
      pos[b + 2] = pos[a + 2]
      ns[b] = ns[a]
      ns[b + 1] = ns[a + 1]
      ns[b + 2] = ns[a + 2]
      rgb[b] = rgb[a]
      rgb[b + 1] = rgb[a + 1]
      rgb[b + 2] = rgb[a + 2]
      tex[v] = tex[u]
      tex[v + 1] = tex[u + 1]
      slots[slot] = ++count
    }
    ids[i] = slots[slot] - 1
  }
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const array = attr.array.slice(0, count * attr.itemSize)
    geometry.setAttribute(name, new BufferAttribute(array, attr.itemSize, attr.normalized))
  }
  geometry.setIndex(new BufferAttribute(count < 65535 ? new Uint16Array(ids) : ids, 1))
}
