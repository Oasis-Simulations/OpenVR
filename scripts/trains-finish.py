# Packs CC0 material scans from ambientCG into small detail textures for train
# interiors. Red and green hold the surface normal, blue holds roughness
# relative to its average. Needs numpy and pillow.
#   python3 -I scripts/trains-finish.py <folder of unpacked 1K-JPG scans>
import sys
from pathlib import Path
import numpy as np
from PIL import Image

src, out = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / 'games/trains/assets'
FINISH = {  # name: scan, size, spread the normals are scaled to
    'mould': ('Plastic006', 512, 16), 'leather': ('Leather037', 512, 20), 'cloth': ('Fabric061', 512, 24),
    'tread': ('DiamondPlate008C', 512, 30), 'rubber': ('Rubber004', 512, 16), 'brushed': ('Metal009', 512, 12), 'peel': ('Plastic018A', 512, 12),
}
def load(name, kind, size, mode='RGB'):
    return np.asarray(Image.open(src / name / f'{name}_1K-JPG_{kind}.jpg').convert(mode).resize((size, size), Image.LANCZOS)).astype(np.float32)
for name, (scan, size, spread) in FINISH.items():
    n, r = load(scan, 'NormalGL', size), load(scan, 'Roughness', size, 'L')
    n -= n.reshape(-1, 3).mean(0)
    n = n * spread / n[..., :2].std() + 128
    r = np.clip(128 + (r - r.mean()) * 1.0, 0, 255)
    im = np.dstack([n[..., 0], n[..., 1], r]).clip(0, 255).astype(np.uint8)
    Image.fromarray(im).save(out / f'finish-{name}.webp', quality=82, method=6)
    print(name, 'rough', round(float(load(scan, 'Roughness', size, 'L').mean()) / 255, 2), (out / f'finish-{name}.webp').stat().st_size // 1024, 'KB')
# Shared wear map: hand smudges, scratches, dust and stains.
S = 1024
def norm(a, lo=2, hi=98):
    a0, a1 = np.percentile(a, [lo, hi])
    return np.clip((a - a0) / max(1e-6, a1 - a0), 0, 1)
smudge = norm(load('Fingerprints009', 'Roughness', S, 'L')) if (src / 'Fingerprints009/Fingerprints009_1K-JPG_Roughness.jpg').exists() else norm(load('Fingerprints009', 'Opacity', S, 'L'))
def any_of(name):
    for kind in ('Roughness', 'Opacity', 'Color'):
        if (src / name / f'{name}_1K-JPG_{kind}.jpg').exists():
            return load(name, kind, S, 'L')
scratch, dust = norm(any_of('Scratches003'), 50, 99.8), norm(any_of('SurfaceImperfections013'))
Image.fromarray((np.dstack([smudge, scratch, dust]) * 255).astype(np.uint8)).save(out / 'finish-wear.webp', quality=74, method=6)
print('wear', (out / 'finish-wear.webp').stat().st_size // 1024, 'KB')
