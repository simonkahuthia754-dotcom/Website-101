# Lemi (Website-101)

Free, high-resolution photo downloads and a home for photographers. People upload their own work, credit themselves and share their camera settings, and the site also shows free photos from **Unsplash, Pexels and Pixabay**. It runs entirely on Cloudflare: **Workers** (code), **D1** (database), **Backblaze B2** (image storage), **Turnstile** (bot check) and **Rate Limiting**.

No build step and no frameworks: vanilla JS front end, a single Worker back end, and a test suite that runs the real Worker against a real SQLite database.

## Features

- Masonry gallery with infinite scroll, categories, Latest / Popular, and a cover photo from the image APIs
- Search across community uploads (titles, places, cameras, photographers, tags) and the three free APIs at once
- Long-press (or right-click) any photo for a download sheet with three sizes: Small, Medium, Original. Web picks download through a locked-down proxy so you get a real file
- Photo pages with an exposure-data strip (camera, lens, focal length, aperture, shutter, ISO), likes, downloads, share links and reports
- Uploads with drag & drop and a progress bar. The browser makes a 2048px preview and 640px thumbnail; blank camera fields are filled from the file's EXIF
- Accounts, profiles, settings (name, bio, password, delete account)
- Moderation queue for admins; three reports pull a photo back for review automatically
- Light and dark themes, phone-friendly, keyboard accessible

## Security

