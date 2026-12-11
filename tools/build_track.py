"""Builds game data for one course from real elevation data.

Input:  tools/courses/<id>.json   (course line as lat/lon points + section/jump metadata)
Output: data/<id>.json, data/<id>_near.bin, data/<id>_far.bin

Elevation: AWS Terrain Tiles (terrarium), see tools/dem.py
"""
import json, math, os, sys
import numpy as np
from dem import DEM

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STEP = 2.0          # course sample spacing (m)
NEAR_DX = 10.0      # near terrain grid spacing (m)
NEAR_MARGIN = 1600  # near terrain margin around course (m)
FAR_DX = 120.0
FAR_HALF = 18000    # far terrain half size (m)


def gauss_smooth(a, sigma_pts, mode='nearest'):
    if sigma_pts <= 0: return a.copy()
    r = int(sigma_pts * 3) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma_pts) ** 2); k /= k.sum()
    pad = np.pad(a, r, mode='edge')
    return np.convolve(pad, k, mode='valid')


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def main(cid):
    src = json.load(open(os.path.join(ROOT, 'tools', 'courses', cid + '.json')))
    pts = np.array(src['points'], dtype=float)  # lat, lon
    lat0, lon0 = pts[:, 0].mean(), pts[:, 1].mean()
    mx = 111320.0 * math.cos(math.radians(lat0)); mz = 110540.0

    def to_xz(lat, lon): return (np.asarray(lon) - lon0) * mx, -(np.asarray(lat) - lat0) * mz
    def to_ll(x, z): return lat0 - np.asarray(z) / mz, lon0 + np.asarray(x) / mx

    X, Z = to_xz(pts[:, 0], pts[:, 1])
    rawcum = np.concatenate([[0], np.cumsum(np.hypot(np.diff(X), np.diff(Z)))])
    def pfrac(p):  # waypoint index (float) -> fraction of course length
        i = int(min(max(p, 0), len(rawcum) - 1.001)); f = p - i
        return float((rawcum[i] + (rawcum[min(i + 1, len(rawcum) - 1)] - rawcum[i]) * f) / rawcum[-1])
    # --- resample course line evenly and smooth it (remove GPS jitter) ---
    seg = np.hypot(np.diff(X), np.diff(Z)); cum = np.concatenate([[0], np.cumsum(seg)])
    n = int(cum[-1] / 1.0)
    t = np.linspace(0, cum[-1], n)
    x1 = np.interp(t, cum, X); z1 = np.interp(t, cum, Z)
    sm = src.get('smooth', 12)
    x1 = gauss_smooth(x1, sm); z1 = gauss_smooth(z1, sm)
    seg = np.hypot(np.diff(x1), np.diff(z1)); cum = np.concatenate([[0], np.cumsum(seg)])
    L = cum[-1]
    s = np.arange(0, L, STEP)
    cx = np.interp(s, cum, x1); cz = np.interp(s, cum, z1)
    N = len(s)
    print(cid, 'course length (horizontal) %.0f m, %d samples' % (L, N))

    # --- elevation ---
    margin_deg = (NEAR_MARGIN + 400) / mz
    la, lo = to_ll(cx, cz)
    near_dem = DEM(la.min() - margin_deg, la.max() + margin_deg, lo.min() - margin_deg * mz / mx, lo.max() + margin_deg * mz / mx, src.get('zoom', 14))
    ground = near_dem.sample(la, lo)

    # tangent / normal
    tx = np.gradient(cx); tz = np.gradient(cz); tl = np.hypot(tx, tz); tx /= tl; tz /= tl
    nx, nz = -tz, tx  # right-hand normal (x east, z south)

    # width per sample
    width = np.full(N, float(src.get('width', 30)))
    for w in src.get('widths', []):
        a, b, val = pfrac(w['p0']) * L, pfrac(w['p1']) * L, w['w']
        m = (s >= a) & (s <= b); width[m] = val
    width = gauss_smooth(width, 15)

    # centre height profile: smooth DEM along line, ensure monotone-ish descent
    yc = gauss_smooth(ground, src.get('hsmooth', 8))
    # cross slope from terrain left/right of the course
    off = np.maximum(width / 2, 6)
    hl = near_dem.sample(*to_ll(cx - nx * off, cz - nz * off))
    hr = near_dem.sample(*to_ll(cx + nx * off, cz + nz * off))
    bank = np.clip(gauss_smooth((hr - hl) / (2 * off), 25) * 0.7, -0.16, 0.16)
    # jumps / terrain features (profile offsets in metres)
    prof = np.zeros(N)
    for j in src.get('jumps', []):
        sj = pfrac(j['p']) * L; h = j.get('h', 3.0); l1 = j.get('l1', 40); l2 = j.get('l2', 25)
        up = smoothstep(sj - l1, sj, s); down = 1 - smoothstep(sj, sj + l2, s)
        prof += h * np.where(s < sj, up, down) * ((s > sj - l1) & (s < sj + l2))
    for c in src.get('compressions', []):
        sc = pfrac(c['p']) * L; d = c.get('d', 2.0); l = c.get('l', 40)
        prof -= d * np.exp(-0.5 * ((s - sc) / (l / 2.5)) ** 2)
    yc = yc + prof
    gmax = src.get('gmax', 0.95)
    for i in range(1, N):  # limit maximum gradient (DEM spikes)
        if yc[i] < yc[i - 1] - gmax * STEP: yc[i] = yc[i - 1] - gmax * STEP
    # scale vertical drop to the official numbers (DEM is smoothed, keep real start/finish heights)
    i_start = int(pfrac(src.get('start', 0)) * L / STEP); i_fin = min(N - 1, int(pfrac(src['finish']) * L / STEP))
    top, bottom = src['top'], src['bottom']
    real = yc[i_start] - yc[i_fin]
    k = (top - bottom) / real
    yc = bottom + (yc - yc[i_fin]) * k
    print('  DEM drop %.0f m -> scaled x%.3f to %d m' % (real, k, top - bottom))

    # --- near terrain grid ---
    gx0 = math.floor((cx.min() - NEAR_MARGIN) / NEAR_DX) * NEAR_DX
    gz0 = math.floor((cz.min() - NEAR_MARGIN) / NEAR_DX) * NEAR_DX
    gnx = int((cx.max() + NEAR_MARGIN - gx0) / NEAR_DX) + 1
    gnz = int((cz.max() + NEAR_MARGIN - gz0) / NEAR_DX) + 1
    GX, GZ = np.meshgrid(gx0 + np.arange(gnx) * NEAR_DX, gz0 + np.arange(gnz) * NEAR_DX)
    H = near_dem.sample(*to_ll(GX, GZ))
    # vertical scaling around finish height (keeps terrain consistent with the scaled course)
    hb = ground[i_fin]
    H = bottom + (H - hb) * k + (gauss_smooth(ground, 8)[i_fin] - hb) * 0  # same scaling as course
    # carve course into terrain: nearest course sample for each grid vertex
    print('  near grid %dx%d' % (gnx, gnz))
    flatX = GX.ravel(); flatZ = GZ.ravel()
    best_d2 = np.full(flatX.shape, 1e12); best_i = np.zeros(flatX.shape, dtype=np.int32)
    for i in range(0, N, 2):
        d2 = (flatX - cx[i]) ** 2 + (flatZ - cz[i]) ** 2
        m = d2 < best_d2; best_d2[m] = d2[m]; best_i[m] = i
    bi = best_i
    lat_d = (flatX - cx[bi]) * nx[bi] + (flatZ - cz[bi]) * nz[bi]
    hw = width[bi] / 2
    piste_h = yc[bi] + bank[bi] * np.clip(lat_d, -hw - 6, hw + 6) - 0.8
    tb = smoothstep(hw + 45, hw + 6, np.abs(lat_d))
    Hf = H.ravel()
    Hf = Hf * (1 - tb) + piste_h * tb
    H = Hf.reshape(H.shape)
    dist_course = np.sqrt(best_d2).reshape(H.shape)

    os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True)
    (np.clip(H, 0, 6500) * 10).astype('<u2').tofile(os.path.join(ROOT, 'data', cid + '_near.bin'))

    # --- far terrain ---
    fcx, fcz = (cx.min() + cx.max()) / 2, (cz.min() + cz.max()) / 2
    fn = int(2 * FAR_HALF / FAR_DX) + 1
    fx0, fz0 = fcx - FAR_HALF, fcz - FAR_HALF
    FX, FZ = np.meshgrid(fx0 + np.arange(fn) * FAR_DX, fz0 + np.arange(fn) * FAR_DX)
    fla, flo = to_ll(FX, FZ)
    far_dem = DEM(fla.min(), fla.max(), flo.min(), flo.max(), 11)
    FH = far_dem.sample(fla, flo)
    FH = bottom + (FH - hb) * k
    # sink far terrain under the near terrain area so the detailed mesh is always on top
    inner = smoothstep(0, 300, np.minimum.reduce([FX - gx0, gx0 + (gnx - 1) * NEAR_DX - FX, FZ - gz0, gz0 + (gnz - 1) * NEAR_DX - FZ]))
    FH = FH - inner * 25
    (np.clip(FH, 0, 6500) * 10).astype('<u2').tofile(os.path.join(ROOT, 'data', cid + '_far.bin'))

    # --- trees ---
    rng = np.random.default_rng(42)
    trees = []
    tl_ = src.get('treeline', 1900)
    cand = rng.uniform([gx0, gz0], [gx0 + (gnx - 1) * NEAR_DX, gz0 + (gnz - 1) * NEAR_DX], size=(src.get('tree_candidates', 220000), 2))
    def grid_sample(A, x, z):
        fx = (x - gx0) / NEAR_DX; fz = (z - gz0) / NEAR_DX
        ix = np.clip(fx.astype(int), 0, gnx - 2); iz = np.clip(fz.astype(int), 0, gnz - 2)
        ax = fx - ix; az = fz - iz
        return A[iz, ix] * (1 - ax) * (1 - az) + A[iz, ix + 1] * ax * (1 - az) + A[iz + 1, ix] * (1 - ax) * az + A[iz + 1, ix + 1] * ax * az
    th = grid_sample(H, cand[:, 0], cand[:, 1])
    tdc = grid_sample(dist_course, cand[:, 0], cand[:, 1])
    # slope
    gzz, gxx = np.gradient(H, NEAR_DX)
    tsl = grid_sample(np.hypot(gxx, gzz), cand[:, 0], cand[:, 1])
    # forest density: low-frequency noise for clearings/meadows
    def vnoise(x, z, sc, seed):
        r = np.random.default_rng(seed); g = r.random((64, 64))
        fx = x / sc; fz = z / sc; ix = np.floor(fx).astype(int); iz = np.floor(fz).astype(int); ax = smoothstep(0, 1, fx - ix); az = smoothstep(0, 1, fz - iz)
        def G(a, b): return g[a % 64, b % 64]
        return (G(iz, ix) * (1 - ax) + G(iz, ix + 1) * ax) * (1 - az) + (G(iz + 1, ix) * (1 - ax) + G(iz + 1, ix + 1) * ax) * az
    dens = 0.6 * vnoise(cand[:, 0], cand[:, 1], 380, 1) + 0.4 * vnoise(cand[:, 0], cand[:, 1], 120, 2)
    tlv = tl_ + (vnoise(cand[:, 0], cand[:, 1], 250, 3) - 0.5) * 160
    keep = (th < tlv) & (tsl < 0.9) & (dens > src.get('forest_cut', 0.42))
    keep &= tdc > 28  # keep clear of the course corridor
    # sparse trees near the treeline
    keep &= rng.random(len(cand)) < np.clip((tlv - th) / 120, 0.15, 1)
    keep &= rng.random(len(cand)) < np.clip(1.4 - tdc / 1000, 0.25, 1)
    idx = np.nonzero(keep)[0]
    if len(idx) > 45000: idx = rng.choice(idx, 45000, replace=False)
    idx = idx[np.argsort(tdc[idx])]  # nearest to the course first (client can take a prefix)
    tarr = np.stack([cand[idx, 0], th[idx], cand[idx, 1], rng.uniform(0.75, 1.35, len(idx))], 1).astype('<f4')
    tarr.tofile(os.path.join(ROOT, 'data', cid + '_trees.bin'))
    trees = len(idx)
    print('  trees', trees)

    # --- houses (villages) ---
    houses = []
    for area in src.get('villages', []):
        ax_, az_ = to_xz(area['lat'], area['lon'])
        for _ in range(area['n']):
            for _try in range(30):
                x = ax_ + rng.normal(0, area['r']); z = az_ + rng.normal(0, area['r'] * area.get('rz', 1))
                if not (gx0 < x < gx0 + (gnx - 1) * NEAR_DX and gz0 < z < gz0 + (gnz - 1) * NEAR_DX): continue
                if grid_sample(dist_course, np.array([x]), np.array([z]))[0] < 45: continue
                hh = grid_sample(H, np.array([x]), np.array([z]))[0]
                houses.append([round(float(x), 1), round(float(hh), 1), round(float(z), 1), round(float(rng.uniform(0, math.pi)), 2), round(float(rng.uniform(0.8, 1.6)), 2)])
                break

    # --- sections ---
    out = {
        'id': cid, 'name': src['name'], 'place': src['place'], 'country': src['country'],
        'length': src['length'], 'top': top, 'bottom': bottom,
        'lat0': lat0, 'lon0': lon0,
        'step': STEP,
        'course': {
            'x': [round(float(v), 2) for v in cx], 'z': [round(float(v), 2) for v in cz],
            'y': [round(float(v), 2) for v in yc], 'w': [round(float(v), 1) for v in width],
            'bank': [round(float(v), 3) for v in bank],
        },
        'start': i_start * STEP, 'finish': i_fin * STEP,
        'sections': [{'name': n_, 's': round(pfrac(p_) * L, 1)} for n_, p_ in src['sections']],
        'splits': [round(pfrac(f) * L, 1) for f in src.get('splits', [])],
        'nets': src.get('nets', []),
        'features': [dict(f, s=round(pfrac(f['p']) * L, 1)) for f in src.get('features', [])],
        'near': {'x0': gx0, 'z0': gz0, 'dx': NEAR_DX, 'nx': gnx, 'nz': gnz, 'file': cid + '_near.bin'},
        'far': {'x0': fx0, 'z0': fz0, 'dx': FAR_DX, 'nx': fn, 'nz': fn, 'file': cid + '_far.bin'},
        'trees': trees, 'houses': houses,
        'peaks': [dict(p, **dict(zip(('x', 'z'), map(lambda v: round(float(v), 1), to_xz(p['lat'], p['lon']))))) for p in src.get('peaks', [])],
        'sun': src.get('sun', [0.4, 0.55, -0.7]),
    }
    json.dump(out, open(os.path.join(ROOT, 'data', cid + '.json'), 'w'), separators=(',', ':'))
    # drop profile
    g = -np.diff(yc) / STEP
    print('  max grade %.2f, mean %.2f' % (g[i_start:i_fin].max(), (yc[i_start] - yc[i_fin]) / (i_fin - i_start) / STEP))


if __name__ == '__main__':
    for cid in sys.argv[1:]: main(cid)
