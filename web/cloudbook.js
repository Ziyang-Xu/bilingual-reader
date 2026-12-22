'use strict';
// A book of a library kept in the cloud (docs/cloud-library-plan.md): its file fetched to this machine before the open book
// is put away for it, so that nothing is taken up that cannot be read. serve.py /api/prepare says "ready" at once for a book
// that is here (and for any book of a library that is not in the cloud). A line at the foot of the window tells of the rest:
// what is being fetched, how large, how long; it can be let go, and another book asked for takes its place.
window.CloudBook = (() => {
  const SHOW = 350, GIVE_UP = 180000;                               // (ms: no line for what comes at once; after so long it is said why)
  let el = null, hideT = 0;
  const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
  function line(html, button, on) {
    clearTimeout(hideT);
    if (!el) { el = document.createElement('div'); el.id = 'cloudLine'; el.setAttribute('role', 'status'); document.body.append(el); }
    el.replaceChildren();
    const s = document.createElement('span'); s.textContent = html; el.append(s);
    if (button) { const b = document.createElement('button'); b.textContent = button; b.onclick = (e) => { e.stopPropagation(); on(); }; el.append(b); }
    el.hidden = false;
  }
  const gone = (ms = 0) => { clearTimeout(hideT); hideT = setTimeout(() => { if (el) el.hidden = true; }, ms); };
  const ask = async (id, post) => {
    const r = await fetch(post ? 'api/prepare' : `api/prepare?id=${encodeURIComponent(id)}`,
      post ? { method: 'POST', body: JSON.stringify({ id, open: id, desk: window.Desk?.list().map((b) => b.id) || [] }) } : { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  // true: the book can be opened; false: let go of, given up, or another asked for meanwhile (stale)
  async function ready(id, title, stale = () => false) {
    let a;
    try { a = await ask(id, true); } catch { return true; }          // (a server that does not know of this: opened as ever)
    if (!/^(fetching|preparing|cloud)$/.test(a.status)) return true;
    const t0 = performance.now(), name = title ? `《${title}》` : '这本书';
    let off = false, said = '';
    try {
      for (;;) {
        await new Promise((r) => setTimeout(r, Math.min(1000, 250 + (performance.now() - t0) / 20)));
        if (off || stale()) return false;
        const t = performance.now() - t0;
        try { a = await ask(id, t > 30000 && Math.round(t / 1000) % 30 === 0); } catch { /* the server busy: asked again */ }
        if (off || stale()) return false;
        if (a.status === 'ready') return true;
        if (a.status === 'failed' || t > GIVE_UP) {
          line(a.status === 'failed' ? `${name}整理不成：${a.reason || '原因不明'}` : `${name}还没从云端取到：请看看网络，以及 Google Drive 是否在运行`, '知道了', () => gone());
          gone(12000); said = 'why';
          return false;
        }
        if (t > SHOW) {
          const what = a.status === 'preparing' ? '正在整理' : '正在从云端取';
          line(`${what}${name}${a.size ? ` · ${mb(a.size)}` : ''}${t > 4000 ? ` · ${Math.round(t / 1000)} 秒` : ''}`, '不取了', () => { off = true; gone(); });
        }
      }
    } finally { if (!said) gone(); }
  }
  return { ready };
})();
