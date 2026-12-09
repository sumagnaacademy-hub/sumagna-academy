# Connecting the shared database (about 10 minutes, free)

Until you do this, the app works on one device only. Once it's connected, everyone signs in with their own account and the phones stay in sync.

## 1. Create the Supabase project
1. Go to **https://supabase.com** and sign up (free, no card needed).
2. Click **New project**. Give it a name (e.g. `sumagna`), choose a database password (save it somewhere safe), and pick the region closest to Ghana (e.g. *West EU* or *South Africa*).
3. Wait a minute or two for the project to start.

## 2. Create the tables and rules
(If you already did this with an earlier version of the app, run the new `supabase-setup.sql` again. It's safe, and it keeps your accounts and data.)

1. In the left menu open **SQL Editor** → **New query**.
2. Open `supabase-setup.sql` from this folder, copy **all** of it, paste it in, and press **Run**. You should see "Success". It's safe to run again.

## 3. Sign-in settings
1. Left menu → **Authentication** → **Sign In / Providers** → **Email**. Keep **"Confirm email"** turned **on** (it only applies to your own owner account; staff accounts made in the app don't need email).
2. On the same page, set the **minimum password length** to **6** if it's higher, so 6-digit PINs are accepted.
3. Leave **"Allow new users to sign up"** on for now. You'll turn it off in step 10, once your own account exists.

## 4. Connect the app
1. **Project URL:** click **Connect** at the top of your project (or go to **Project Settings → Data API**). Copy the URL that looks like `https://xxxxxxxx.supabase.co`.
2. **Key:** go to **Project Settings → API Keys**. On the **Publishable and secret API keys** tab, copy the **Publishable key**. It starts with `sb_publishable_`.
   - Supabase replaced the old "anon" key with this one. Older projects still have the anon key on the **Legacy API Keys** tab; either works.
   - **Never** use the **secret** key (`sb_secret_…`) or the legacy `service_role` key in the app. Those bypass every permission rule.
3. Open `config.js` in this folder and paste them in:
   ```js
   window.APP_CONFIG = {
     supabaseUrl: 'https://xxxxxxxx.supabase.co',
     supabaseAnonKey: 'sb_publishable_xxxxxxxxxxxx',
     staffEmailBase: 'you@gmail.com',
   };
   ```
   For **staffEmailBase**, use a real email address you can read, ideally the same one you used to sign up to Supabase. Staff accounts are stored behind the scenes as `you+kofi.asante@gmail.com`. These addresses are never emailed, but Supabase only accepts real, working addresses. Set it **before** you create any staff, and don't change it afterwards.
   The publishable key is meant to be public. The rules from step 2 decide what each person can see and change.
4. Upload the folder again (Netlify Drop: drag the folder onto your site's **Deploys** page).

## 5. Create your own (owner) account
This is the one account that uses an email and password instead of a PIN: yours, the main admin. You only do it once.
1. Open the app. The sign-in screen asks for a username and PIN. Tap **Owner: sign in with email**, then **First-time setup**.
2. Enter your name, **the same email address you used to create your Supabase account**, and a password of at least 8 characters.
   - Supabase's free email sender only delivers to people on your Supabase team, which means your own Supabase login email.
   - Supabase also rejects addresses whose domain can't receive email. That's why a made-up or unconfigured address (e.g. `name@sumagna.com` if that domain has no working mailboxes) shows **"invalid"**.
3. Open the confirmation email Supabase sends and click the link.
3. Sign in with your email and password. You'll see **"Waiting for approval"**. That's expected: **nobody becomes admin automatically**, so a stranger who finds the link can't take over.

## 6. Make yourself admin (once)
1. In Supabase → **SQL Editor** → **New query**, paste this with **your** email and press **Run**:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```
2. In the app tap **Check again**. You're now Admin.

## 7. Load your budgets (private)
1. Go to **Finances → Set up finances**.
2. Tap **Import budgets file** and choose `sumagna-budgets-2026.json`. That file is sent to you separately and is **not** part of the app, so the amounts never become public. Keep it private, and don't put it in the app folder you upload.

## 8. Add the staff-accounts function (once)
This small server function lets **you** create staff accounts with a username and PIN. Only the admin can use it.
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it exactly **`staff`**.
3. Delete the example code, then paste in **all** of `supabase/functions/staff/index.ts` from the app folder. Click **Deploy**.
4. Open the function's **Details** (or Settings) tab and turn **off** **"Verify JWT"** / "Enforce JWT verification", then save. Supabase's built-in check can't read the newer sign-in keys and would block every request. The function checks for itself that the caller is a signed-in admin, so it stays protected.
5. **Test it:** in the app, go to **More → Staff & roles → + Add staff member**. If something is wrong, the app now says exactly what (missing function, or Verify JWT still on). The function's **Logs** tab in Supabase shows more detail.

## 9. Add your staff
1. In the app, go to **More → Staff & roles → + Add staff member**.
2. Enter their first and last name. A username is suggested (e.g. `kofi.asante`), and you can change it.
3. Choose their role (**Coach**, **Club director** or **Admin**) and a **6-digit PIN**. Simple PINs like 000000 or 123456 are refused.
4. Give them their **username and PIN in person**, not in a group chat.
5. They open the app, enter the username and PIN, and they're in. They need internet the first time on each device; after that it works offline.
- **Forgot their PIN?** Use **Reset PIN** next to their name. The old PIN stops working immediately.
- **Leaving the academy?** Set their role to **No access**. Their phone wipes its Sumagna data the next time it connects.

## 10. Close public sign-up
Supabase → **Authentication** → **Sign In / Providers** → turn **off** **"Allow new users to sign up"** and save. From now on, only you can create accounts, from inside the app.

## Who can do what
| | Players & scouting | Finances | Staff |
|---|---|---|---|
| Admin | Add, edit, delete | Edit | Approve and set roles |
| Club director | Add, edit, delete | View, and approve monthly budgets | — |
| Coach | Add and edit | Hidden | — |

To remove someone's access, set their role to **No access**. The next time their phone connects, the app deletes all Sumagna data from it.

**Club director** is the role for your director: they see the finances, approve monthly budgets, and can delete players and reports.

## Good to know
- **Offline:** every phone keeps its own copy. Changes made without signal are saved straight away and sync when there's internet again. The pill in the header shows the status. Failed uploads are retried automatically and never thrown away.
- **Refused changes:** if the database refuses a change (for example, something a role isn't allowed to do), the header shows "change refused" and **More** lists it until you dismiss it.
- **Access checks:** each phone confirms the person's access whenever it's online. A phone that hasn't connected for **30 days** asks to reconnect before showing any data. Removing someone's access takes effect the next time their phone connects, and a phone that never reconnects can't be reached, so ask staff to sign out on shared or borrowed phones.
- **Free plan pause:** Supabase pauses free projects after 1 week with no activity. If that ever happens (e.g. over a long holiday), sign in at supabase.com and click **Restore project**. Nothing is lost, and phones keep working offline in the meantime.
- **Backups:** Admin → **More → Save backup file** downloads the **whole shared database** (not just one phone). Do it monthly and keep the file somewhere private: it contains player photos, dates of birth, reports and finances.
- **Test your backup** once before you rely on it. Create a second free Supabase project (e.g. `sumagna-test`), point a copy of the app at it, make yourself admin there, then use **More → Restore from backup**. Check that the players, reports and budgets are all there. Restoring into the live project replaces records with the backup's versions, so practise on the test project first.
- **About PINs:** a 6-digit PIN is quick to type but easier to guess than a password. Supabase slows down repeated wrong guesses and the app pauses for a minute after 5 wrong tries. Use a different PIN for each person, never share PINs in groups, and reset a PIN straight away if you think someone else knows it.
- **Usernames behind the scenes:** Supabase stores staff as `you+username@gmail.com`, built from `staffEmailBase` in `config.js`. Those addresses are never emailed. If the academy later gets its own working email domain, you can keep using the Gmail base, because staff only ever see their username.
- **If two people edit the same player at the same moment,** the last save wins. Reports never clash, because each report is its own record, and only its author, the club director or the admin can change it.

## Next: push notifications
When sign-in works, follow **SETUP-PUSH.md** so phones get notifications even when the app is closed (including iPhones).
