# Our Trade Link on GitHub

- **Repository:** https://github.com/Pulok1141/our-trade-link (public)
- **Live websites (same account and data on all):**
  - https://our-trade-link.vercel.app/ (main)
  - https://our-trade-link.onrender.com/ (Render)
  - https://pulok1141.github.io/our-trade-link/ (GitHub Pages)
  - https://ourtradelink.vercel.app/ (second copy)
- **Contributor:** Mahmudul Hasan Pulok (Pulok1141) only

This folder is already connected to the repository. Every commit made here uses your name and your GitHub address `126690365+Pulok1141@users.noreply.github.com`, which links each commit to your account while keeping your Gmail private (your GitHub account is set to keep emails private). Your shop data (`data/`) is never uploaded: `.gitignore` blocks it.

---

## Upload a change

After changing something in the project, open **PowerShell** and run these four commands, one at a time:

```powershell
cd D:\Cement_Shop_Project_Web
```

```powershell
git add .
```

```powershell
git commit -m "Short description of what changed"
```

```powershell
git push
```

GitHub then runs all the tests automatically (repository → **Actions** tab). If they pass, the website is updated within about a minute. If a test fails, the website keeps the previous version and the Actions tab shows what failed.

## Check that you are the only contributor

Only your name and GitHub address should appear in this list:

```powershell
git log --format="%an <%ae>"
```

On GitHub: repository → **Insights → Contributors** shows only you.

## Get the project on another computer

```powershell
git clone https://github.com/Pulok1141/our-trade-link.git
```

Then, in the new folder, set your name and GitHub address once:

```powershell
git config user.name "Mahmudul Hasan Pulok"
```

```powershell
git config user.email "126690365+Pulok1141@users.noreply.github.com"
```

Start the shop server with `npm start`. The new computer starts with empty shop data unless you copy the `data` folder or restore a backup.

---

## Keep these rules

- **Never upload the `data` folder.** It contains your customers, sales, dues and the admin password hashes. Do not force it with `git add -f`.
- Back up shop data separately (Settings → **Download backup**, or copy the `data` folder to a pen drive).
- Do not add `Co-authored-by` lines to commit messages, so you stay the only contributor.
- Keep the email above (or another email verified on your GitHub account). Your account blocks pushes that would expose a private email, and commits with an unknown email are not counted as yours.
