# Sumagna Academy app

One app for **Players**, **Scouting & trials** and **Finances**. It runs on iPhone, Android and laptops and works offline. Once the shared database is connected, coaches and club directors work together from their own phones.

## Sections
- **Home:** player and trialist counts, trials needing a decision, this month's spending (admin and TD), latest reports, birthdays.
- **Players:** photo, name, date of birth, age (worked out automatically), preferred foot, height, weight, region, city/town, position, notes. Players can be marked "Left the academy". Search plus filters by year of birth, age, position, foot, region, city, height and weight, and sorting by name, age, height, weight or score. The same filters work in Scouting.
- **Scouting:** trialists with the same biodata plus the trial period (start and end). Each trialist shows the day of the trial and warns when a decision is due. Decisions are **Sign as player** (moves them to Players with all their reports), **Extend trial** or **Not selected**.
- **Trial dates:** every trialist's profile shows the trial period (start, end, length, a progress bar, any extensions) and how it ended (signed or not selected, when and by whom).
- **Alerts:** the bell in the header shows new trialists, trials ending or waiting for a decision, new reports, budgets waiting for the director's review and the director's decisions. Home lists everything that needs action. Each alert has a **Share** button that opens WhatsApp with the message written, and **Send all to WhatsApp** sends a summary. Push notifications reach phones even when the app is closed, including iPhones with the app on the Home Screen (see SETUP-PUSH.md).
- **Budget review:** the admin sends a month's budget for review, and the club director approves it or asks for changes with a comment. If the budget is edited after approval, it shows "Changed after approval".
- **Reports:** use the Four Corner model (Technical/Tactical, Physical, Psychological, Social). Each corner gets a score from 1 to 5 and optional comments, and every report has a summary and an optional recommendation. Profiles show the average for each corner. Reports can be trial reports or progress reports, and each shows who wrote it.
- **Finances:** monthly budget breakdowns, money received, spending with optional notes, and monthly or yearly reports with charts. Print/PDF and CSV export are included. A search box finds any budget item, note or month, and a month picker jumps straight to any month. Budgets are imported from a private file (`sumagna-budgets-2026.json`), which you keep out of this folder.
- **Sign-in:** staff sign in with a **username and 6-digit PIN** that the admin creates under **More → Staff & roles**, which is also where the admin resets PINs and removes access. The owner signs in with email.
- **More:** your account, staff and roles (admin), notifications, club name and logo, spending categories, backup.

## Getting it running
1. **Put it online.** Drag this folder onto https://app.netlify.com/drop (free) to get a link.
2. **Connect the shared database.** Follow **SETUP-SUPABASE.md** (about 10 minutes, free). Until you do, the app works on one device only.
3. **Switch on push notifications.** Follow **SETUP-PUSH.md** (about 20 minutes, free).
4. **Install on each phone or laptop.** Open the link and add it to the home screen:
   - iPhone: Safari → Share → *Add to Home Screen*
   - Android: Chrome → ⋮ → *Install app*
   - Laptop: Chrome or Edge → install icon in the address bar

## Updating the app later
After changing any file, open `sw.js` and raise the number in the `CACHE = 'sumagna-app-v…'` line by one (whatever it is now, e.g. `v11` → `v12`), then upload the folder again. Phones pick up the new version the next time they open the app with internet.

## Files
| File | Purpose |
|---|---|
| `index.html`, `styles.css` | The page and its look |
| `config.js` | Shared database connection (fill in from SETUP-SUPABASE.md) |
| `core.js` | Offline storage, sync, sign-in and roles |
| `people.js` | Players, Scouting, Four Corner reports |
| `finance.js` | Budgets, spending, finance reports |
| `notify.js` | Alerts, phone notifications and WhatsApp sharing |
| `app.js` | Home, More, navigation and start-up |
| `club.js` | Sumagna name, logo and spending categories (public: no amounts) |
| `supabase-setup.sql` | Database tables and permission rules |
| `supabase/functions/staff/index.ts` | Server function that creates staff accounts and resets PINs (pasted into Supabase) |
| `supabase/functions/notify/index.ts` | Server function that sends push notifications (pasted into Supabase) |
| `SETUP-PUSH.md` | How to switch on push notifications |
| `vendor/supabase.js` | Supabase client library (v2.119.2), stored locally so the app works offline |
| `fonts/` | Inter font (free, Open Font License), stored locally |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and installable app icon |

## December 2026 update (app version 16)

- **Player gallery**: add pictures on a player's profile. Small previews are kept on each phone; full pictures are stored in Supabase Storage (bucket `gallery`, private).
- **Delete a budget**: Finances → Budget → Delete budget (budget only, or budget plus that month's spending).
- **Coach reports**: Reports tab. Match (with formation pitch from 4v4 to 11v11 and bench), training, training programme and end of term / season / year reports. Coaches send them; the admin and club director read them, mark them read or send them back. The admin or club director can change the questions (Reports → Templates).

- **Sharing**: WhatsApp messages include an "In the app:" line; links opened in a phone browser show how to open the app instead.
- **iPhone dropdowns**: on iPhones every dropdown opens the app's own list.

To install: run `supabase-update-dec.sql` once in Supabase → SQL Editor, replace the `notify` Edge Function code with `supabase/functions/notify/index.ts`, then upload the app folder.
