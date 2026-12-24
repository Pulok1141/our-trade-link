# Our Trade Link (OTL): Cement & Building Materials Shop Manager

A live, multi-device shop manager for a cement and building materials shop. It works **online and offline**, in **English and বাংলা**, in **dark and light** mode, and installs like an app.

**Developer:** Mahmudul Hasan Pulok · mahmudulhasanpulok33@gmail.com · **Helpline:** 01642351582

**Live websites (free, open from anywhere, one account on all of them):**
- https://our-trade-link.vercel.app/ (Vercel, main address, holds the online database)
- https://pulok1141.github.io/our-trade-link/ (GitHub Pages)
- https://ourtradelink.vercel.app/ (Vercel, second copy)
- https://our-trade-link.onrender.com/ (Render)

- **Products:** Cement (Bag/Bags), Bricks (Pieces), Sand (Bag/Bags), Concrete (Bag/Bags), Red Sand (Bag/Bags), Rod (Kg, decimals allowed such as 250.5 kg). You can add more products with their own units.
- **Money:** Taka (৳), shown with Bangladeshi grouping (৳ 1,25,000).
- **Live numbers:** cement stock, total sales, total purchases, cash in hand, dues from customers, dues to suppliers, today's sales, stock value, every transaction.
- **Customers:** name, address, mobile number, total bill, total paid, current due or advance, full ledger with running balance, printable statement.
- **Due List:** every customer (or supplier) who owes money, how much, which bills are unpaid and for how long.
- **Invoices:** print, or download as **PDF** or **image (PNG)** to send on WhatsApp or email.
- **Dates:** today's date is filled in automatically; change it any time (calendar, or the **Today** / **Yesterday** buttons).
- **Admin accounts:** sign up with a **Gmail address or mobile number**, sign in, log out. Every entry records which account made it.
- **Search** any customer by name or phone from the top bar (press `/`).
- **Smart Assistant (AI):** ask about the shop in English or বাংলা, enter a sale by typing or speaking one sentence, read a supplier's bill, get advice for the shop, and have reminder messages written. All of it is free and works offline (section 8).
- **Profit & Reports:** profit by day, product and customer, what to buy next, daily cash closing, unusual entries, Excel (.xlsx) export.
- **Mobile banking:** bKash, Nagad, Rocket and Upay, with your own numbers, transaction IDs, a check for payments entered twice, and entry from the payment SMS.
- **Deliveries, credit limits, due reminders, small (thermal) receipts, barcode labels and scanning.**
- **Safety:** an account QR code for your other devices, "Forgot password?" with a code sent to your Gmail, and the account password before everything can be erased.
- **Everything is editable:** every amount, quantity, rate, price, unit, customer and supplier. Stock and dues are recalculated from the transactions every time, so they never drift.

---

## 1. Start the shop server

> **The website only opens while the shop server is running.** If the browser says
> *"localhost refused to connect"* / *"can't reach this page"*, the server is not running. Start it as shown below, then refresh the page.

**Easiest:** double-click **Our Trade Link** on the Desktop (or `Start Our Trade Link.bat` in this folder). A black server window opens and the app opens in your browser.

**From a terminal** (same thing):

```powershell
cd D:\Cement_Shop_Project_Web
npm start
```

You need **Node.js 18 or newer** (this PC has Node 22). There is nothing else to install: the server has no dependencies. Starting it a second time is safe: it notices the server is already running and just opens the browser.

The server window prints something like:

```
  Local:    http://localhost:3000
  Network:  http://192.168.0.105:3000   (open on phone / other PC in the same Wi-Fi)
  Data:     D:\Cement_Shop_Project_Web\data\db.json
```

- Open **http://localhost:3000** on the shop PC.
- Open the **Network** address on phones or other PCs connected to the same Wi-Fi. Every device sees the same live data. A sale made on one phone appears on the others within about a second.
- **Keep this window open while the shop is working** (you can minimise it). Closing it, or pressing `Ctrl+C`, stops the server; data is saved first. After restarting the PC, start it again with the Desktop icon.

Options (all optional):

| What | How |
|---|---|
| Different port | `node server.js --port=8080` or set `PORT=8080` |
| Listen only on this PC | `node server.js --host=127.0.0.1` |
| Keep data somewhere else | `node server.js --data=E:\OTL-data` or set `OTL_DATA_DIR` |
| Extra access key for the whole shop | set `OTL_KEY=your-secret` before starting, then enter the same key on each device |

### Use it with no server at all

Double-click `public\index.html`. The app runs fully in the browser and saves to that browser's storage. Accounts are kept on that browser only, and sync between devices is off in this mode.

### Online versions (Vercel, GitHub Pages and Render)

The same app is live, free, at four addresses:

| Address | Host | Updates |
|---|---|---|
| **https://our-trade-link.vercel.app/** | Vercel, your account (project `our-trade-link`, linked to this GitHub repository). **Holds the online database.** | automatically: Vercel builds every change pushed to GitHub |
| **https://pulok1141.github.io/our-trade-link/** | GitHub Pages | automatically, after GitHub runs all tests (publishes only if they pass) |
| **https://ourtradelink.vercel.app/** | Vercel, second account (project `our-trade-link`) | at the same time, if the `VERCEL_TOKEN` secret of that account is set (see below) |
| **https://our-trade-link.onrender.com/** | Render, your account (free static site, set up by `render.yaml`) | automatically, after all tests on GitHub have passed |

- All of them work on any phone or computer with a browser, install as an app (HTTPS, so phones can install it fully), and keep working with no internet once opened.
- **Online accounts: one account on every device.** All these addresses use the same online database (behind https://our-trade-link.vercel.app). Sign in with your Gmail or mobile number on any phone or computer, at any of them, and you see the same shop data. Changes from other devices arrive within about 30 seconds. For daily work, install the app from **https://our-trade-link.vercel.app/**.
- **Works offline too.** Every signed-in device also keeps the whole shop on the device. Without internet you can still sign in (on a device used before) and keep selling; the changes go online by themselves when the internet returns.
- Until the online database is connected (see *Online database* below), the websites keep working in device-only mode as before.

#### Online accounts, staff and safety

- **Create account** makes a **new shop** with you as the **owner**. Do this once, on any device; then just **Sign in** on your other devices.
- **Staff** do not create accounts. The owner adds them in **Admin Accounts → Add a staff account** (name, Gmail or mobile, password). They sign in on any device and work in the same shop. If a phone is lost or someone leaves, **Turn off** signs that account out of every device at once; **Reset password** gives a temporary password.
- **Every shop is private**: one shop's accounts can never see another shop's data. Passwords are stored only as salted scrypt hashes; sign-ins use random keys that are stored only as hashes and last 120 days. After 5 wrong passwords an account waits 15 minutes, and repeated attempts from one network are slowed down.
- **Your data is kept in several places**: the online database, every signed-in device, and a **nightly online backup** (the last 7 days, then weekly and monthly copies). The owner can download any of them in **Settings → Nightly online backups**, plus **Download the online copy now** at any time. **Settings → Download backup** still saves a file on the device.
- **Data from device-only mode is not lost.** The first time you sign in online on a device that was used in device-only mode, the app offers to create your online account with the same details and then to **add this device's earlier data** to your online shop. (You can also do it later in **Settings**.)

- **Connect another device with the QR code.** Account menu → **My QR code** (or **Admin Accounts**). Scan it with the other phone's camera: the website opens with the account filled in. **The password is never in the code** and must still be typed.
- **Profile picture.** On **Admin Accounts**, press your picture (or your initials), choose a photo, move and zoom it, **Save**. It is made small on the device and appears on your other devices.
- **Forgot password?** On the sign-in page press **Forgot password?**, enter the Gmail or mobile number you sign in with, then type the 6-digit code from the mail and a new password. A code works once, for 10 minutes, and for 5 tries. All other devices are signed out. This needs the one-time Gmail setup below.
- **Every account can get a code.** An account made with a Gmail gets it there. An account with a **mobile number** has a **Gmail for password codes**: new shops give it when they sign up; accounts made earlier, and staff, are asked for it after signing in (or press **Add Gmail** on **Admin Accounts**). It can only be set with the account password, and others in the shop see only whether there is one. For staff the owner can also still give a new password on **Admin Accounts**.
- **Nobody can wipe the shop without the password.** **Erase all data** and **Restore from backup** ask for the account password first, and online only the owner can do them. The server checks it too: if more than 30 entries are deleted within an hour without the password, it puts them back and asks. Before an erase a copy is kept (**Before erasing**, in the online backups), a backup file is saved on the device, and there is an **Undo** button. Editing and deleting single entries works as always.

#### Gmail codes for "Forgot password?" (one-time setup, free)

The codes are sent from your own Gmail. You set up **one** sending Gmail, and it sends the codes for **every** account of every shop. Until this is set up, the app says that codes are not switched on yet; everything else works.

1. The Gmail account that will send the codes needs **2-Step Verification** (Google Account → Security).
2. Open https://myaccount.google.com/apppasswords, type a name such as `Our Trade Link`, press **Create**, and copy the 16 letters. This is an *app password*: it is not your normal Gmail password, and you can delete it at any time.
3. In Vercel open the project **our-trade-link** → **Settings → Environment Variables** and add two settings for **Production**, both marked **Sensitive**:
   - `OTL_MAIL_USER` = that Gmail address
   - `OTL_MAIL_PASSWORD` = the 16 letters
4. **Deployments** → the newest one → **⋯** → **Redeploy**. Then try **Forgot password?** with your own account.

Never write the app password in the code, in a chat or on GitHub.

#### Online database (one-time setup, free)

The online API is `api/cloud.js`, a Vercel Function. It saves data in an **Upstash Redis** database (free plan: 250 MB and 500,000 commands a month, enough for a shop with several devices).

**Done on 20 December 2026:** the database `our-trade-link-db` (Upstash for Redis, Free plan, Singapore `sin1`, eviction off so nothing is ever thrown away) is in your Vercel account and connected to the **our-trade-link** project (Production and Preview). https://our-trade-link.vercel.app/api/health shows `"ready":true`. Vercel added the database address and key (`KV_REST_API_URL`, `KV_REST_API_TOKEN`) to the project by itself; they are not in this repository. **Open in Upstash** on the database page shows its usage.

To set it up again somewhere else: in the Vercel project open **Storage → Create Database → Upstash for Redis → Free**, region **Singapore**, connect it to the project, then publish again.

Optional settings in Vercel (**Settings → Environment Variables**): `CRON_SECRET` (Vercel sends it with the nightly backup call, so nobody else can start it) and `OTL_ALLOWED_ORIGINS` (extra website addresses allowed to use the API, separated by commas).

Vercel's free Hobby plan is meant for personal, non-commercial use. If Vercel ever asks, move the project to the Pro plan; nothing in the app changes.

**Try the online version on your own computer** (pretend database in memory, nothing is sent anywhere): `npm run cloud-dev`, then open http://localhost:4100 (like the Vercel address) and http://localhost:4101 (like the GitHub address).

#### How the websites are built

Both websites are made by `npm run build` (`tools/build-static.js`): it copies `public/` to `dist/`, tells the page where the online database is (`cloud` when Vercel builds it, `--api=https://our-trade-link.vercel.app/` for GitHub Pages, and the `OTL_API` setting in the second Vercel project; device-only by default) and stamps the release on the app files so a browser never mixes old and new files. Your own `public/` folder is not changed. `vercel.json` tells Vercel to run that build, sends `/api/...` to the online API (region Singapore) and runs the nightly backup; `.vercelignore` keeps the shop computer's data and accounts from ever being sent to Vercel.

**Automatic updates of the second Vercel copy (ourtradelink.vercel.app, optional).** The main address updates by itself. The second copy is in a different Vercel account that is not linked to GitHub, so GitHub needs a key of **that** account to publish each new version (`tools/deploy-vercel.js` does this):

1. On vercel.com, open **Account Settings → Tokens** (https://vercel.com/account/settings/tokens). Create a token named `our-trade-link GitHub`, with **Scope** set to your Vercel team and an expiration you choose. Copy it (Vercel shows it only once).
2. On GitHub, open this repository's **Settings → Secrets and variables → Actions → New repository secret** (https://github.com/Pulok1141/our-trade-link/settings/secrets/actions/new). Name: `VERCEL_TOKEN`, Secret: paste the token, then **Add secret**.

GitHub keeps the secret encrypted and hides it in every log; only this workflow can use it. Until it is added, the Vercel step just leaves a note and GitHub Pages still updates. When the token expires, the Vercel step fails (GitHub emails you); make a new token and replace the secret.

**Publishing on Vercel by hand** (if ever needed), from the project folder on a computer with Node.js (sign in to your Vercel account when asked):

```
npx vercel login
npx vercel link --project our-trade-link
npx vercel deploy --prod
```

---

## 2. Admin accounts: sign up, sign in, log out

The first time the app opens, it asks you to **create the owner account** (the main admin). Do this yourself right away on the shop PC.

- **Sign up with Gmail or a mobile number.** Choose *Gmail* or *Mobile number*, enter your name and a password (at least 6 characters). Mobile numbers can be typed any way, such as `01712-345678`, `+8801712345678` or Bangla digits. They are all saved as `01712345678`.
- **Adding staff:** a staff member opens **Create account** on the front page and enters their name, their own Gmail or mobile number and a password. **No code is needed.** Every account after the owner's is an admin. The owner sees every account on **Admin Accounts** and can turn off any account they do not recognise.
- **Sign in** with the same Gmail or mobile number and password. After 5 wrong passwords, sign-in waits a little before the next try.
- **Log out:** account button (top right) → **Log out**. **All shop data stays saved.** When you sign in again, everything is exactly as you left it.
- **Offline sign-in:** an account that has signed in on a device before can sign in there even when the shop computer is off. Entries are saved on the device; when the connection is back, the top bar shows **Sign in again to sync**: tap it and enter your password, and the changes upload.
- **What is recorded:** for each account, when it signed up, every sign-in (time, browser, device), how many entries it made, and its sales total. Every sale, purchase, payment and stock change stores which account created, edited or deleted it. See it all on **Admin Accounts**.
- **Owner tools (Admin Accounts):** turn an account off or on, reset a staff password (gives a temporary password). Everyone can change their own password from the account menu.
- **Passwords are never stored as text.** The server keeps only a salted scrypt hash in `data\accounts.json`, separate from the shop data.

**Owner forgot the password?** Online: use **Forgot password?** on the sign-in page (section 1). For the shop computer's own accounts: on the shop PC, open a terminal in this folder and run:

```powershell
node tools/reset-password.js 01712345678
```

(use the owner's Gmail or mobile number). It prints a temporary password. Sign in with it, then change it from the account menu.

**Note about Gmail:** accounts use the Gmail address as a sign-in name with a password that belongs to this app. The app does not open Google's own sign-in page, because that needs a Google Cloud project and a public HTTPS website.

---

## 3. Install it like an app

The front page (sign-in screen) has an **Install app** button at the top, so you can install before signing in. It is also on the top bar, the Help page and Settings.

- **Computer (Edge or Chrome):** click **Install app**, then **Install** in the browser's box. It opens in its own window with the OTL icon.
- **Android (Chrome):** tap **Install app**, or menu ⋮ → **Install app** / **Add to Home screen**.
- **iPhone / iPad (Safari):** Share → **Add to Home Screen** → Add. (On iPhone the installed app keeps its own data, separate from Safari.)

If the browser cannot install directly, the button shows the steps for that device. Once installed the button disappears inside the app.

**The installed app works fully offline:** sign up, sign in, sales, purchases, payments, dues, invoices (PDF and image), backup and restore. On a computer or Android phone it uses the same accounts and data as the website in that browser. The first time, open the page once with internet so it can save itself; after that the front page shows **Ready to work offline**.

On phones that open the shop computer through a plain `http://192.168.x.x` address, browsers only allow a home-screen shortcut, not a full offline install; the page still saves every entry on the phone while offline. A full install on phones needs the site served over HTTPS.

---

## 4. How online / offline works

The app keeps a full copy of the data **on every device** (IndexedDB). Every save happens on the device first, then syncs to the server.

| Status pill | Meaning |
|---|---|
| 🟢 **Online · Synced** | Connected; everything is on the server |
| 🟠 **Offline · Saved on device · 2 pending** | Server or internet is unreachable. Keep working: the 2 changes upload automatically when the connection returns |
| **Sign in again to sync** | You signed in while offline; tap it and enter your password to upload |
| **Offline mode · Saved on device** | Opened without a server (file mode) |

- If two devices edit the **same** record while offline, the most recent edit wins. Different records never conflict.
- Deleting is a soft delete, so it syncs to other devices too, and every delete shows an **Undo** button.

---

## 5. Your data and backups

- All shop data: `data\db.json`. Accounts and sign-in history: `data\accounts.json`. Both are created on first start.
- Before every write, the previous copy is kept as `data\db.json.bak`.
- A daily snapshot goes to `data\backups\db-YYYY-MM-DD.json` (the last 30 days are kept).
- **Settings → Download backup** saves a full `.json` backup from any device. **Restore from backup** loads one back. Copy a backup to a pen drive or Google Drive regularly.
- **Settings → Erase all data** wipes everything and asks for your account password first. A copy is kept before it (`data\backups\before-erase-….json` on the shop computer, **Before erasing** in the online backups).
- **Room for years:** the free online database holds 256 MB, roughly 299,000 entries for one shop. Old backups are compressed. **Settings** shows how much is used.
- The `data` folder is private shop information. It is listed in `.gitignore` so it is never uploaded to GitHub.

---

## 6. Daily use (staff guide)

| Task | Where |
|---|---|
| Sell | **New Sale** → type the customer name (pick an existing one or a new one is created) → tap product chips (Cement, Bricks, Sand, Concrete, Red Sand, Rod) → quantity and rate → discount / transport → **Received now** → **Save** or **Save & Print** |
| Send the invoice | Open the invoice → **Download PDF** or **Download image** → share it on WhatsApp / email, or **Print** |
| Buy from supplier | **New Purchase**: same form; the supplier's due goes up and stock goes up |
| Who owes money | **Due List**: total due, overdue, oldest bill, how old each due is (0–30, 31–60, 61–90, 90+ days). Tap a row to see the unpaid bills, then **Receive payment**, call, print a statement or export CSV. Switch to **Supplier dues** to see what the shop owes |
| Customer pays old due | **Due List** (money button) or search the customer → **Receive payment** |
| Pay a supplier | **Due List → Supplier dues**, or **Suppliers** → supplier → **Pay supplier** |
| Damaged / found stock | **Live Stock** → **Adjust stock** (Add + or Remove −, with a reason) |
| Change prices or units, add products | **Products & Prices** |
| Correct a mistake | Open the invoice → **Edit** (stock and dues update) or **Delete** (with Undo) |
| See everything | **Transactions**: filter by type or date, search, export to CSV (opens in Excel) |
| Ask, speak or photograph instead of typing | **Smart Assistant** |
| Profit, what to buy, close the day, find mistakes | **Profit & Reports** |
| Track deliveries, print a delivery slip | **Deliveries** |
| Remind customers about dues (WhatsApp, SMS) | **Due Reminders** |
| Collect by bKash, Nagad, Rocket or Upay | **Receive payment** → the method. Save your numbers once in **Settings → Mobile banking numbers** |
| Use a payment SMS | **Due Reminders → Add from payment SMS**: paste it; amount, number and transaction ID are filled in |
| Limit how much a customer may owe | Customer → **Edit** → **Credit limit**; the sale form warns above it |
| Small receipt | Open the invoice → **Small receipt** (58 mm or 80 mm printer) |
| Barcodes | **Products & Prices** → code and labels; **Scan** in the sale form (camera, or a USB / Bluetooth reader) |
| Staff accounts, sign-in history, QR codes, pictures | **Admin Accounts** |
| Help | **Help & Helpline**: call 01642351582, install steps, quick guide |

Payments are counted against the **oldest unpaid bills first**, which is how the Due List knows how old each due is.

Keyboard shortcuts in the sale and purchase forms: `Enter` moves to the next box, `Ctrl+S` saves. Press `/` anywhere to search customers. Numbers can be typed with English or Bangla digits (৫ = 5).

The form remembers an unfinished sale as a draft if you leave the page.

---

## 7. Training / demo data

**Settings → Load demo data** (or the button on the empty dashboard) fills the shop with 6 customers, 4 suppliers, 14 sales, 5 purchases and 3 payments, so staff can practise every screen safely. **Settings → Remove demo data** deletes only those demo records; your real entries stay.

With the demo loaded, the dashboard must show exactly:

| | |
|---|---|
| Cement stock | 375 bags |
| Rod stock | 849.50 kg |
| Total sales | ৳ 4,13,849 (14 invoices) |
| Total purchases | ৳ 8,20,500 (5 purchases) |
| Cash in hand | ৳ 31,300 (received ৳ 3,31,300 − paid ৳ 3,00,000) |
| Customer dues | ৳ 85,049 |
| Supplier dues | ৳ 5,20,500 |
| Stock value | ৳ 4,44,434 |

These figures are checked by the automated tests.

---

## 8. Smart Assistant (free)

**Every helper is free, works offline and needs no account or key.** They run inside the app, on your device, from your own figures:

| Helper | What it does |
|---|---|
| Questions | Sales, profit, dues, stock, prices, cash, what to buy, unusual entries. Dates work too: *"sales in November"*, *"last 15 days"* |
| Advice for the shop | The most important things to do now, each with its reason: products that ran out, dues to collect, prices below cost, payments to plan |
| Sentence to entry | *"sold 20 bags cement to Karim at 520, received 5000"* fills in the sale. You check it and press **Save** |
| Supplier's bill | Take a photo, copy its writing with the phone (press and hold on the text, or Google Lens), paste it, and the purchase is filled in. Lines where quantity × rate does not match the amount are marked |
| Reminders | The due message in several polite wordings, in Bangla and English |

A product with nothing in stock is always shown as **Out of stock** and as something to buy, whether it was sold before or not.

**Optional extra: a free online AI.** It answers freer questions and reads a bill straight from its photo. The website's owner makes a free key at Groq (console.groq.com) and adds it in Vercel as `GROQ_API_KEY`; the shop's owner then turns it on in **Settings → AI helpers**.

- Off until the shop's owner turns it on, because the question then leaves the device. The app says exactly what is sent.
- Limits: 8 questions a minute per person, 40 a day per shop, 95 a day for the whole website. If it does not answer, the built-in helper does the job.
- It never saves anything by itself.
- The paid Vercel AI Gateway is not used. It stays shut unless the website's owner sets `OTL_AI_PAID=1` on purpose.

**About mobile banking:** the app shows your own bKash / Nagad / Rocket / Upay number and the exact steps, and records the payment with its transaction ID. The money goes straight to your wallet. Payments that confirm themselves automatically need a **merchant account** with each company; the app has no access to your wallets.

---

## 9. Tests

```powershell
npm test
```

108 automated tests cover:

- **Calculations** (`tests/calc.test.js`): stock per product (including Rod in kg with decimals), weighted average cost, every invoice total, discounts and transport, customer and supplier dues and advances, due ageing (oldest bills paid first), ledgers with running balance, dashboard totals, daily chart, search ranking, invoice numbering, validation, Gmail / mobile number clean-up, Bangla-digit input, money rounding (all money is computed in whole paisa, so ৳ totals never drift).
- **Accounts** (`tests/auth.test.js`): owner sign-up, staff sign-up with no code, sign-in by Gmail or mobile, wrong password and lock-out, log out, sessions, turning accounts off, password reset and change, every entry stamped with its account.
- **Password hashing on the device** (`tests/auth-crypto.test.js`): the browser's offline sign-in check gives exactly the same result as Node's crypto.
- **Invoice PDF** (`tests/pdf.test.js`): the downloaded PDF file is valid.
- **Server and sync** (`tests/server.test.js`): sign-in required, sync push and pull, last-write-wins, rejected bad records, persistence and backups, database reset recovery, access key, live push events, path-traversal protection.
- **Translation** (`tests/i18n.test.js`): every English text has a Bangla translation, and every word used in the app exists in both languages.
- **Website build** (`tests/build-static.test.js`): the online copy is in device-only mode, every app file carries the release stamp, all other files are copied unchanged, and your own `public/` folder is never touched.
- **Online accounts and sync** (`tests/cloud.test.js`, with a pretend database): a new account makes a private shop; sign-in from several devices; newest change wins; quiet checks cost one database command; one shop can never read or write another; staff added, turned off (signed out everywhere) and reset by the owner only; password change ends other sign-ins; wrong-password lockout and slowing repeated attempts; large shops sent in pages with Bangla text intact; bad input refused; only the two websites may call it; nightly backups kept 7 days.
- **Password safety** (`tests/recover.test.js`): "Forgot password?" codes (right, wrong, late, used twice, too many), the mail sender, the password before everything is erased, and mass deletes put back by the server.
- **Reports, assistant, payments, codes and Excel** (`tests/insights.test.js`): profit, restocking (every product at zero), advice for the shop, questions with dates, bills read from text, cash closing, unusual entries, payment SMS, QR codes and barcodes, .xlsx files.
- **Online AI rules** (`tests/cloud.test.js`): off until the owner turns it on, limits, the next model taking over, and nothing asked at all without the owner's own key.
- **All scripts parse** (`tests/syntax.test.js`): a typo in any app or API file fails the tests before it can be published.
- **Vercel publishing** (`tests/deploy-vercel.test.js`): with no key it changes nothing; it publishes the exact commit from this repository, waits for the build and checks the live site; build failures, a missing project or a refused key are reported, and the key never appears in an address or a message.

---

## Project layout

```
Start Our Trade Link.bat   double-click launcher (starts the server, opens the browser)
server.js                  sync server + static files (no dependencies)
lib/accounts.js            admin accounts: sign-up, sign-in, sessions, sign-in history
tools/reset-password.js    owner password recovery (run on the shop PC)
tools/make-icons.js        regenerates the app icons and otl.ico (npm run icons)
tools/build-static.js      makes the website copy in dist/ for GitHub Pages and Vercel (npm run build)
tools/cloud-dev.js         the online version on this computer with a pretend database (npm run cloud-dev)
tools/csp.js               page rule: only the app's own files may run, data goes only to its own server
api/cloud.js               the online API on Vercel (accounts, sync, backups, AI, Gmail codes), using api/_lib/*
tools/deploy-vercel.js     publishes each new version on Vercel (run by GitHub after the tests pass)
public/index.html          app shell
public/js/calc.js          calculation engine (stock, dues, ageing, totals): pure, tested
public/js/db.js            offline storage (IndexedDB) + two-way sync
public/js/auth.js          sign-in on the device (online and offline)
public/js/i18n.js          English / বাংলা dictionary
public/js/ui.js            formatting, icons, logo, dialogs, print
public/js/invoice-export.js  invoice PDF / PNG download
public/js/insights.js      profit, restocking, closing, unusual entries, offline assistant: pure, tested
public/js/                 assistant, reports, ops (deliveries), pay, connect (QR), profile, history: the newer pages
public/js/xlsx.js, codes.js  Excel files, QR codes and barcodes (no outside library)
public/js/motion.js        smooth animations (off when the device asks for less motion)
public/js/app.js           the main screens
public/css/styles.css      red / white / black theme, dark + light, mobile, print
public/sw.js               service worker (offline app)
tests/                     automated tests (npm test)
GITHUB_GUIDE.md            how to upload this project to your own GitHub repository
.github/workflows/pages.yml  runs the tests, then publishes the website to GitHub Pages and Vercel
vercel.json                Vercel settings (build, /api/ route, Singapore region, nightly backup)
.vercelignore              files never sent to Vercel (shop data, accounts)
data/                      your shop data and accounts (created on first start, never uploaded)
```

---

# বাংলা: সংক্ষিপ্ত নির্দেশিকা

**ডেভেলপার:** Mahmudul Hasan Pulok · mahmudulhasanpulok33@gmail.com · **হেল্পলাইন:** ০১৬৪২৩৫১৫৮২

**চালু করা:** ডেস্কটপের **Our Trade Link** আইকনে ডাবল-ক্লিক করুন। একটি কালো সার্ভার উইন্ডো খুলবে এবং ব্রাউজারে অ্যাপটি খুলে যাবে (ঠিকানা **http://localhost:3000**)। দোকান চলাকালীন কালো উইন্ডোটি বন্ধ করবেন না (ছোট করে রাখতে পারেন)। ব্রাউজারে *“localhost refused to connect”* দেখালে বুঝবেন সার্ভার চালু নেই: আইকনে ডাবল-ক্লিক করে আবার চালু করুন, তারপর পেজ রিফ্রেশ করুন। একই Wi-Fi-তে থাকা মোবাইলে স্ক্রিনে দেখানো **Network** ঠিকানাটি খুলুন। সব ডিভাইসে একই তথ্য সাথে সাথে দেখা যাবে।

**অ্যাকাউন্ট:** প্রথমবার খুললে **মালিকের অ্যাকাউন্ট** তৈরি করুন (জিমেইল বা মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে)। কর্মচারীরা প্রথম পাতার **অ্যাকাউন্ট খুলুন** থেকে নিজের নাম, জিমেইল/মোবাইল ও পাসওয়ার্ড দিয়ে অ্যাকাউন্ট খুলবেন, **কোনো কোড লাগবে না**। মালিক **অ্যাডমিন অ্যাকাউন্ট** পেজে সব অ্যাকাউন্ট দেখতে পান এবং অচেনা যেকোনো অ্যাকাউন্ট বন্ধ করতে পারেন। উপরের ডান কোণের অ্যাকাউন্ট বোতাম থেকে **লগ আউট** করুন। লগ আউট করলেও দোকানের সব তথ্য সংরক্ষিত থাকে; আবার সাইন ইন করলে সব আগের মতো পাবেন। কে কখন সাইন ইন করেছেন এবং কোন হিসাব কে লিখেছেন, সব **অ্যাডমিন অ্যাকাউন্ট** পেজে দেখা যায়। মালিক পাসওয়ার্ড ভুলে গেলে দোকানের কম্পিউটারে `node tools/reset-password.js <জিমেইল বা মোবাইল>` চালান।

**অনলাইন ওয়েবসাইট (বিনামূল্যে, যেকোনো জায়গা থেকে):** https://our-trade-link.vercel.app/ (মূল ঠিকানা), https://pulok1141.github.io/our-trade-link/ এবং https://ourtradelink.vercel.app/ — যেকোনো মোবাইল বা কম্পিউটারের ব্রাউজারে খোলা ও ইনস্টল করা যায়, ইন্টারনেট ছাড়াও চলে। তিনটি ঠিকানাই একই অনলাইন ডেটাবেস ব্যবহার করে: একবার **অ্যাকাউন্ট খুলুন** (আপনি দোকানের মালিক হবেন), তারপর যেকোনো ফোন বা কম্পিউটারে জিমেইল বা মোবাইল নম্বর দিয়ে **সাইন ইন** করলেই একই তথ্য দেখা যাবে। কর্মীদের অ্যাকাউন্ট মালিক **অ্যাডমিন অ্যাকাউন্ট → কর্মীর অ্যাকাউন্ট যোগ করুন** থেকে খোলেন। প্রতিটি ডিভাইসেও পুরো তথ্য থাকে, তাই ইন্টারনেট ছাড়াও কাজ চলে এবং ইন্টারনেট ফিরলে নিজে থেকেই অনলাইনে সংরক্ষিত হয়। প্রতি রাতে অনলাইনে একটি ব্যাকআপ তৈরি হয় এবং ৭ দিন রাখা হয়।

**নতুন সুবিধা:** **স্মার্ট সহকারী** (প্রশ্ন করুন, মুখে বলে বা এক লাইনে বিক্রি লিখুন, বিলের ছবি থেকে ক্রয় নিন), **লাভ ও রিপোর্ট** (লাভ, কী কিনতে হবে, দিনের হিসাব বন্ধ, Excel), **ডেলিভারি**, **বাকির তাগাদা**, বিকাশ/নগদ/রকেট/উপায়, ছোট রসিদ, বারকোড ও বাকির সীমা।

**অন্য ডিভাইসে যুক্ত করা:** অ্যাকাউন্ট মেনু থেকে নিজের **QR কোড** খুলুন। অন্য ফোনের ক্যামেরায় স্ক্যান করুন, তারপর পাসওয়ার্ড দিন। কোডে পাসওয়ার্ড থাকে না।

**পাসওয়ার্ড ভুলে গেলে:** সাইন-ইন পাতায় **পাসওয়ার্ড ভুলে গেছেন?** চাপুন, জিমেইল লিখুন, মেইলে পাওয়া ৬ সংখ্যার কোড ও নতুন পাসওয়ার্ড দিন। (আগে একবার Vercel-এ জিমেইলের "App password" বসাতে হবে; নিয়ম উপরে ইংরেজি অংশে আছে।)

**নিরাপত্তা:** সব ডেটা মোছা বা ব্যাকআপ থেকে ফেরানোর আগে অ্যাকাউন্টের পাসওয়ার্ড লাগে। পাসওয়ার্ড ছাড়া একসাথে অনেক এন্ট্রি মুছলে সার্ভার সেগুলো ফিরিয়ে আনে।

**ভাষা ও থিম:** উপরের 🌐 বোতামে English / বাংলা, ☀/🌙 বোতামে লাইট / ডার্ক মোড।

**অফলাইন:** ইন্টারনেট বা সার্ভার বন্ধ থাকলেও বিক্রি, ক্রয় ও জমা সব কাজ চলবে। তথ্য ডিভাইসে সংরক্ষিত থাকবে এবং সংযোগ ফিরলে নিজে থেকেই সার্ভারে চলে যাবে (“অপেক্ষমাণ” সংখ্যা দেখায়)।

**ইনস্টল:** প্রথম পাতার (সাইন-ইন পাতা) উপরে **অ্যাপ ইনস্টল করুন** বোতাম চাপুন, তারপর ব্রাউজারের বক্সে **Install** চাপুন (উপরের বার, সহায়তা পেজ ও সেটিংসেও আছে)। অ্যাপটি নিজের আইকনে খুলবে এবং ইন্টারনেট ছাড়াই সব কাজ চলবে: অ্যাকাউন্ট খোলা, সাইন ইন, বিক্রয়, ক্রয়, বাকি, চালান ও ব্যাকআপ। কম্পিউটার ও অ্যান্ড্রয়েডে ইনস্টল করা অ্যাপ ওই ব্রাউজারের ওয়েবসাইটের একই তথ্য ব্যবহার করে। প্রথমবার একবার ইন্টারনেটসহ পাতাটি খুলুন; তারপর প্রথম পাতায় **অফলাইনে কাজের জন্য প্রস্তুত** দেখাবে।

| কাজ | কোথায় |
|---|---|
| বিক্রি | **নতুন বিক্রয়** → গ্রাহকের নাম → পণ্য (সিমেন্ট, ইট, বালু, কংক্রিট, লাল বালু, রড) → পরিমাণ ও দর → এখন জমা → **সংরক্ষণ** |
| ইনভয়েস পাঠানো | ইনভয়েস খুলে **PDF ডাউনলোড** বা **ছবি ডাউনলোড**, অথবা **প্রিন্ট** |
| তারিখ | আজকের তারিখ নিজে থেকেই বসে; ক্যালেন্ডার বা **আজ** / **গতকাল** বোতামে বদলানো যায় |
| কার কাছে কত বাকি | **বাকির তালিকা**: মোট বাকি, কোন বিল কতদিন ধরে বাকি; সারিতে চাপলে বিস্তারিত, সেখান থেকেই টাকা জমা নিন |
| মাল কেনা | **নতুন ক্রয়** |
| পুরনো বাকি আদায় | **বাকির তালিকা** বা গ্রাহক খুঁজে **টাকা জমা নিন** |
| সরবরাহকারীকে টাকা দেওয়া | **সরবরাহকারী** → **টাকা পরিশোধ করুন** |
| নষ্ট / হারানো মাল | **লাইভ মজুদ** → **মজুদ সমন্বয়** |
| দাম বা একক পরিবর্তন | **পণ্য ও দর** |
| ভুল সংশোধন | ইনভয়েস খুলে **সম্পাদনা** বা **মুছুন** (ফিরিয়ে আনার সুযোগ আছে) |
| ব্যাকআপ | **সেটিংস → ব্যাকআপ ডাউনলোড** (নিয়মিত পেনড্রাইভে রাখুন) |
| প্রশিক্ষণ | **সেটিংস → ডেমো ডেটা লোড করুন**, অনুশীলন শেষে **ডেমো ডেটা মুছুন** |
| সহায়তা | **সহায়তা ও হেল্পলাইন**: ০১৬৪২৩৫১৫৮২ |

সংখ্যা বাংলা (৫) বা ইংরেজি (5) যেকোনোভাবে লেখা যায়। বিক্রি ফর্মে `Enter` চাপলে পরের ঘরে যায়, `Ctrl+S` চাপলে সংরক্ষণ হয়।

---

© 2026 Our Trade Link · Developed by **Mahmudul Hasan Pulok** (mahmudulhasanpulok33@gmail.com)