| Area | What's done |
|---|---|
| Passwords | PBKDF2-SHA256 at 100,000 iterations, 16-byte salt, optional server-side **pepper** (HMAC), constant-time compare, timing-equalised unknown-user path, weak-password list |
| Sessions | 256-bit random token in a `__Host-` cookie: `HttpOnly; Secure; SameSite=Strict`. Only its SHA-256 is stored. Password change signs out every other device. Daily cron purges expired sessions |
| Brute force | Cloudflare Rate Limiting on auth, writes, uploads and reads; account lockout after 8 failed logins; optional Turnstile on sign-up, sign-in and upload |
| CSRF | Every write needs a custom header **and** a same-origin `Origin` / `Sec-Fetch-Site`, on top of SameSite=Strict cookies |
| XSS | Strict CSP (`script-src 'self'`, no inline scripts, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`). The UI never uses `innerHTML`; all data goes in via `textContent`. External links are allow-listed |
| Input sanitizers | Unicode NFC normalisation; control, zero-width and bidi-override characters stripped; strict length/shape checks per field; category allow-list; tag cleaning; `LIKE` wildcards escaped; every query parameterised (no SQL string building with user data) |
| Uploads | File type decided by magic bytes, never by filename or browser MIME. Only JPEG, PNG and WebP; animated images, SVG and disguised files are rejected. Dimension and pixel caps. **EXIF, GPS, XMP, IPTC and PNG text chunks are stripped** before storage; only the rotation flag is kept |
| Serving media | Fixed `Content-Type`, `nosniff`, sandboxed CSP, safe `Content-Disposition` filenames. Pending or rejected photos return 404 to everyone except the owner and admins |
| Third-party data | API keys stay in Worker secrets and are never sent to browsers. Every provider URL is re-validated as https on that provider's own hosts; anything else is dropped |
| Headers | HSTS (2 years, preload), X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP, CORP |
| Errors | Generic messages to clients; details only in Cloudflare logs |

Run `npm test` to see it all exercised: 15 end-to-end tests covering XSS payloads, SQL-injection strings, CSRF, lockout, rate limits, disguised files, metadata stripping, permissions and provider URL sanitising.

## Deploy from your phone (GitHub Actions)

Every push to `main` runs the tests, applies database migrations and deploys. You only need the Cloudflare dashboard and GitHub settings.

1. **Database:** already created. The D1 database `lemi` exists and its ID is in `wrangler.jsonc`. The schema is applied.
2. **Image storage (Backblaze B2, 10 GB free):** create an account at backblaze.com, then **Buckets → Create a Bucket** (private). Note its **Endpoint** (like `s3.us-west-004.backblazeb2.com`). Then **Application Keys → Add a New Application Key**, limited to that bucket with read and write access. Copy the `keyID` and `applicationKey` (shown once).
3. **API token:** Cloudflare dashboard → **My Profile → API Tokens → Create Token → "Edit Cloudflare Workers"** template. Add the **D1: Edit** permission. Copy the token.
4. **GitHub secrets:** repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - `CLOUDFLARE_API_TOKEN`: the token from step 3
   - `CLOUDFLARE_ACCOUNT_ID`: shown on the right of the Cloudflare dashboard home page
   - `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET` (bucket name), `B2_ENDPOINT` (like `s3.us-west-004.backblazeb2.com`)
   - `PASSWORD_PEPPER`: any long random string (40+ characters). **Set it once and never change it**, or existing passwords stop working
   - Optional image APIs (each one you add switches on "Web picks"):
     - `UNSPLASH_ACCESS_KEY`: [unsplash.com/developers](https://unsplash.com/developers) → New Application → Access Key (demo limit is 50 requests/hour; responses are edge-cached for 30–60 min)
     - `PEXELS_API_KEY`: [pexels.com/api](https://www.pexels.com/api/)
     - `PIXABAY_API_KEY`: [pixabay.com/api/docs](https://pixabay.com/api/docs/)
5. **Deploy:** repo → **Actions → Test & deploy → Run workflow** (or push any commit). Your site appears at `https://lemi.<your-subdomain>.workers.dev`.
6. **Make yourself admin:** sign up on the site, then in Cloudflare → **D1 → lemi → Console** run:
   ```sql
   UPDATE users SET role='admin' WHERE username='your_username';
   ```

### Optional hardening

- **Turnstile:** Cloudflare → Turnstile → Add site. Put the *site key* in `TURNSTILE_SITE_KEY` in `wrangler.jsonc` and add the *secret key* as the GitHub secret `TURNSTILE_SECRET`.
- **Custom domain:** Workers → lemi → Settings → Domains & Routes. Then in that zone turn on *Always Use HTTPS*, *Bot Fight Mode*, the *WAF managed ruleset*, and submit the domain to [hstspreload.org](https://hstspreload.org).
- **Auto-approve uploads:** set `AUTO_APPROVE` to `"true"` in `wrangler.jsonc` (default: a moderator approves each photo).

## Host it yourself (Termux + nginx)

Instead of Cloudflare you can run Lemi on a phone. `server/node.js` runs the same Worker on Node (SQLite file for the database, a folder for photos) and nginx sits in front.

```bash
pkg install -y git && git clone https://github.com/simonkahuthia754-dotcom/Website-101 && cd Website-101
bash server/termux-setup.sh setup     # installs nodejs, nginx, cloudflared; makes your password pepper
bash server/termux-setup.sh start     # http://localhost:8080
bash server/termux-setup.sh tunnel    # free public HTTPS link for other people
```

Logins need HTTPS (secure cookies), so use `localhost` on the phone or the tunnel link; plain `http://192.168.x.x` will not hold a login. Data lives in `~/lemi-data`. Back it up and keep `~/.lemi.env` (the pepper) safe. Photo API keys: add `export UNSPLASH_ACCESS_KEY=...` lines to `~/.lemi.env`. **Make yourself admin** (new uploads wait for approval until you do): sign up on the site, then `bash server/termux-setup.sh admin yourusername`; approve photos from ☰ → Moderation. Or add `export AUTO_APPROVE=true` to `~/.lemi.env` to publish instantly. To keep photos in Backblaze instead of on the phone, add `export B2_KEY_ID=... B2_APP_KEY=... B2_BUCKET=... B2_ENDPOINT=...` there too.

## Local development (laptop or Termux)

```bash
npm install
cp .dev.vars.example .dev.vars        # add keys if you have them
npm run db:migrate:local
npm run dev                            # http://localhost:8787
npm test                               # no network or Cloudflare account needed
npm run preview                        # dist/preview.html: the UI with sample data, opens offline
```

## Project layout

```
src/index.js            router, security headers, error handling, cron
src/lib/http.js         CSP + headers, CSRF/origin check, body limits, rate limit helper
src/lib/auth.js         PBKDF2 + pepper, sessions, Turnstile
src/lib/validate.js     sanitizers for every field
src/lib/images.js       magic-byte detection, dimensions, EXIF reader, metadata stripping
src/providers.js        Unsplash / Pexels / Pixabay adapters with edge caching
src/routes/*.js         account, photos & media, admin
public/                 front end (index.html, assets/app.js, assets/styles.css)
migrations/             D1 schema
test/                   end-to-end tests + fixtures (includes files with GPS data and disguised payloads)
scripts/                offline preview build
```

## Licensing notes

Community uploads are offered under the Lemi License shown at `/license`. Web picks keep their providers' licenses: each one is credited to its photographer with a link back, Unsplash downloads trigger Unsplash's download endpoint as its API guidelines require, and Pixabay images are shown only as search results, never stored.
