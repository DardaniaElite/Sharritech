# Deploying SharriTech

The app is a single Node.js process with no database server, so it runs almost
anywhere. What matters is **persistence**: `data/store.json` and `uploads/` must
survive redeploys, otherwise you lose the catalogue and photos.

---

## Option A — Render (easiest, has a free tier)

1. Push this repository to GitHub.
2. In Render: **New → Blueprint**, pick the repo. `render.yaml` is detected.
3. Render creates the service plus a 1 GB **persistent disk** mounted at `/var/data`.
4. In the service's **Environment** tab set:
   * `ADMIN_PASSWORD` — a strong password for the first admin
   * `PUBLIC_URL` — e.g. `https://sharritech.onrender.com`
5. Deploy. The build runs `npm ci && npm run setup`, which imports the catalogue
   and optimises every image.
6. Open `https://<your-service>.onrender.com/admin` and log in.

> Free Render instances sleep after inactivity — the first request takes a few
> seconds. The Starter plan keeps it warm.

---

## Option B — Railway / Fly.io

Add two volumes and set the same environment variables:

```ini
DATA_DIR   = /data
UPLOAD_DIR = /data/uploads
NODE_ENV   = production
COOKIE_SECURE = true
TRUST_PROXY   = true
ADMIN_PASSWORD = <strong password>
PUBLIC_URL = https://your-domain
```

Start command: `node server.js`.

---

## Option C — Your own VPS (Nginx + systemd + HTTPS)

```bash
# 1. Node 20+ and the code
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx
sudo mkdir -p /var/www/sharritech && sudo chown $USER /var/www/sharritech
git clone <repo> /var/www/sharritech && cd /var/www/sharritech

# 2. Dependencies + data
npm ci --omit=dev
npm run setup

# 3. Environment
sudo tee /etc/sharritech.env >/dev/null <<'EOF'
NODE_ENV=production
PORT=3000
DATA_DIR=/var/www/sharritech/data
UPLOAD_DIR=/var/www/sharritech/uploads
PUBLIC_URL=https://your-domain.com
COOKIE_SECURE=true
TRUST_PROXY=true
ADMIN_PASSWORD=change-me-before-first-start
EOF
sudo chmod 600 /etc/sharritech.env

# 4. systemd service
sudo tee /etc/systemd/system/sharritech.service >/dev/null <<'EOF'
[Unit]
Description=SharriTech
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/sharritech
EnvironmentFile=/etc/sharritech.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now sharritech

# 5. Nginx reverse proxy
sudo tee /etc/nginx/sites-available/sharritech >/dev/null <<'EOF'
server {
    listen 80;
    server_name your-domain.com;
    client_max_body_size 12M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF
sudo ln -sf /etc/nginx/sites-available/sharritech /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 6. Free HTTPS
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

### Backups (do this)

```bash
# /etc/cron.d/sharritech-backup
0 3 * * * www-data cd /var/www/sharritech && /usr/bin/node scripts/backup.js /var/backups/sharritech
```

Copy `/var/backups/sharritech` off the machine occasionally (rsync, rclone, S3).

**Restore:** stop the service, copy `store.json` into `data/` and the images into
`uploads/`, start the service.

---

## Option D — Docker

```bash
docker build -t sharritech .

docker run -d --name sharritech \
  -p 3000:3000 \
  -v sharritech-data:/app/data \
  -v sharritech-uploads:/app/uploads \
  -e ADMIN_PASSWORD='change-me' \
  -e PUBLIC_URL='https://your-domain.com' \
  -e COOKIE_SECURE=true \
  -e TRUST_PROXY=true \
  sharritech
```

Put any HTTPS terminator (Caddy, Traefik, Nginx) in front.

---

## Post-deploy checklist

- [ ] `/admin` loads and you can log in with the printed password
- [ ] You are forced to change the password, and you did
- [ ] **Cilësimet**: real phone, WhatsApp, email, address and opening hours
- [ ] Homepage shows the real contact details and a working `tel:` link
- [ ] A test product can be created with a photo
- [ ] The photo appears on the storefront after saving
- [ ] `https://your-domain/robots.txt` and `/sitemap.xml` respond
- [ ] `curl -I https://your-domain/` shows `content-security-policy`, `x-content-type-options: nosniff`
- [ ] Backups run (cron or host scheduler)
- [ ] `DATA_DIR` and `UPLOAD_DIR` point at persistent storage

---

## Option E — GitHub Pages (showcase only, no admin)

The public storefront is also published as a static export to the repository
root, which is what GitHub Pages serves. There is no Node process there, so
there is no admin panel, no contact-form delivery and no per-visitor language
negotiation — but every page and photo works.

```bash
SITE_BASE='/Sharritech' \
PUBLIC_SITE='https://<user>.github.io/Sharritech' \
node scripts/build-static.js --publish-root
```

Two things to know, because both are easy to get wrong:

* **Photos are published twice.** `uploads/` is git-ignored runtime content, so
  the export copies it to `media/` and rewrites every photo URL to point there.
  `media/` is committed; `uploads/` never is. The build fails if the catalogue
  references a photo that is not in `uploads/`.
* **The export writes at the repository root**, not into a `dist/` folder, so
  `main` must always contain the built HTML. Merging a branch that has none
  would blank the live site.

Photos in `media/` are downscaled to 900 px (520 px thumbnails) because that is
all the layout ever displays; the 1400 px master stays in `uploads/`.

---

## Upgrading

```bash
git pull
npm ci --omit=dev
npm run setup        # re-imports anything new, re-optimises images (idempotent)
sudo systemctl restart sharritech
```

`data/store.json` is versioned and migrated forward automatically on start.
Take a backup first if you are unsure.


## Seeding the catalogue after deploy

`data/` is not in git, so the first boot on a new server has an empty shop.
Run once, in the shell of the deployed service:

```bash
npm run migrate -- --apply
```

Then restart the service. This imports the 235 products from `legacy/`, converts
their photos to WebP and writes `data/store.json`. Set `DATA_DIR` to your
persistent volume first (Render does this automatically via `render.yaml`).

---

## Option C — Cloudflare (static, custom domain)

For a plain static shop on your own domain, Cloudflare is the cheapest and
fastest option: no Node process, no sleeping free tier, free SSL.

```bash
./deliver/cf/build.sh https://sharri.tech
```

Then upload `cloudflare/` to Cloudflare Pages and point the domain at it.
The full walkthrough, including the settings that break things if left alone,
is in **[CLOUDFLARE.md](CLOUDFLARE.md)**.

> The admin panel does not run here — it needs Node. Edit products on the Node
> deployment (Option A or B) and rebuild, or use Cloudflare only for the shop
> front and keep the admin on a subdomain.
