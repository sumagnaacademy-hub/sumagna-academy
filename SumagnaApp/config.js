// Shared database connection. Leave both empty to run on this device only.
// Fill these in from Supabase → Project Settings → API Keys (see SETUP-SUPABASE.md).
window.APP_CONFIG = {
  supabaseUrl: 'https://smjzjhphwgbkchchkikf.supabase.co',      // e.g. 'https://abcdefgh.supabase.co'
  supabaseAnonKey: 'sb_publishable_cPeA7FB0m4WL53qbxR94Qg_zPqa1tIJ',  // the Publishable key (starts with sb_publishable_), or the legacy anon key
  vapidPublicKey: 'BDbQGgnYB6BW9MBXb-wxEZ3cksvHoUFCMafAB7owRoI1q-tpZ_zpNz4IMw3WdUVFSYSbg9aid5cAOq7M4LvpywA',
  // Staff accounts: a real email address you can read (e.g. your Gmail). Staff are stored as name+username@… and are
  // never emailed. Set this once, before creating any staff; changing it later stops existing staff from signing in.
  staffEmailBase: 'sumagnacademy@gmail.com',   // e.g. 'larry@gmail.com'   // push notifications: the PUBLIC key from SETUP-PUSH.md step 1 (never the private one)
};
