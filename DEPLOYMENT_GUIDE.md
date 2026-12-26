# How to Publish Scholarship Finder Online & Appear on Google / Chrome

Follow this step-by-step guide to put **Scholarship Finder** live on the internet with a real `https://` URL and get it indexed on **Google Search**, **Bing**, **Edge**, and **Chrome**.

---

## Step 1: Upload the Project to GitHub (No Coding Tools Needed)

1. Extract `scholarship-finder-github.zip` to a folder on your laptop.
2. Create a free account (or sign in) at [github.com](https://github.com).
3. Click **`+` → New repository**.
   - Repository name: `scholarship-finder`
   - Visibility: **Public**
   - Click **Create repository**.
4. Click **uploading an existing file** on the empty repo page.
5. Drag and drop **all files & folders from inside `scholarship-finder/`** (`app.py`, `backend/`, `frontend/`, `render.yaml`, `Dockerfile`, `README.md`, `start.bat`, etc.) and click **Commit changes**.

> **Security check:** Never upload `.env` (API keys) or `backend/data/*.db` (runtime user DB). The included `.gitignore` and ZIP packager already exclude them.

---

## Step 2: Deploy Free Live Website on Render.com (Backend + Frontend Together)

This repository already includes `render.yaml`, `Dockerfile`, and `Procfile`, so deployment takes ~2 minutes:

1. Sign up free at [render.com](https://render.com) using **Continue with GitHub**.
2. Click **New + → Blueprint** (or **Web Service**).
3. Connect your `scholarship-finder` GitHub repository.
4. Confirm settings (auto-detected from `render.yaml`):
   - **Runtime:** Python 3
   - **Build Command:** *(leave empty — zero external packages needed!)*
   - **Start Command:** `HOST=0.0.0.0 python app.py`
5. *(Optional)* Under **Environment Variables**, add:
   - `GOOGLE_API_KEY` + `GOOGLE_CSE_ID` *(if you want official Google Custom Search JSON results inline inside the Web Search tab)*
   - `SERPAPI_KEY` *(optional alternative)*
6. Click **Deploy / Create Web Service**.
7. Wait ~1–2 minutes until status turns **Live**. You will get a real public HTTPS link like:
   `https://scholarship-finder-xxxx.onrender.com`

> **Production Note (Important!):** Free container tiers use ephemeral storage, so SQLite data (`users`, `student_profiles`, `bookmarks`, `active_visitors`) resets when Render redeploys. When your site grows, attach a **Render Persistent Disk** (`DB_PATH=/var/data/scholarship_finder.db`) or migrate `backend/db.py` to PostgreSQL.

---

## Step 3: Add a Custom Domain (Recommended for Google Ranking)

People find and trust `https://scholarshipfinder.in` or `https://scholarshipfinder.com` much more easily than `.onrender.com`:

1. Buy a domain from Cloudflare Registrar, Namecheap, GoDaddy, or Hostinger (typically ₹500–₹1,000/yr).
2. In Render → your service → **Settings → Custom Domains**, add your domain (`yourdomain.com` & `www.yourdomain.com`).
3. Add the **DNS records** Render shows (`A` record and `CNAME`) in your domain provider's DNS dashboard.
4. Wait 10–30 minutes for free automatic **SSL (HTTPS)** to turn green.

---

## Step 4: Make Your Site Appear on Google Search & Chrome

Search engines do not index a brand-new site automatically on day 1 — submit it explicitly:

1. **Update your sitemap & robots URL:**
   - Open `frontend/robots.txt` and `frontend/sitemap.xml`.
   - Replace `https://YOUR-DOMAIN.com` with your real live URL (e.g. `https://scholarship-finder-xxxx.onrender.com` or `https://yourdomain.com`).
   - Commit the change to GitHub (Render auto-redeploys).
2. **Submit to Google Search Console (Free):**
   - Go to [search.google.com/search-console](https://search.google.com/search-console).
   - Click **Add property** → choose **URL prefix** and paste your live `https://...` URL.
   - Verify ownership using the **HTML meta tag** (paste it inside `<head>` of `frontend/index.html`, redeploy, and click **Verify**).
   - In the left menu, click **Sitemaps** → enter `sitemap.xml` → click **Submit**.
   - Click **URL Inspection** → paste your homepage URL → click **Request Indexing**.
3. **Submit to Bing Webmaster Tools (Free — also covers Edge, Yahoo & DuckDuckGo):**
   - Go to [bing.com/webmasters](https://www.bing.com/webmasters).
   - Click **Import from Google Search Console** (takes 10 seconds!) and submit your sitemap.

---

## Step 5: Realistic Timeline & Tips to Rank Higher for "Scholarship Finder"

- **Appearing for your exact site name:** Usually **3–14 days** after submitting to Google Search Console.
- **Ranking higher for broad searches like `"scholarship finder"`:** Broad keywords are competitive. Improve rankings over time by:
  1. Adding a unique dedicated page/article per state & popular scheme (e.g., UP Scholarship 2026–27, MahaDBT guide, Reliance Scholarship eligibility).
  2. Keeping official dates updated every month (students search `"NSP last date 2026–27"`!).
  3. Sharing your live link on GitHub README, LinkedIn, college WhatsApp/Telegram groups, and educational forums (genuine backlinks tell Google your site is trustworthy).
  4. Checking **Google Search Console → Performance** monthly to see what queries bring students to your site.

---

## Pre-Launch Checklist

- [ ] Replaced `YOUR-DOMAIN.com` in `frontend/robots.txt` and `frontend/sitemap.xml`
- [ ] Tested live URL on mobile & desktop (`/` + `#browse` + `#portals` + `#discover` + `#dashboard`)
- [ ] Verified Sign Up, Sign In, Password Change, and Bookmark saving work on the live site
- [ ] Submitted `sitemap.xml` in Google Search Console & requested indexing
- [ ] Imported site into Bing Webmaster Tools
