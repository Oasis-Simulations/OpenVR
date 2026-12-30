# Builds the trees that stand near the track, from CC0 scans and grown palms.
#   blender -b --factory-startup -P scripts/trains-trees.py -- <source folder> <out folder> [ids]
# Leaves are grouped into a few hundred sprays. A few sprays are pictured from
# three sides, and every spray becomes three crossed cards showing them.
import json, math, os, sys, time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

args = sys.argv[sys.argv.index('--') + 1:]
source, out = Path(args[0]), Path(args[1])
only = args[2].split(',') if len(args) > 2 else None
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)
SHEET, CELL, BARK = 1024, 256, 512

norm = lambda v: v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))
clear = lambda: bpy.ops.wm.read_factory_settings(use_empty=True)


def stage():
    clear()
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'
    p.get_devices()
    for d in p.devices:
        d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'
    s.cycles.samples = 48
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 0
    s.cycles.transparent_max_bounces = 64
    s.render.film_transparent = True
    s.view_settings.view_transform = 'Raw'
    s.display_settings.display_device = 'sRGB'
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '32'
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.clip_start, cam.clip_end = 0.001, 1000
    o = bpy.data.objects.new('c', cam)
    s.collection.objects.link(o)
    s.camera = o
    return s


def material(name, image=None, color=(1, 1, 1), cut=False, tinted=False, wrap=None):
    """Emission only: one output with color, one with normal and occlusion."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t, l = m.node_tree, m.node_tree.links
    t.nodes.clear()
    n = lambda k, **v: [node := t.nodes.new('ShaderNode' + k), [setattr(node, a, b) for a, b in v.items()]][0]
    end = n('OutputMaterial')
    paint = n('Emission')
    mask = None
    if image:
        tex = n('TexImage')
        tex.image = bpy.data.images.load(str(image), check_existing=True)
        paintin = tex.outputs['Color']
        if cut:
            sep = n('SeparateColor')
            l.new(tex.outputs['Color'], sep.inputs[0])
            a = n('Math', operation='MAXIMUM')
            b = n('Math', operation='MAXIMUM')
            g = n('Math', operation='GREATER_THAN')
            g.inputs[1].default_value = 0.0085
            l.new(sep.outputs[0], a.inputs[0]); l.new(sep.outputs[1], a.inputs[1])
            l.new(a.outputs[0], b.inputs[0]); l.new(sep.outputs[2], b.inputs[1])
            l.new(b.outputs[0], g.inputs[0])
            mask = g.outputs[0]
    elif tinted:
        at = n('Attribute', attribute_name='tint')
        paintin = at.outputs['Color']
    else:
        rgb = n('RGB')
        rgb.outputs[0].default_value = (*color, 1)
        paintin = rgb.outputs[0]
    l.new(paintin, paint.inputs[0])
    geo, ao, side, up, comb = n('NewGeometry'), n('AmbientOcclusion', samples=12), n('VectorMath', operation='DOT_PRODUCT'), n('VectorMath', operation='DOT_PRODUCT'), n('CombineColor')
    side.name, up.name, ao.name = 'side', 'up', 'ao'
    form = n('Emission')
    for q, i in ((side, 0), (up, 1)):
        l.new(geo.outputs['Normal'], q.inputs[0])
        half = n('Math', operation='MULTIPLY_ADD')
        half.inputs[1].default_value = half.inputs[2].default_value = 0.5
        l.new(q.outputs['Value'], half.inputs[0])
        l.new(half.outputs[0], comb.inputs[i])
    l.new(ao.outputs['AO'], comb.inputs[2])
    l.new(comb.outputs[0], form.inputs[0])
    ends = []
    for e in (paint, form):
        if mask is not None:
            mix, hole = n('MixShader'), n('BsdfTransparent')
            l.new(mask, mix.inputs[0]); l.new(hole.outputs[0], mix.inputs[1]); l.new(e.outputs[0], mix.inputs[2])
            e = mix
        ends.append(e.outputs[0])
    def choose(k, right, top, reach):
        side.inputs[1].default_value, up.inputs[1].default_value = right, top
        ao.inputs['Distance'].default_value = reach
        l.new(ends[k], end.inputs[0])
    return m, choose


def mesh(name, pos, tri, uv=None, mats=(), slot=None, tint=None):
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(pos))
    me.vertices.foreach_set('co', pos.astype(np.float32).ravel())
    me.loops.add(tri.size)
    me.loops.foreach_set('vertex_index', tri.astype(np.int32).ravel())
    me.polygons.add(len(tri))
    me.polygons.foreach_set('loop_start', np.arange(0, tri.size, 3, dtype=np.int32))
    if slot is not None:
        me.polygons.foreach_set('material_index', slot.astype(np.int32))
    if uv is not None:
        me.uv_layers.new(name='uv').data.foreach_set('uv', uv[tri.ravel()].astype(np.float32).ravel())
    if tint is not None:
        a = me.attributes.new('tint', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.c_[tint, np.ones(len(tint))].astype(np.float32).ravel())
    for m in mats:
        me.materials.append(m)
    me.update(calc_edges=True)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def shoot(chooses, center, right, up, half, px, reach):
    """Pictures the scene from along right x up. Returns color+alpha, normal+occlusion."""
    s = bpy.context.scene
    toward = np.cross(right, up)
    m = Matrix(np.c_[right, up, toward].tolist()).to_4x4()
    m.translation = (center + toward * 400).tolist()
    s.camera.matrix_world = m
    w, h = px
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.camera.data.sensor_fit = 'HORIZONTAL'
    s.camera.data.ortho_scale = half[0] * 2
    got = []
    for k in (0, 1):
        for c in chooses:
            c(k, tuple(right), tuple(up), reach)
        s.render.filepath = str(out / '_shot.exr')
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(s.render.filepath)
        im.colorspace_settings.name = 'Non-Color'
        a = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(a)
        bpy.data.images.remove(im)
        a = a.reshape(h, w, 4)[::-1]
        a[..., :3] /= np.maximum(a[..., 3:], 1e-4)
        got.append(a)
    return got


def bleed(color, form):
    """Grow color into the gaps, so smaller sizes have no dark rim."""
    a = color[..., 3]
    know = a > 0.12
    layers = np.concatenate([color[..., :3], form[..., :3]], -1)
    layers[~know] = 0
    mean = layers[know].mean(0) if know.any() else np.zeros(6)
    w = know.astype(np.float32)
    fill, base = np.zeros_like(layers), np.zeros_like(w)
    cur, cw = layers * w[..., None], w
    for step in (1, 1, 2, 2, 4):
        nxt, nw = cur.copy(), cw.copy()
        for ax in (0, 1):
            for d in (-step, step):
                nxt += np.roll(cur, d, ax)
                nw = nw + np.roll(cw, d, ax)
        cur, cw = nxt, nw
        new = (base == 0) & (cw > 0) & ~know
        fill[new] = cur[new] / cw[new][:, None]
        base[new] = 1
        cur = np.where(cw[..., None] > 0, cur / np.maximum(cw, 1e-6)[..., None], 0)
        cw = (cw > 0).astype(np.float32)
    layers = np.where(know[..., None], layers, np.where(base[..., None] > 0, fill, mean))
    return np.concatenate([layers[..., :3], a[..., None]], -1), layers[..., 3:]


def save(name, a, quality):
    h, w = a.shape[:2]
    if a.shape[2] == 3:
        a = np.concatenate([a, np.ones((h, w, 1))], -1)
    im = bpy.data.images.new(name, w, h, alpha=True)
    im.alpha_mode = 'CHANNEL_PACKED'
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.clip(a[::-1], 0, 1).astype(np.float32).ravel())
    s = bpy.context.scene.render.image_settings
    im.file_format = 'PNG'
    im.filepath_raw = str(out / (name + '.png'))
    im.save()
    bpy.data.images.remove(im)


srgb = lambda c: np.clip(c, 0, 1) ** (1 / 2.2)


def load(model, node):
    folder = source / 'models' / model
    g = json.loads((folder / (model + '.gltf')).read_text())
    raw = np.fromfile(folder / g['buffers'][0]['uri'], dtype=np.uint8)
    def read(i):
        a = g['accessors'][i]
        v = g['bufferViews'][a['bufferView']]
        kind = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a['componentType']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        at = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        size = np.dtype(kind).itemsize * n
        step = v.get('byteStride', size)
        if step == size:
            d = raw[at:at + size * a['count']].view(kind).reshape(-1, n)
        else:
            d = np.stack([raw[at + k * step:at + k * step + size].view(kind) for k in range(a['count'])])
        return d.astype(np.float32) if kind == np.float32 else d.astype(np.int64)
    parts = []
    nd = g['nodes'][node]
    scale = np.array(nd.get('scale', [1, 1, 1]))
    q = nd.get('rotation', [0, 0, 0, 1])
    x, y, z, w = q
    turn = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    for p in g['meshes'][nd['mesh']]['primitives']:
        mt = g['materials'][p['material']]
        pbr = mt['pbrMetallicRoughness']
        tex = pbr['baseColorTexture']
        nor = mt.get('normalTexture')
        file = lambda t: folder / g['images'][g['textures'][t['index']]['source']]['uri'] if t else None
        pos = (read(p['attributes']['POSITION']) * scale) @ turn.T
        key = next((k for k in sorted(p['attributes']) if k.startswith('TEXCOORD')), None)
        # Without coordinates, wrap the bark around the trunk.
        uv = read(p['attributes'][key]) if key else np.c_[np.arctan2(pos[:, 0], pos[:, 2]) / math.pi, pos[:, 1] * 0.7]
        tr = tex.get('extensions', {}).get('KHR_texture_transform')
        if tr:
            uv = uv * np.array(tr.get('scale', [1, 1])) + np.array(tr.get('offset', [0, 0]))
        uv = np.c_[uv[:, 0], 1 - uv[:, 1]]
        parts.append(dict(name=mt['name'], pos=pos, tri=read(p['indices']).reshape(-1, 3), uv=uv, image=file(tex), normal=file(nor)))
    return parts


def groups(points, k, turns=14):
    c = points[rng.choice(len(points), k, replace=False)]
    for _ in range(turns):
        near = nearest(points, c)
        n = np.bincount(near, minlength=k)
        for ax in range(3):
            c[:, ax] = np.where(n > 0, np.bincount(near, points[:, ax], k) / np.maximum(n, 1), c[:, ax])
    return c


def nearest(points, c):
    r = np.empty(len(points), dtype=np.int64)
    for i in range(0, len(points), 40000):
        p = points[i:i + 40000]
        r[i:i + 40000] = (-2 * p @ c.T + (c * c).sum(1)).argmin(1)
    return r


class Shade:
    """How much sky each point in a crown can see, and from where."""
    def __init__(self, points, weight, thick):
        self.lo, hi = points.min(0) - 0.05, points.max(0) + 0.05
        self.cell = max(hi - self.lo) / 36
        self.n = np.ceil((hi - self.lo) / self.cell).astype(int) + 1
        i = ((points - self.lo) / self.cell).astype(int)
        self.grid = np.bincount(np.ravel_multi_index(i.T, self.n), weight, self.n.prod()).reshape(self.n) / self.cell ** 3 * thick
        k = np.arange(64) + 0.5
        y = 1 - 1.25 * k / 64
        a = k * 2.399963
        r = np.sqrt(np.maximum(0, 1 - y * y))
        self.dirs = np.c_[r * np.cos(a), y, r * np.sin(a)]

    def look(self, p):
        see, bent = np.zeros(len(p)), np.zeros((len(p), 3))
        for d in self.dirs:
            depth = np.zeros(len(p))
            for s in range(1, 22):
                i = ((p + d * self.cell * s * 0.95 - self.lo) / self.cell).astype(int)
                ok = ((i >= 0) & (i < self.n)).all(1)
                if not ok.any():
                    break
                j = i[ok]
                depth[ok] += self.grid[j[:, 0], j[:, 1], j[:, 2]] * self.cell * 0.95
            v = np.exp(-depth)
            see += v
            bent += v[:, None] * d
        return see / len(self.dirs), norm(bent + np.array([0, 1e-4, 0]))


def simplify(pos, tri, uv, goal):
    if len(tri) <= goal:
        return pos, tri, uv
    o = mesh('t', pos, tri, uv)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    w = o.modifiers.new('w', 'WELD')
    w.merge_threshold = 1e-4
    d = o.modifiers.new('d', 'DECIMATE')
    d.ratio = goal / len(tri)
    dg = bpy.context.evaluated_depsgraph_get()
    me = o.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    loops, verts = np.empty(n * 3, dtype=np.int32), np.empty(n * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('loops', loops)
    me.loop_triangles.foreach_get('vertices', verts)
    co, u = np.empty(len(me.vertices) * 3, dtype=np.float32), np.empty(len(me.loops) * 2, dtype=np.float32)
    me.vertices.foreach_get('co', co)
    me.uv_layers[0].data.foreach_get('uv', u)
    key = np.c_[verts, np.round(u.reshape(-1, 2)[loops] * 2048)].astype(np.int64)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    r = co.reshape(-1, 3)[verts[first]], back.reshape(-1, 3), u.reshape(-1, 2)[loops[first]]
    bpy.data.objects.remove(o)
    return r


def smooth(pos, tri):
    f = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    key = np.unique(np.round(pos * 1000).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    n = np.zeros((key.max() + 1, 3))
    for k in range(3):
        np.add.at(n, key[tri[:, k]], f)
    return norm(n[key])


class Model:
    def __init__(self):
        self.v, self.i, self.n = [], [], 0

    def add(self, pos, normal, ao, uv, tri, kind, tone):
        """kind: 1 for cards, 0 for bark"""
        full = lambda v: np.broadcast_to(np.asarray(v, dtype=np.float64).reshape(-1, 1), (len(pos), 1))
        self.v.append(np.c_[pos, normal, full(ao), uv, full(kind), full(tone)])
        self.i.append(np.asarray(tri).reshape(-1) + self.n)
        self.n += len(pos)


def pack(name, lods, info):
    blob = b''
    info['lods'] = []
    top = max(np.abs(np.concatenate(m.v)[:, :3]).max() for m in lods)
    info['size'] = round(float(top), 4)
    for m in lods:
        v, i = np.concatenate(m.v), np.concatenate(m.i)
        assert len(v) < 65536
        row = np.zeros(len(v), dtype=[('p', '<i2', 4), ('n', 'i1', 4), ('u', '<f2', 2), ('k', 'u1', 4)])
        row['p'][:, :3] = np.round(v[:, :3] / top * 32767)
        row['n'][:, :3] = np.round(np.clip(v[:, 3:6], -1, 1) * 127)
        row['u'] = v[:, 7:9]
        row['k'][:, 0] = np.round(np.clip(v[:, 6], 0, 1) * 255)
        row['k'][:, 1] = v[:, 9] * 255
        row['k'][:, 2] = np.round(np.clip(v[:, 10], 0, 1) * 255)
        info['lods'].append([len(v), len(i)])
        blob += row.tobytes() + i.astype('<u2').tobytes()
        blob += b'\0' * (-len(blob) % 4)
    (out / (name + '.bin')).write_bytes(blob)
    (out / (name + '.json')).write_text(json.dumps(info))


def bark(name, color, normal):
    def read(path):
        im = bpy.data.images.load(str(path))
        im.colorspace_settings.name = 'Non-Color'
        im.scale(BARK, BARK)
        a = np.empty(BARK * BARK * 4, dtype=np.float32)
        im.pixels.foreach_get(a)
        return a.reshape(BARK, BARK, 4)[::-1, :, :3]
    save(name + '-bark', read(color), 0)
    save(name + '-bark-n', read(normal), 0)


def scan(name, model, node=0, trunk=(), leaves=(), sprays=(240, 90), stem=(1000, 260), thick=1.0, grow=1.0, lift=0.0):
    stage()
    parts = load(model, node)
    whole = np.concatenate([p['pos'] for p in parts])
    lo, hi = whole.min(0), whole.max(0)
    base = max(lo[1], -0.15)
    foot = whole[whole[:, 1] < lo[1] + (hi[1] - lo[1]) * 0.06].mean(0)
    move = np.array([foot[0], base, foot[2]])
    for p in parts:
        p['pos'] = p['pos'] - move
        p['stem'] = p['name'].endswith(tuple(trunk)) if trunk else False
        p['leaf'] = any(k in p['name'] for k in ('leav', 'twig', 'leaf'))
    crown = [p for p in parts if not p['stem']]
    pos, tri, uv, slot, k = [], [], [], [], 0
    chooses, mats = [], []
    for j, p in enumerate(crown):
        pos.append(p['pos']); tri.append(p['tri'] + k); uv.append(p['uv']); slot.append(np.full(len(p['tri']), j))
        k += len(p['pos'])
        m, c = material(p['name'] + str(j), p['image'], cut=p['leaf'])
        mats.append(m); chooses.append(c)
    pos, tri, uv, slot = map(np.concatenate, (pos, tri, uv, slot))
    mid = pos[tri].mean(1)
    size = np.linalg.norm(np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]]), axis=1) / 2
    leafy = np.array([p['leaf'] for p in crown])[slot]
    pool = np.flatnonzero(leafy) if leafy.any() else np.arange(len(tri))
    some = pool[rng.choice(len(pool), min(60000, len(pool)), p=size[pool] / size[pool].sum())]
    centers = groups(mid[some].copy(), sprays[0])
    # Keep loose pieces whole: assign by the group nearest to each triangle.
    own = nearest(mid, centers)
    shade = Shade(mid, size, thick)
    height = (hi - move)[1]
    stemline = lambda c: np.c_[c[:, 0] * 0.12, np.minimum(c[:, 1], height * 0.8) - 0.25 * np.hypot(c[:, 0], c[:, 2]) - lift * height, c[:, 2] * 0.12]
    axis = norm(centers - stemline(centers))
    frame = lambda o: (o, b := norm(np.array([0, 1, 0]) - o * o[1] + np.array([1e-4, 0, 0])), np.cross(o, b))
    reach = np.array([np.percentile(np.linalg.norm(mid[own == i] - centers[i], axis=1), 97) if (own == i).sum() > 20 else 0 for i in range(len(centers))])
    count = np.bincount(own, size * leafy, len(centers))
    ok = np.flatnonzero(reach > 0)
    # Typical, well filled sprays make the pictures.
    fill = count[ok] / reach[ok] ** 2
    order = ok[np.argsort(-(fill / fill.max() - 0.8 * np.abs(reach[ok] / np.median(reach[ok]) - 1.1)))]
    picks = [order[0]]
    for i in order:
        if len(picks) == 4:
            break
        if min(np.abs(centers[i] - centers[q]).sum() for q in picks) > height * 0.12:
            picks.append(i)
    sheet, forms = np.zeros((SHEET, SHEET, 4), dtype=np.float32), np.full((SHEET, SHEET, 3), 0.5, dtype=np.float32)
    CW, CH = SHEET // 4, SHEET // 3
    for t, i in enumerate(picks):
        f = np.flatnonzero(own == i)
        used, back = np.unique(tri[f], return_inverse=True)
        o = mesh('spray', pos[used], back.reshape(-1, 3), uv[used], mats, slot[f])
        ax, up, side = frame(axis[i])
        half = reach[i] * 1.12
        for view, (right, top) in enumerate(((side, ax), (up, ax), (side, up))):
            # Seen from above, from the side and from outside.
            c, n = shoot(chooses, centers[i], right if view != 0 else -side, top, (half, half), (CW - 4, CH - 4), reach[i] * 0.7)
            # The cells are taller than wide, so frame the height.
            c, n = bleed(c, n)
            y, x = view * CH, t * CW
            pad = lambda a: np.pad(a, ((2, 2), (2, 2), (0, 0)), 'edge')
            sheet[y:y + CH, x:x + CW], forms[y:y + CH, x:x + CW] = pad(c), pad(n)
        bpy.data.objects.remove(o)
    sheet[..., :3] = srgb(sheet[..., :3])
    save(name, sheet, 0)
    save(name + '-n', forms, 0)
    stems = [p for p in parts if p['stem']]
    if stems:
        bark(name, stems[0]['image'], stems[0]['normal'])
    lods = []
    for level, n in enumerate(sprays):
        m = Model()
        if stems:
            each = [len(p['tri']) for p in stems]
            for p, e in zip(stems, each):
                a, b, u = simplify(p['pos'], p['tri'], p['uv'], stem[level] * e / sum(each))
                nor = smooth(a, b)
                see, _ = shade.look(a + nor * shade.cell)
                m.add(a, nor, see * np.clip(0.45 + a[:, 1], 0.3, 1), u, b, 0, 0.5)
        if level:
            c = groups(mid[some].copy(), n)
            o = nearest(mid[some], c)
            r = np.array([np.percentile(np.linalg.norm(mid[some][o == i] - c[i], axis=1), 96) if (o == i).sum() > 5 else 0 for i in range(n)])
            a = norm(c - stemline(c))
        else:
            c, r, a = centers, reach, axis
        for i in np.flatnonzero(r > 0):
            t = rng.integers(4)
            ax, up, side = frame(a[i])
            half, high = r[i] * 1.12 * grow, r[i] * 1.12 * grow * (CH - 4) / (CW - 4)
            spin = rng.normal(0, 0.3)
            up, side = up * math.cos(spin) + side * math.sin(spin), side * math.cos(spin) - up * math.sin(spin)
            flip = rng.choice([-1, 1])
            tone = rng.random()
            for view, (right, top) in enumerate(((-side, ax), (up, ax), (side, up))):
                q = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]], dtype=float)
                p = c[i] + right * q[:, :1] * half * flip + top * q[:, 1:] * high
                u0, v0 = (t * CW + 2) / SHEET, (view * CH + 2) / SHEET
                uvs = np.c_[u0 + (q[:, 0] + 1) / 2 * (CW - 4) / SHEET, v0 + (1 - q[:, 1]) / 2 * (CH - 4) / SHEET]
                see, bent = shade.look(c[i] + (p - c[i]) * 0.6)
                bent = norm(bent * 0.75 + norm(p - c[i]) * 0.3)
                m.add(p, bent, see, uvs, [0, 1, 2, 0, 2, 3], 1, tone)
        lods.append(m)
    pack(name, lods, dict(h=round(float(height), 3), bark=bool(stems)))


def palm(name, tall, kind, seed):
    global rng
    rng = np.random.default_rng(seed)
    s = stage()
    pos, tri, tint = [], [], []
    def quad(a, b, wa, wb, side, ca, cb):
        n = sum(map(len, pos))
        pos.append(np.array([a + side * wa, a - side * wa, b - side * wb, b + side * wb]))
        tri.append(np.array([[0, 1, 2], [0, 2, 3]]) + n)
        tint.append(np.array([ca, ca, cb, cb]))
    X, Y, Z = np.eye(3)
    def leaf(dead):
        """One frond lying in the xy plane, stalk at the origin, tip toward +y."""
        pos.clear(); tri.clear(); tint.clear()
        green = np.array([0.36, 0.27, 0.145]) if dead else np.array([0.085, 0.15, 0.032])
        rib = np.array([0.4, 0.31, 0.17]) if dead else np.array([0.29, 0.33, 0.1])
        if kind == 'fan':
            quad(0 * X, 0.42 * Y, 0.012, 0.009, X, rib, rib)
            for l in range(74):
                t = (l + 0.5) / 74 * 2 - 1
                a = t * 2.25 + rng.normal(0, 0.012)
                d = X * math.sin(a) + Y * math.cos(a)
                e = np.cross(Z, d)
                long = 0.6 * (1 - 0.32 * abs(t) ** 2.2) * rng.uniform(0.92, 1.05)
                k = green * rng.uniform(0.72, 1.3) + (0.025, 0.02, 0) * np.array(rng.random())
                at, last, w = 0.4 * Y + d * 0.01, k * 1.2, 0.003
                bend = rng.normal(0, 0.1)
                for j in range(1, 7):
                    q = j / 6
                    to = 0.4 * Y + (d * math.cos(bend * q * q) + e * math.sin(bend * q * q)) * long * q + Z * (0.018 if l % 2 else -0.018) * math.sin(q * 3)
                    nw = 0.0135 * min(1, q * 2.3) * (1 if q < 0.62 else max(0.04, (1 - q) / 0.38)) + 0.0008
                    col = k * (1.12 - 0.25 * q) if q < 0.9 else k * 0.5 + np.array([0.12, 0.085, 0.035])
                    quad(at, to, w, nw, e, last, col)
                    at, last, w = to, col, nw
                quad(0.4 * Y + 0.002 * Z, 0.4 * Y + d * long * 0.7 + 0.002 * Z, 0.0018, 0.0008, e, rib, rib * 0.8)
        else:
            steps = 26
            for j in range(steps):
                a, b = j / steps, (j + 1) / steps
                quad(Y * a + Z * 0.004, Y * b + Z * 0.004, 0.0085 * (1 - a) + 0.001, 0.0085 * (1 - b) + 0.001, X, rib, rib)
            rows = 88
            for l in range(rows):
                t = 0.13 + 0.87 * (l + 0.5) / rows
                for sg in (-1, 1):
                    if dead and rng.random() < 0.18:
                        continue
                    long = 0.235 * math.sin(math.pi * min(1, 0.16 + t * 0.84)) ** 0.6 * rng.uniform(0.86, 1.06) + 0.012
                    a = math.radians(62 - 34 * t + rng.normal(0, 3.5))
                    d = X * sg * math.sin(a) + Y * math.cos(a)
                    e = np.cross(Z, d)
                    k = green * rng.uniform(0.7, 1.3) + np.array([0.02, 0.016, 0]) * rng.random()
                    at, last, w = Y * t, k * 1.25, 0.0022
                    sag = -sg * rng.uniform(-0.03, 0.09)
                    for q in (0.12, 0.35, 0.6, 0.82, 1):
                        to = Y * t + d * long * q + e * sag * long * q * q * 2
                        nw = 0.0044 * min(1, 0.75 + q) * (1 - max(0, q - 0.45) / 0.56) + 0.0003
                        col = k * (1.1 - 0.3 * q) if q < 0.95 or rng.random() < 0.5 else np.array([0.2, 0.14, 0.06])
                        quad(at, to, w, nw, e, last, col)
                        at, last, w = to, col, nw
        return np.concatenate(pos), np.concatenate(tri), np.concatenate(tint)
    m, choose = material('leaf', tinted=True)
    fronds, cells = [], []
    sheet, forms = np.zeros((SHEET, SHEET, 4), dtype=np.float32), np.full((SHEET, SHEET, 3), 0.5, dtype=np.float32)
    # Fans are square, feathers are long strips.
    layout = [(0, 0, 512, 512), (512, 0, 512, 512), (0, 512, 512, 512), (512, 512, 512, 512)] if kind == 'fan' else [(k * 256, 0, 256, 1024) for k in range(4)]
    for k, (x, y, w, h) in enumerate(layout):
        p, t, c = leaf(k == 3)
        fronds.append((p, t, c))
        o = mesh('frond', p, t, None, [m], tint=c)
        lo, hi = p.min(0), p.max(0)
        half = max(abs(lo[0]), hi[0]) * 1.03
        long = hi[1] * 1.01
        if kind == 'fan':
            box = (-half, -0.0, half, long)
        else:
            half = max(half, 0.0) ; box = (-half, 0, half, long)
        # Stretch to fill the cell: picture square pixels, then scale by hand.
        ph = h - 4
        s.render.pixel_aspect_x, s.render.pixel_aspect_y = 1, 1
        pw = max(8, round(ph * 2 * half / long))
        col, nor = shoot([choose], np.array([0, long / 2, 0]), X, Y, (half, long / 2), (pw, ph), 0.05)
        idx = np.clip(((np.arange(w - 4) + 0.5) * pw / (w - 4)).astype(int), 0, pw - 1)
        if pw > w - 4:
            fine = lambda a: np.stack([a[:, int(q * pw / (w - 4)):max(int(q * pw / (w - 4)) + 1, int((q + 1) * pw / (w - 4)))].mean(1) for q in range(w - 4)], 1)
            a = col[..., 3:]
            pre = np.concatenate([col[..., :3] * a, nor[..., :3] * a, a], -1)
            pre = fine(pre)
            col = np.concatenate([pre[..., :3] / np.maximum(pre[..., 6:], 1e-4), pre[..., 6:]], -1)
            nor = pre[..., 3:6] / np.maximum(pre[..., 6:], 1e-4)
        else:
            col, nor = col[:, idx], nor[:, idx, :3]
        col, nor = bleed(col, nor)
        pad = lambda a: np.pad(a, ((2, 2), (2, 2), (0, 0)), 'edge')
        sheet[y:y + h, x:x + w], forms[y:y + h, x:x + w] = pad(col), pad(nor)
        cells.append((x, y, w, h, half, long))
        bpy.data.objects.remove(o)
    sheet[..., :3] = srgb(sheet[..., :3])
    save(name, sheet, 0)
    save(name + '-n', forms, 0)
    # Trunk
    curve = rng.uniform(0.6, 1.4) if name == 'palm_a' else rng.uniform(0.1, 0.35)
    turn = rng.random() * 6.28
    spine = lambda q: np.array([math.cos(turn) * curve * q * q * (1.6 - 0.6 * q), tall * q, math.sin(turn) * curve * q * q * (1.6 - 0.6 * q)])
    wide = {'palm_a': lambda q: 0.135 + 0.12 * math.exp(-q * 14) - 0.02 * q, 'palm_b': lambda q: 0.19 + 0.05 * math.exp(-q * 9) + 0.03 * q, 'palm_c': lambda q: 0.2 + 0.06 * math.sin(min(1, q * 1.3) * 3) + 0.08 * math.exp(-q * 14) - 0.05 * q}[name]
    def trunk(rings, sides):
        p, u, t = [], [], []
        for j in range(rings + 1):
            q = j / rings
            c = spine(q)
            for k in range(sides + 1):
                a = k / sides * 2 * math.pi
                p.append(c + wide(q) * np.array([math.cos(a), 0, math.sin(a)]))
                u.append([k / sides * 2, q * tall / 0.65])
        for j in range(rings):
            for k in range(sides):
                a = j * (sides + 1) + k
                t += [[a, a + sides + 1, a + 1], [a + 1, a + sides + 1, a + sides + 2]]
        return np.array(p), np.array(t), np.array(u)
    y, x = np.mgrid[0:BARK, 0:BARK] / BARK
    def tile(n, f=1.0):
        g = rng.random((n, n))
        gx, gy = x * n, y * n * f
        i, j = np.floor(gx).astype(int), np.floor(gy).astype(int)
        a, b = gx - i, gy - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
        r = lambda p, q: g[q % n, p % n]
        return (r(i, j) * (1 - a) + r(i + 1, j) * a) * (1 - b) + (r(i, j + 1) * (1 - a) + r(i + 1, j + 1) * a) * b
    grain = 0.5 * tile(32) + 0.3 * tile(64) + 0.2 * tile(128)
    if name == 'palm_b':
        # Old leaf bases leave a woven, criss-cross skin.
        a, b = (x * 5 + y * 5) % 1, (x * 5 - y * 5) % 1
        high = np.minimum(1, 3.2 * np.minimum(np.minimum(a, 1 - a), np.minimum(b, 1 - b)) + 0.1) * 0.8 + grain * 0.45
        col = np.array([0.33, 0.27, 0.2])
    else:
        ring = (y * 7 + 0.1 * tile(6) + 0.03 * np.sin(x * 12.566)) % 1
        high = np.clip(ring * 1.2, 0, 1) * 0.45 * (1 if name == 'palm_a' else 0.45) + grain * 0.4 + 0.22 * tile(200)
        col = np.array([0.36, 0.31, 0.25]) if name == 'palm_a' else np.array([0.44, 0.43, 0.4])
    gx, gy = (np.roll(high, -1, 1) - np.roll(high, 1, 1)) * 5, (np.roll(high, -1, 0) - np.roll(high, 1, 0)) * 5
    blot = tile(4) * 0.5 + tile(9) * 0.5
    save(name + '-bark', srgb(col * (0.35 + 0.8 * high[..., None]) * (0.72 + 0.5 * blot[..., None])), 0)
    save(name + '-bark-n', np.dstack([0.5 - gx / 2, 0.5 + gy / 2, np.ones_like(gx)]), 0)
    # Crown
    top = spine(1.0)
    n = {'palm_a': 25, 'palm_b': 40, 'palm_c': 17}[name]
    size = {'palm_a': 3.9, 'palm_b': 1.75, 'palm_c': 3.6}[name]
    crown = []
    for f in range(n):
        q = (f + 0.5) / n
        rise = {'palm_a': 1.35 - 2.15 * q ** 0.9, 'palm_b': 1.4 - 2.4 * q ** 0.85, 'palm_c': 1.4 - 1.5 * q}[name]
        old = q > {'palm_a': 0.88, 'palm_b': 0.86, 'palm_c': 0.97}[name]
        crown.append((f * 2.39996 + rng.normal(0, 0.12), rise + rng.normal(0, 0.07), size * rng.uniform(0.84, 1.08) * (0.75 if q < 0.08 else 1), 3 if old else int(rng.integers(3)), rng.normal(0, 0.25)))
    if name == 'palm_c':
        top = top + np.array([0, 1.15, 0])
    def bend(p, az, rise, long, roll):
        """Lays flat frond points along a drooping arc."""
        out_ = np.array([math.cos(az), 0, math.sin(az)])
        side = np.array([-math.sin(az), 0, math.cos(az)])
        droop = {'fan': 0.7, 'feather': 1.5}[kind] * (0.65 + 0.35 * math.cos(rise))
        t = np.linspace(0, 1, 41)
        a = rise - droop * t ** 1.4
        dy, dx = np.sin(a), np.cos(a)
        cy, cx = np.r_[0, np.cumsum((dy[1:] + dy[:-1]) / 2)] / 40, np.r_[0, np.cumsum((dx[1:] + dx[:-1]) / 2)] / 40
        q = np.clip(p[:, 1] / 1.0, 0, 1)
        at = np.interp(q, t, cx)[:, None] * out_ + np.interp(q, t, cy)[:, None] * Y
        ang = np.interp(q, t, a)
        n_ = -np.sin(ang)[:, None] * out_ + np.cos(ang)[:, None] * Y
        tw = roll * q
        across = np.cos(tw)[:, None] * side + np.sin(tw)[:, None] * n_
        n_ = np.cos(tw)[:, None] * n_ - np.sin(tw)[:, None] * side
        fold = 0.32 if kind == 'feather' else -0.12
        # Leaflets hang from the rib, more so toward the tip.
        lift = np.abs(p[:, 0]) * (0.38 - 0.95 * q if kind == 'feather' else fold) + (p[:, 2] if p.shape[1] > 2 else 0)
        return top + long * (at + across * p[:, :1] + n_ * lift[:, None])
    # Full detail, for the pictures used far away.
    P, T_, C, k = [], [], [], 0
    for az, rise, long, which, roll in crown:
        p, t, c = fronds[which]
        P.append(bend(p, az, rise, long, roll)); T_.append(t + k); C.append(c); k += len(p)
    leafpos, leaftri = np.concatenate(P), np.concatenate(T_)
    mid = leafpos[leaftri].mean(1)
    area = np.linalg.norm(np.cross(leafpos[leaftri[:, 1]] - leafpos[leaftri[:, 0]], leafpos[leaftri[:, 2]] - leafpos[leaftri[:, 0]]), axis=1) / 2
    shade = Shade(mid, area, 0.8)
    a, b, u = trunk(90, 24)
    uvim = lambda q: np.c_[q[:, 0], 1 - q[:, 1]]
    mt, ct = material('bark', out / (name + '-bark.png'))
    parts = [mesh('crown', leafpos, leaftri, None, [m], tint=np.concatenate(C)), mesh('trunk', a, b, uvim(u), [mt])]
    if name == 'palm_c':
        shaft = lambda q: (0.15 + 0.05 * math.sin(math.pi * min(1, q * 1.2 + 0.1))) * (1 - 0.55 * q)
        sp = np.array([spine(1.0) + Y * 1.35 * j / 8 + shaft(j / 8) * np.array([math.cos(k / 12 * 6.2832), 0, math.sin(k / 12 * 6.2832)]) for j in range(9) for k in range(13)])
        st = np.array([[j * 13 + k, j * 13 + 13 + k, j * 13 + k + 1, j * 13 + k + 1, j * 13 + 13 + k, j * 13 + k + 14] for j in range(8) for k in range(12)]).reshape(-1, 3)
        mg, cg = material('shaft', color=(0.12, 0.2, 0.05))
        parts.append(mesh('shaft', sp, st, None, [mg]))
    chooses = [choose, ct] + ([cg] if name == 'palm_c' else [])
    every = np.concatenate([leafpos, a])
    H, R = every[:, 1].max(), np.abs(every[:, [0, 2]]).max()
    cell = 512
    w = round(cell * min(1, max(0.375, 2 * R / H)) / 32) * 32
    half = max(R, H * w / cell / 2)
    high = 2 * half * cell / w
    far, farn = np.zeros((cell, w * 4, 4)), np.zeros((cell, w * 4, 3))
    c0 = np.array([0, H * 0.58, 0])
    for k in range(4):
        an = k * math.pi / 2
        toward = np.array([math.sin(an), 0, math.cos(an)])
        right = np.cross(Y, toward)
        col, nor = shoot(chooses, np.array([0, high / 2, 0]), right, Y, (half, high / 2), (w, cell), 0.9)
        col, nor = bleed(col, nor)
        far[:, k * w:k * w + w], farn[:, k * w:k * w + w] = col, nor[..., :3]
    far[..., :3] = srgb(far[..., :3])
    save(name + '-far', far, 0)
    save(name + '-far-n', farn, 0)
    # Light models
    lods = []
    for level in (0, 1):
        g = Model()
        a, b, u = trunk(*((20, 12) if level == 0 else (8, 7)))
        nor = smooth(a, b)
        see, _ = shade.look(a + nor * 0.1)
        g.add(a, nor, see, u, b, 0, 0.5)
        if name == 'palm_c':
            nor = smooth(sp, st)
            see, _ = shade.look(sp + nor * 0.1)
            # A plain green patch in the middle of a frond's rib.
            x, y, w_, h_, *_r = cells[0]
            spot = np.array([(x + w_ * 0.5) / SHEET, (y + h_ * 0.7) / SHEET])
            g.add(sp, nor, see, np.tile(spot, (len(sp), 1)), st, 1, 0.5)
        rows = (9, 4)[level] if kind == 'feather' else (5, 3)[level]
        for az, rise, long, which, roll in crown if level == 0 else crown:
            x, y, w_, h_, half_, long_ = cells[which]
            q = [(sx * half_, r_ / rows * long_) for r_ in range(rows + 1) for sx in (-1, 0, 1)]
            flat = np.array(q)
            p = bend(np.c_[flat, np.zeros(len(flat))], az, rise, long, roll)
            tt = np.array([[r_ * 3 + e, r_ * 3 + e + 1, r_ * 3 + e + 4, r_ * 3 + e, r_ * 3 + e + 4, r_ * 3 + e + 3] for r_ in range(rows) for e in (0, 1)]).reshape(-1, 3)
            uvs = np.c_[(x + 2 + (flat[:, 0] / half_ + 1) / 2 * (w_ - 4)) / SHEET, (y + 2 + (1 - flat[:, 1] / long_) * (h_ - 4)) / SHEET]
            see, bent = shade.look(p)
            nor = smooth(p, tt)
            nor = np.where((nor * bent).sum(1)[:, None] < 0, -nor, nor)
            g.add(p, norm(nor * 0.8 + bent * 0.5), see, uvs, tt, 1, rng.random())
        lods.append(g)
    pack(name, lods, dict(h=round(float(H), 3), bark=True, far=dict(w=round(2 * half, 2), h=round(high, 2), cell=[w, cell])))


JOBS = {
    'oak': lambda n: scan(n, 'island_tree_01', trunk=['island_tree_01'], sprays=(560, 180)),
    'elm': lambda n: scan(n, 'island_tree_02', trunk=['island_tree_02'], sprays=(560, 180)),
    'ash': lambda n: scan(n, 'island_tree_03', trunk=['island_tree_03'], sprays=(560, 180)),
    'birch': lambda n: scan(n, 'tree_small_02', trunk=['_trunk'], sprays=(420, 140)),
    'fir_a': lambda n: scan(n, 'fir_tree_01', 0, trunk=['trunk_a'], sprays=(620, 190)),
    'fir_b': lambda n: scan(n, 'fir_tree_01', 1, trunk=['trunk_b'], sprays=(620, 190)),
    'fir_c': lambda n: scan(n, 'fir_tree_01', 2, trunk=['trunk_c'], sprays=(520, 160)),
    'sapling': lambda n: scan(n, 'fir_sapling_medium', 0, trunk=['_branches'], sprays=(360, 120), stem=(3000, 1700)),
    'pine_a': lambda n: scan(n, 'pine_sapling_medium', 0, trunk=['_bark'], sprays=(420, 140), stem=(6000, 4400)),
    'scrub_a': lambda n: scan(n, 'searsia_burchellii', 0, sprays=(190, 70)),
    'scrub_b': lambda n: scan(n, 'searsia_lucida', 0, sprays=(170, 60)),
    'quiver': lambda n: scan(n, 'quiver_tree_01', 0, trunk=['_trunk'], sprays=(110, 45), stem=(1600, 400)),
    'palm_a': lambda n: palm(n, 8.6, 'feather', 11),
    'palm_b': lambda n: palm(n, 5.6, 'fan', 5),
    'palm_c': lambda n: palm(n, 10.5, 'feather', 23),
}
for name, job in JOBS.items():
    if only and name not in only:
        continue
    at = time.time()
    job(name)
    print('>>', name, json.loads((out / (name + '.json')).read_text()), round(time.time() - at), 's', flush=True)
