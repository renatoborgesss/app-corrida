// Login com Google e dados na conta. Carrega o Firebase só quando é preciso.
// Estes valores são públicos por natureza: quem protege os dados são as regras em firestore.rules.
const config = {
  apiKey: 'AIzaSyDU9gfihiwiYkzQSoS6330e-oo2BNEHDsE',
  authDomain: 'app-corrida-52117.firebaseapp.com',
  projectId: 'app-corrida-52117',
  storageBucket: 'app-corrida-52117.firebasestorage.app',
  messagingSenderId: '922853597062',
  appId: '1:922853597062:web:07d755892400e054d9d607',
};

let ready;

/** Abre a conexão uma vez só. `onUser` recebe a pessoa logada ou null. */
export function connect(onUser) {
  ready ??= import('./firebase.js').then((fb) => {
    const app = fb.initializeApp(config);
    const auth = fb.initializeAuth(app, {
      persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence],
      popupRedirectResolver: fb.browserPopupRedirectResolver,
    });
    const db = fb.getFirestore(app);
    // Tudo fica em users/{uid}: runs, workouts e settings. A rota fica em runs/{id}/route/gps.
    const all = (uid, kind) => fb.collection(db, 'users', uid, kind);
    const route = (uid, id) => fb.collection(db, 'users', uid, 'runs', id, 'route');
    fb.onAuthStateChanged(auth, onUser);
    return {
      // Sem await antes do popup: o Safari só abre a janela se ela vier direto do toque.
      signIn: () => fb.signInWithPopup(auth, new fb.GoogleAuthProvider()),
      signOut: () => fb.signOut(auth),
      list: async (uid, kind) => (await fb.getDocs(all(uid, kind))).docs.map((d) => ({ ...d.data(), id: d.id })),
      put: (uid, kind, id, data) => fb.setDoc(fb.doc(all(uid, kind), id), data),
      async remove(uid, kind, id) {
        // A rota sai antes: sem o treino, ela ficaria perdida na conta.
        if (kind === 'runs') await fb.deleteDoc(fb.doc(route(uid, id), 'gps'));
        await fb.deleteDoc(fb.doc(all(uid, kind), id));
      },
      getRoute: async (uid, id) => (await fb.getDocs(route(uid, id))).docs[0]?.data().points ?? null,
      putRoute: (uid, id, points) => fb.setDoc(fb.doc(route(uid, id), 'gps'), { points }),
    };
  }).catch((e) => { ready = null; throw e; });
  return ready;
}
