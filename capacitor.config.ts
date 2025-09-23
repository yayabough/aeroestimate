// capacitor.config.ts
// IMPORTANT : pas de typing strict ici pour éviter les erreurs sur Vercel.
const config = {
  appId: 'com.autoflaws.detector',
  appName: 'Car Flaws Detector',
  // Ce champ est ignoré par Vercel (il sert uniquement quand tu build l'app mobile)
  webDir: 'public',
  // Laisse ou enlève "server" selon ton besoin mobile local; Vercel s'en fiche.
  // server: { url: 'http://192.168.0.42:3000', cleartext: true },
};

export default config;
