// Login com Google e registro na conta. Carrega o Firebase só quando é preciso.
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
    const runs = (uid) => fb.collection(db, 'users', uid, 'runs');
    fb.onAuthStateChanged(auth, onUser);
    return {
      // Sem await antes do popup: o Safari só abre a janela se ela vier direto do toque.
      signIn: () => fb.signInWithPopup(auth, new fb.GoogleAuthProvider()),
      signOut: () => fb.signOut(auth),
      list: async (uid) => (await fb.getDocs(runs(uid))).docs.map((d) => ({ id: d.id, ...d.data() })),
      put: (uid, { id, start, name, done, completed, gps }) => fb.setDoc(fb.doc(runs(uid), id), { start, name, done, completed, ...(gps && { gps }) }),
      remove: (uid, id) => fb.deleteDoc(fb.doc(runs(uid), id)),
    };
  }).catch((e) => { ready = null; throw e; });
  return ready;
}
