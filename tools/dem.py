"""Download AWS Terrain Tiles (terrarium) and build a local height grid."""
import math, os, io, sys, urllib.request
import numpy as np
from PIL import Image
CACHE = os.environ.get('DEM_CACHE', '/tmp/claude-0/s/221005648974/scratchpad/demcache')
os.makedirs(CACHE, exist_ok=True)

def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y

def get_tile(z, x, y):
    p = f'{CACHE}/{z}_{x}_{y}.png'
    if not os.path.exists(p):
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
        for i in range(4):
            try:
                data = urllib.request.urlopen(url, timeout=30).read(); break
            except Exception as e:
                if i == 3: raise
        open(p, 'wb').write(data)
    a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

class DEM:
    def __init__(self, lat0, lat1, lon0, lon1, z):
        self.z = z
        x0, y0 = tile_xy(lat1, lon0, z); x1, y1 = tile_xy(lat0, lon1, z)
        self.tx0, self.ty0 = int(x0), int(y0)
        tx1, ty1 = int(x1), int(y1)
        rows = []
        for ty in range(self.ty0, ty1 + 1):
            rows.append(np.concatenate([get_tile(z, tx, ty) for tx in range(self.tx0, tx1 + 1)], axis=1))
        self.img = np.concatenate(rows, axis=0)
    def sample(self, lat, lon):
        lat = np.asarray(lat); lon = np.asarray(lon)
        n = 2 ** self.z
        px = ((lon + 180) / 360 * n - self.tx0) * 256 - 0.5
        lr = np.radians(lat)
        py = ((1 - np.log(np.tan(lr) + 1 / np.cos(lr)) / np.pi) / 2 * n - self.ty0) * 256 - 0.5
        x0 = np.clip(np.floor(px).astype(int), 0, self.img.shape[1] - 2); y0 = np.clip(np.floor(py).astype(int), 0, self.img.shape[0] - 2)
        fx = np.clip(px - x0, 0, 1); fy = np.clip(py - y0, 0, 1)
        I = self.img
        return (I[y0, x0] * (1 - fx) * (1 - fy) + I[y0, x0 + 1] * fx * (1 - fy) + I[y0 + 1, x0] * (1 - fx) * fy + I[y0 + 1, x0 + 1] * fx * fy)
