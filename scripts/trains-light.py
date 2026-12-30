# Runs inside Blender for scripts/trains-light.mjs. Bakes the light that reaches
# every surface: red from the sky, green from the ground, blue from the lamps
# (or the open fire on a steam engine).
import ctypes, json, os, sys, time
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector

work, out = [Path(p) for p in sys.argv[sys.argv.index('--') + 1:]]
SIZE = 2048

def device():
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'METAL', 'HIP'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            return 'GPU'
    return 'CPU'

def world(scene):
    w = bpy.data.worlds.new('dome')
    scene.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    n.clear()
    geo, sep, up, down, mix, bg, end = [n.new(t) for t in ('ShaderNodeNewGeometry', 'ShaderNodeSeparateXYZ', 'ShaderNodeMath', 'ShaderNodeMath', 'ShaderNodeCombineColor', 'ShaderNodeBackground', 'ShaderNodeOutputWorld')]
    up.operation, down.operation = 'GREATER_THAN', 'LESS_THAN'
    up.inputs[1].default_value = down.inputs[1].default_value = 0
    l.new(geo.outputs['Incoming'], sep.inputs[0])
    # Incoming points back at the viewer, so the sky has a negative z.
    l.new(sep.outputs['Z'], down.inputs[0])
    l.new(sep.outputs['Z'], up.inputs[0])
    l.new(down.outputs[0], mix.inputs[0])
    l.new(up.outputs[0], mix.inputs[1])
    l.new(mix.outputs[0], bg.inputs['Color'])
    l.new(bg.outputs[0], end.inputs['Surface'])

def area(scene, at, w, d, power, direction):
    light = bpy.data.lights.new('lamp', 'AREA')
    light.shape, light.size, light.size_y, light.energy, light.color = 'RECTANGLE', w, d, power, (0, 0, 1)
    o = bpy.data.objects.new('lamp', light)
    o.location = (at[0], -at[2], at[1])
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector(direction).to_track_quat('-Z', 'Y')
    scene.collection.objects.link(o)

def portal(scene, o):
    # Tells the sampler where daylight comes in, so far less of it is missed.
    light = bpy.data.lights.new('portal', 'AREA')
    light.shape, light.size, light.size_y = 'RECTANGLE', *o['size']
    light.cycles.is_portal = True
    turn = lambda v: Vector((v[0], -v[2], v[1]))
    x, y = turn(o['x']), turn(o['y'])
    m = Matrix((x, y, x.cross(y))).transposed().to_4x4()
    m.translation = turn(o['at'])
    h = bpy.data.objects.new('portal', light)
    h.matrix_world = m
    scene.collection.objects.link(h)

def denoise(a):
    # Blender ships Open Image Denoise as a plain library.
    lib = next((Path(bpy.app.binary_path).parent / 'lib').glob('libOpenImageDenoise.so*'), None)
    if not lib:
        return a
    d = ctypes.CDLL(str(lib))
    d.oidnNewDevice.restype = d.oidnNewFilter.restype = ctypes.c_void_p
    P, S = ctypes.c_void_p, ctypes.c_size_t
    d.oidnCommitDevice.argtypes = d.oidnCommitFilter.argtypes = d.oidnExecuteFilter.argtypes = d.oidnReleaseFilter.argtypes = d.oidnReleaseDevice.argtypes = [P]
    d.oidnNewFilter.argtypes = [P, ctypes.c_char_p]
    d.oidnSetSharedFilterImage.argtypes = [P, ctypes.c_char_p, P, ctypes.c_int, S, S, S, S, S]
    d.oidnSetFilterBool.argtypes = [P, ctypes.c_char_p, ctypes.c_bool]
    d.oidnGetDeviceError.argtypes = [P, ctypes.POINTER(ctypes.c_char_p)]
    dev = d.oidnNewDevice(1)
    d.oidnCommitDevice(dev)
    out = np.empty_like(a)
    h, w = a.shape[:2]
    # One light at a time: the filter expects ordinary, related color channels.
    for k in range(3):
        src, dst = np.ascontiguousarray(np.repeat(a[..., k:k + 1], 3, 2)), np.empty((h, w, 3), dtype=np.float32)
        f = d.oidnNewFilter(dev, b'RT')
        d.oidnSetSharedFilterImage(f, b'color', src.ctypes.data, 3, w, h, 0, 0, 0)
        d.oidnSetSharedFilterImage(f, b'output', dst.ctypes.data, 3, w, h, 0, 0, 0)
        d.oidnSetFilterBool(f, b'hdr', True)
        d.oidnCommitFilter(f)
        d.oidnExecuteFilter(f)
        why = ctypes.c_char_p()
        if d.oidnGetDeviceError(dev, ctypes.byref(why)):
            print('>> denoiser:', why.value.decode())
            return a
        out[..., k] = dst.mean(-1)
        d.oidnReleaseFilter(f)
    d.oidnReleaseDevice(dev)
    return np.clip(out, 0, None)

