# Deployment Guide

## Option A — cPanel shared hosting (recommended for non-technical users)

1. **Create a MySQL database** via cPanel → `MySQL® Databases`. Save the DB name / user / password.
2. **Upload the repo** to a directory inside your cPanel home, e.g. `~/ista-app`.
   - You can `git clone` from cPanel terminal, upload a zip, or use Git Version Control in cPanel.
3. **Setup Node.js App**:
   - Node.js version: `18.x` or newer
   - Application root: the path you uploaded to
   - Application URL: subdomain or path you want
   - Application startup file: `app.js`
4. Click **Run NPM Install** in the Node.js App page.
5. **Set environment variables** in the Node.js App page (Environment variables section).
   See `.env.example` for the full list. The required ones are:
   - `JWT_SECRET` (any long random string)
   - `DB_HOST` `DB_USER` `DB_PASSWORD` `DB_NAME`
6. **Initialize the database** from cPanel terminal:
   ```bash
   cd ~/ista-app
   node backend/database/init.js admin@yourdomain.com 'YourStrongPass123!'
   ```
7. Click **Restart** in the Node.js App page.
8. Visit your URL — you should see the dashboard. Log in with the admin credentials you used in step 6.

### Tips for cPanel
- If `/ws` does not connect, your host may not be proxying WebSockets. The site still works, just without realtime push (the dashboard polls every 60 s).
- Make sure your hosting plan allows outbound HTTPS to `api.binance.com` and `query1.finance.yahoo.com`.
- You can add a cron job to periodically hit `/api/admin/engine/run` if you prefer running scans manually.

---

## Option B — VPS / Linux server with PM2

```bash
# Prereqs: Node.js 18+, MySQL, git
git clone https://github.com/your/ista.git
cd ista
cp .env.example .env
# edit .env with your settings

npm install
npm run init-db -- admin@yourdomain.com 'YourStrongPass123!'

npm install -g pm2
pm2 start backend/server.js --name ista
pm2 save
pm2 startup            # creates a systemd service so it survives reboots
```

### Reverse-proxy with nginx
```nginx
server {
    listen 80;
    server_name signals.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Then issue a TLS cert with Certbot:
```bash
sudo certbot --nginx -d signals.example.com
```

---

## Option C — Docker (optional)

Create `Dockerfile` (not bundled by default):

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3000
CMD ["node", "backend/server.js"]
```

And `docker-compose.yml`:

```yaml
services:
  app:
    build: .
    ports: ["3000:3000"]
    env_file: .env
    depends_on: [db]
  db:
    image: mariadb:10.11
    environment:
      MARIADB_ROOT_PASSWORD: root
      MARIADB_DATABASE: ista_signals
      MARIADB_USER: ista_user
      MARIADB_PASSWORD: changeme
    volumes:
      - mysql_data:/var/lib/mysql
volumes:
  mysql_data:
```

Then:
```bash
docker compose up -d
docker compose exec app node backend/database/init.js admin@example.com pass123
```

---

## Telegram setup (optional)

1. Talk to [@BotFather](https://t.me/BotFather) on Telegram, run `/newbot`, save the token.
2. Create a channel (or use an existing chat) and add your bot as **administrator**.
3. Send a message in the channel, then visit:
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
   and copy the `chat.id` (it will be a negative number for channels).
4. Set in `.env`:
   ```
   TELEGRAM_BOT_TOKEN=...
   TELEGRAM_CHANNEL_ID=-100...
   TELEGRAM_ENABLED=true
   ```
5. Restart the server. New tradable signals will be posted automatically.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `/api/health` reports `db: false` | DB credentials wrong, MySQL down | Check `.env`, run `mysql -u ... -p` |
| `Binance API error: ...` in logs | Region blocked or rate limited | Use a VPS in a supported region, set `BINANCE_API_KEY` |
| Yahoo macro / Fear & Greed empty | Outbound HTTPS blocked | Allow firewall, or hosting provider must permit |
| WebSocket `error` | Reverse proxy drops upgrades | Ensure proxy passes `Upgrade`/`Connection` headers |
| No signals being generated | Market is sideways / volume low | This is **expected**. See market condition reason on the analyze panel |
