"""Do the pieces standing in the study run into each other? Their places are read from web/furnish.js and the side
pictures' from web/chamber.js, their shapes from the models; prints the distance between each two (mm), exit 1 under 30.
  uv run -q --no-project --with numpy,scipy tools/dev/furniture_gap.py
"""
import re, os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
import json, struct, sys
import numpy as np
from scipy.spatial import cKDTree
D='web/assets/models/'
L,F=-1420,-750; E=np.pi/2
def load(n):
    b=open(D+n+'.glb','rb').read(); jl=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+jl]); bin=b[20+jl+8:]
    out=[]
    def mat(nd):
        if 'matrix' in nd: return np.array(nd['matrix']).reshape(4,4).T
        m=np.eye(4); x,y,z,w=nd.get('rotation',[0,0,0,1])
        R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
        m[:3,:3]=R*np.array(nd.get('scale',[1,1,1])); m[:3,3]=nd.get('translation',[0,0,0]); return m
    def acc(i):
        a=j['accessors'][i]; v=j['bufferViews'][a['bufferView']]; dt={5126:'<f4',5123:'<u2',5125:'<u4',5122:'<i2',5120:'i1',5121:'u1'}[a['componentType']]; c={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
        o=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride',np.dtype(dt).itemsize*c)
        r=np.ndarray((a['count'],c),dt,bin,o,(st,np.dtype(dt).itemsize)).astype(float)
        if a.get('normalized'): r/= {'<i2':32767,'<u2':65535,'i1':127,'u1':255}[dt]
        return r
    def walk(i,M):
        nd=j['nodes'][i]; M=M@mat(nd)
        if 'mesh' in nd:
            for p in j['meshes'][nd['mesh']]['primitives']:
                v=acc(p['attributes']['POSITION'])@M[:3,:3].T+M[:3,3]; t=acc(p['indices']).astype(int).reshape(-1,3); out.append(v[t])
        for c in nd.get('children',[]): walk(c,M)
    for i in j['scenes'][0]['nodes']: walk(i,np.eye(4))
    t=np.concatenate(out); rng=np.random.default_rng(1)            # points spread over the surface
    a=np.linalg.norm(np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]),axis=1); k=rng.choice(len(t),60000,p=a/a.sum()); u=rng.random((60000,2)); f=u.sum(1)>1; u[f]=1-u[f]
    p=t[k,0]+(t[k,1]-t[k,0])*u[:,:1]+(t[k,2]-t[k,0])*u[:,1:]
    return np.c_[p[:,0],-p[:,2],p[:,1]]*1000
C={}
def place(n,at,yaw,k=1):
    C.setdefault(n,None)
    if C[n] is None: C[n]=load(n)
    c,s=np.cos(yaw),np.sin(yaw); p=C[n]*k
    return np.c_[p[:,0]*c-p[:,1]*s,p[:,0]*s+p[:,1]*c,p[:,2]]+at

src = open('web/furnish.js').read()
def gap(p, q): return cKDTree(p).query(q)[0].min()
P = {}
for name, at, yaw, k in re.findall(r"await piece\('(\w+)', \[([^\]]+)\], ([^,\[]+), \[.*?\], ([\d.]+)\);", src):
    if 'ROSE' in at: continue                              # (the chandelier hangs)
    ev = lambda t: eval(t, {'L': L, 'F': F, 'EAST': E})
    P[name] = place(name, np.array([ev(t) for t in at.split(',')], float), ev(yaw), float(k))
# (the pictures on the left wall: their frames as boxes, 55 mm off it, 78 mm wide and their corners 13 more: web/frame.js)
for y, z, key, w, h, s in re.findall(r"picture\(\[Xl, ([-\w.]+), (\d+)\], '(\w+)', '\w+', (\d+), (\d+), 'east', ([\d.]+)\)", open('web/chamber.js').read()):
    y = 420. if y == 'ROOM.hearth' else float(y); z, w, h, s = map(float, (z, w, h, s)); a, b = w / 2 + 91, h / 2 + 91
    P[key + ' (picture)'] = np.stack(np.meshgrid(np.linspace(L, L + 55, 6), np.linspace(y - a, y + a, 90), np.linspace(z - b, z + b, 60)), -1).reshape(-1, 3)
# (the gramophone on its cabinet, by the window: web/gramophone.js. From the wall behind it, 1300, the cases, whose doors stand at 1190, and the way
# out to the balcony, whose middle 900 mm are kept free)
g = open('web/gramophone.js').read()
gx, gy, small, turned, on = [float(v) for v in re.search(r"AT = \(ROOM\) => \[(\d+), ROOM.wall - (\d+), ROOM.floor\], SMALL = ([\d.]+), HIGH = 700 \* SMALL, YAW = (-?[\d.]+)", g).groups()] + [float(re.search(r'place = \[X, Y - (\d+)', g)[1])]
P['ClassicNightstand_01'] = place('ClassicNightstand_01', np.array([gx, 1300 - gy, F]), 0, small)
P['gramophone'] = place('gramophone', np.array([gx, 1300 - gy - on, F + 700 * small]), turned)
# (the globe on its table: web/furnish.js STAND)
t = [float(v) for v in re.search(r"STAND = \{ at: \(ROOM\) => \[(-?\d+), ROOM.wall - (\d+), ROOM.floor\], k: ([\d.]+), yaw: ([\d.]+)", src).groups()]
small = float(re.search(r'SIZE = ([\d.]+), FOOT', open('web/globe.js').read()).group(1))
P['side_table_tall_01'] = place('side_table_tall_01', np.array([t[0], 1300 - t[1], F]), .3, t[2])
P['globe'] = place('globe', np.array([t[0], 1300 - t[1], F + 761 * t[2] + 263 * small]), t[3], small)
walls = {k: (1300 - P[k][:, 1].max(), 1190 - P[k][:, 0].max(), P[k][:, 0].min() - 460) for k in ('ClassicNightstand_01', 'gramophone')}
D0 = [np.array(v, float) for v in ((-920, -520), (920, 480))]    # (the desk, seen from above)
n = list(P); bad = len(n) < 5
if bad: print('FAIL: pieces not found in the sources:', n)
for i, a in enumerate(n):
    q = P[a][:, :2]; d = np.linalg.norm(np.maximum(np.maximum(D0[0] - q, q - D0[1]), 0), axis=1).min()
    if 'picture' not in a: print(f'{a} - desk: {d:.0f}'); bad |= d < 30
    for b in n[i + 1:]:
        if 'picture' in a and 'picture' in b or {a, b} in ({'ClassicConsole_01', 'marble_bust_01'}, {'ClassicConsole_01', 'horse_statue_01'}, {'side_table_tall_01', 'globe'}, {'ClassicNightstand_01', 'gramophone'}): continue
        g = gap(P[a], P[b])
        bad |= g < 30; print(f'{a} - {b}: {g:.0f}' + ('   MEETS' if g < 30 else ''))
print(f"globe - the left wall, the window's: {P['globe'][:, 0].min() - L:.0f}, {1300 - P['globe'][:, 1].max():.0f}")
for k, v in walls.items(): print(f'{k} - the wall, the cases, the way out: ' + ', '.join(f'{x:.0f}' for x in v)); bad |= min(v) < 20
sys.exit(int(bad))
