# Push notifications (about 20 minutes, free)

Once this is set up, phones get a notification even when the app is closed:

| What happens | Who is notified |
|---|---|
| A new trialist is added | All staff (not the person who added them) |
| A trialist is signed | All staff |
| A trial or progress report is written | Admin and club director |
| A month's budget is sent for review | Club director |
| The director approves or asks for changes | Admin |
| Every morning at 07:00: trials ending tomorrow, ending today, or waiting for a decision | Admin and club director |

You need to have finished **SETUP-SUPABASE.md** first, so sign-in already works.

---

## 1. Make your notification keys (on your computer, once)
In VS Code, open the `sumagna-app` folder, then **Terminal → New Terminal**, and run:
```
npx web-push generate-vapid-keys
```
It prints a **Public Key** and a **Private Key**. Keep this window open, because you'll need both.

Then make a **webhook secret** (a long random password that only Supabase knows):
```
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```
Copy the result somewhere safe for the next steps.

> The **private key** and the **webhook secret** must never go into the app folder, WhatsApp or email. They only go into Supabase (step 3).

## 2. Put the public key in the app
Open `config.js` and paste the **Public Key**:
```js
vapidPublicKey: 'BOx…',
```

## 3. Add the secrets to Supabase
Supabase → **Edge Functions** → **Secrets**. Add these four:

| Name | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | the Public Key from step 1 |
| `VAPID_PRIVATE_KEY` | the Private Key from step 1 |
| `VAPID_SUBJECT` | `mailto:` followed by your email, e.g. `mailto:you@example.com` |
| `WEBHOOK_SECRET` | the webhook secret from step 1 |

## 4. Update the database
Supabase → **SQL Editor** → run `supabase-setup.sql` again. This adds the table that remembers which phones want notifications. It's safe to re-run and keeps all your data.

## 5. Create the `notify` function
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it exactly **`notify`**.
3. Delete the example code, then paste in **all** of `supabase/functions/notify/index.ts` from the app folder. Click **Deploy**.
4. Open the function's **Settings** (or Details) and turn **off** "Verify JWT" / "Enforce JWT verification", then save. The function is protected by your webhook secret instead.

## 6. Send changes to the function
Supabase → **Integrations** → **Webhooks** (enable it if asked) → **Create a new hook**:
- **Name:** `notify-on-change`
- **Table:** `records`
- **Events:** tick **Insert** and **Update**
- **Type of webhook:** *Supabase Edge Functions* → choose **notify**, method **POST**
- **HTTP Headers:** add `x-webhook-secret` with your webhook secret as the value (leave `Content-type: application/json` as it is)
- Click **Create webhook**.

## 7. The daily trial check
Supabase → **Integrations** → **Cron** (enable it if asked) → **Jobs** → **Create job**:
- **Name:** `daily-trial-check`
- **Schedule:** `0 7 * * *` (every day at 07:00 Ghana time)
- **Type:** *Supabase Edge Function* → **notify**, method **POST**
- **HTTP Headers:** add `x-webhook-secret` with your webhook secret
- **Body:** `{"daily": true}`
- Click **Create**.

## 8. Upload the app
In `sw.js`, raise the number in the `CACHE = 'sumagna-app-v…'` line by one (whatever it is now, e.g. `v11` → `v12`), then drag the `sumagna-app` folder onto your site's **Deploys** page in Netlify.

## 9. Turn notifications on, on each phone
**iPhone or iPad** (iOS 16.4 or newer)
1. Open the app link in **Safari** → Share → **Add to Home Screen**.
2. Open Sumagna **from the Home Screen icon**. It won't work from inside Safari.
3. Sign in → tap the **bell** → **Turn on notifications** → **Allow**.

**Android**
Open the app (installed, or in Chrome) → sign in → **bell** → **Turn on notifications** → **Allow**.

**Windows laptop**
Open the installed app (or Chrome/Edge) → **bell** → **Turn on notifications** → **Allow**.

Each person does this on each of their own devices. To stop, use the bell → **Turn off**. Signing out also stops notifications on that device.

## 10. Test it
Ask a coach to add a test trialist. Within a few seconds, your phone (and the director's) should show **"New trialist: …"**. Tapping it opens that trialist in the app.

---

## If nothing arrives
- **Check the function's log:** Supabase → Edge Functions → **notify** → **Logs**.
  - `401 Not allowed` means the webhook secret in the webhook (or cron job) doesn't match `WEBHOOK_SECRET`.
  - `VAPID keys are not set` means step 3 is missing a key.
  - `{"sent":0}` means nobody with a turned-on phone should get that message, or the person who made the change is the only one.
- **On iPhone:** the app must be opened from the **Home Screen** icon, notifications must be allowed in *Settings → Notifications → Sumagna*, and Focus / Do Not Disturb hides them.
- **Changed phones or reinstalled the app?** Tap the bell → **Turn on notifications** again on the new device.
- Removing someone's access (role **No access**) stops all their notifications straight away.
