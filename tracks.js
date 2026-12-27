// Rotas neste aparelho, no IndexedDB. A conta recebe uma cópia depois. O localStorage é pequeno demais para elas.
let opening;
function open() {
  opening ??= new Promise((ok, fail) => {
    const r = indexedDB.open('ritmo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('tracks', { keyPath: 'id' });
    r.onsuccess = () => {
      r.result.onclose = () => { opening = null; };
      ok(r.result);
    };
    r.onerror = () => fail(r.error);
  }).catch((e) => { opening = null; throw e; });
  return opening;
}

async function run(mode, action) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction('tracks', mode);
    const req = action(tx.objectStore('tracks'));
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

export const saveTrack = (id, track) => run('readwrite', (s) => s.put({ ...track, id }));
export const loadTrack = (id) => run('readonly', (s) => s.get(id));
export const allTracks = () => run('readonly', (s) => s.getAll());
export const dropTrack = (id) => run('readwrite', (s) => s.delete(id));