def fill(raw, lit, rects, reach):
    # A sliver of wall can miss every texel center and stay black. Give each bare
    # texel the light of its nearest neighbor in the same patch.
    size = raw.shape[0]
    patch = np.zeros((size, size), dtype=np.int32)
    for i, (x, y, w, h) in enumerate(rects):
        patch[size - y - h:size - y, x:x + w] = i + 1
    lit = lit.copy()
    around = ((0, 1), (0, -1), (1, 0), (-1, 0))
    for outside in (False, True):
        for _ in range(reach[outside]):
            y, x = np.nonzero(~lit & ((patch == 0) if outside else (patch > 0)))
            total, n = np.zeros((len(y), 3), dtype=np.float32), np.zeros(len(y), dtype=np.float32)
            for dy, dx in around:
                b, a = np.clip(y + dy, 0, size - 1), np.clip(x + dx, 0, size - 1)
                ok = lit[b, a] & (outside | (patch[b, a] == patch[y, x]))
                total[ok] += raw[b[ok], a[ok]]
                n[ok] += 1
            got = n > 0
            if not got.any():
                break
            raw[y[got], x[got]] = total[got] / n[got, None]
            lit[y[got], x[got]] = True
    return raw, lit

def mend(raw, soft, rects):
    # The denoiser cannot see where one patch ends, so dark neighbors leak into
    # narrow strips and edges. Work those out again from the patch's own texels.
    lit = raw.sum(-1) > 1e-6
    size = raw.shape[0]
    line = lambda a, n: np.stack([np.convolve(np.pad(a[:, k], n, 'edge'), np.ones(2 * n + 1) / (2 * n + 1), 'valid') for k in range(3)], 1)
    for x, y, w, h in rects:
        top = size - y - h
        own, ok = raw[top:top + h, x:x + w], lit[top:top + h, x:x + w]
        out = soft[top:top + h, x:x + w]
        if h <= 4:
            n = ok.sum(0)
            if not n.any():
                continue
            row = (own * ok[..., None]).sum(0) / np.maximum(n, 1)[:, None]
            if (n == 0).any():
                at, good = np.arange(w), np.flatnonzero(n)
                row = np.stack([np.interp(at, good, row[good, k]) for k in range(3)], 1)
            out[:] = line(row, min(3, max(0, (w - 1) // 2)))[None]
        else:
            for take in (np.s_[0, :], np.s_[-1, :], np.s_[:, 0], np.s_[:, -1]):
                if ok[take].any():
                    near = line(np.where(ok[take][:, None], own[take], out[take]), 2)
                    out[take] = np.clip(out[take], near * 0.8, near * 1.25)
    return soft

done = {}
for job in json.loads((work / 'jobs.json').read_text()):
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = device()
    scene.cycles.samples = max(1, int(os.environ.get('SAMPLES', 768)) // 4)
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.diffuse_bounces = scene.cycles.max_bounces = 7
    scene.cycles.sample_clamp_indirect = 4
    scene.view_settings.view_transform = 'Raw'
    world(scene)
    bpy.ops.import_scene.gltf(filepath=str(work / (job['id'] + '.glb')), import_shading='NORMALS')
    parts = [o for o in scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.data.uv_layers.active = o.data.uv_layers[1]
    o.data.uv_layers[1].active_render = True
    image = bpy.data.images.new('sheet', SIZE * 2, SIZE * 2, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    m = bpy.data.materials.new('kit')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    color, shade, end, target = [n.new(t) for t in ('ShaderNodeVertexColor', 'ShaderNodeBsdfDiffuse', 'ShaderNodeOutputMaterial', 'ShaderNodeTexImage')]
    color.layer_name = o.data.color_attributes[0].name
    target.image = image
    n.active = target
    l.new(color.outputs[0], shade.inputs[0])
    l.new(shade.outputs[0], end.inputs[0])
    o.data.materials.clear()
    o.data.materials.append(m)
    o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), dtype=np.int32))
    if job['furnace']:
        area(scene, job['furnace'], 0.5, 0.36, 30, (0, -1, 0))
    else:
        for x, y, z, w, d in job['lamps']:
            area(scene, (x, y - 0.03, z), w, d, 60 * w * d / (0.42 * 0.13), (0, 0, -1))
    for o2 in job['openings']:
        portal(scene, o2)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=0, use_clear=True)
    px = np.empty(SIZE * SIZE * 16, dtype=np.float32)
    image.pixels.foreach_get(px)
    # Four samples share a texel. Those outside a surface or buried in another
    # part see no light and are left out.
    px = np.clip(px.reshape(SIZE, 2, SIZE, 2, 4)[..., :3], 0, None)
    seen = (px.sum(-1, keepdims=True) > 4e-4).astype(np.float32)
    n = seen.sum((1, 3))
    raw = (px * seen).sum((1, 3)) / np.maximum(n, 1)
    used = lit = n[..., 0] > 0
    # Bare texels darken their neighbors in the denoiser. Close the small gaps
    # with clean light from a little farther off, denoise again as whole walls,
    # and spread the result over what is left.
    dark = ~lit
    for _ in range(2):
        dark[1:-1, 1:-1] |= dark[:-2, 1:-1] | dark[2:, 1:-1] | dark[1:-1, :-2] | dark[1:-1, 2:]
    clean, reached = fill(denoise(raw), ~dark, job['rects'], (8, 0))
    gap = ~lit & reached
    raw[gap] = clean[gap]
    raw, lit = fill(mend(raw, denoise(raw), job['rects']), lit | gap, job['rects'], (24, 4))
    if job['id'].startswith('coach'):
        # Coaches have many more lamps than cabs. Keep one level for both.
        raw[..., 2] *= 0.42 / max(1e-4, float(np.percentile(raw[..., 2][used], 62)))
    gain = [float(max(1e-3, np.percentile(raw[..., k][used], 99.7))) for k in range(3)]
    # What surfaces out in the open receive, for parts that move about.
    mean = [float(np.percentile(raw[..., k][used], 62)) for k in range(3)]
    packed = np.sqrt(np.clip(raw / np.array(gain, dtype=np.float32), 0, 1))
    full = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    # Imported coordinates run upward, so the file already reads the right way round.
    full[..., :3] = packed
    sheet = bpy.data.images.new('packed', SIZE, SIZE, alpha=False)
    sheet.colorspace_settings.name = 'Non-Color'
    sheet.pixels.foreach_set(full.ravel())
    s = scene.render.image_settings
    s.file_format, s.quality, s.color_mode = 'WEBP', 90, 'RGB'
    path = out / f"light-{job['id']}.webp"
    sheet.save_render(str(path), scene=scene)
    done[job['id']] = {'gain': [round(v, 4) for v in gain], 'mean': [round(v, 4) for v in mean]}
    print('>>', job['id'], done[job['id']], f"{path.stat().st_size // 1024} KB", f'{time.time() - t0:.0f} s', flush=True)
(work / 'done.json').write_text(json.dumps(done))
