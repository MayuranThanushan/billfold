# Putting Billfold online

Billfold is one Node.js service and one Postgres database. Pick one of the routes below.

| Route | Cost | Good for |
| --- | --- | --- |
| [Render and Neon](#render-and-neon) | Free to start | Most people |
| [Your own server](#your-own-server) | The server | A shop computer or a rented server |
| [Any other host](#any-other-host) | Varies | Railway, Fly.io and similar |

## Render and Neon

Render runs the app and Neon keeps the records. Both have free plans.

1. Push this project to a GitHub repository.
2. Sign up at [neon.com](https://neon.com) and create a project. Choose the region nearest your shop.
3. In Neon, press **Connect** and copy the connection string. It starts with `postgresql://`. Treat it like a password.
4. Sign up at [render.com](https://render.com), choose **New > Blueprint**, and select the repository. Render reads `render.yaml`.
5. When Render asks for `DATABASE_URL`, paste the Neon connection string. Then apply.
6. When the deploy finishes, open the `onrender.com` address and choose **Set up a new company**.
7. If the system is only for your company, open the service's **Environment** page in Render, set `ALLOW_SIGNUP` to `false`, and save.

Every push to the main branch deploys again. Database changes are applied when the app starts, and your records are kept.

**What the free plans mean in practice**

- Render puts a free service to sleep after 15 minutes without visitors. The next visit takes about a minute. For a shop that opens every day, use a paid instance.
- Neon's free plan has no end date but has a storage limit. Check its [pricing page](https://neon.com/pricing).
- Render also offers a free Postgres database. Do not use it for real records: it expires after 30 days and is then deleted.

**Your own address:** in Render open **Settings > Custom Domains** and follow the steps there. HTTPS is set up for you.

## Your own server

You need Docker with Compose.

1. Copy the project to the server.
2. Create a file called `.env` beside `docker-compose.yml`. Use letters and digits in the password:

   ```
   DB_PASSWORD=a-long-random-password
   ALLOW_SIGNUP=true
   ```

3. Start it:

   ```
   docker compose up -d --build
   ```

4. Open `http://<server address>:4000` and set up your company. Then change `ALLOW_SIGNUP` to `false` and run the same command again.

To update later, copy the new version over and run the same command. Records live in the `db` volume and are kept. `docker compose down -v` deletes that volume, so leave out the `-v`.

**HTTPS.** Inside a shop network, plain `http` is enough for selling with a USB scanner. Phone cameras only scan over HTTPS, and anything reachable from the internet needs it too. Put a proxy such as [Caddy](https://caddyserver.com) in front:

```
billing.example.com {
  reverse_proxy localhost:4000
}
```

Then add `TRUST_PROXY: "1"` under the app's `environment` in `docker-compose.yml`, and change its port to `"127.0.0.1:4000:4000"` so the app can only be reached through the proxy.

## Any other host

- Node.js 22.12 or newer
- Build: `npm ci --include=dev && npm run build`
- Start: `npm start`
- Health check: `/api/health`

There is also a `Dockerfile` for hosts that run containers.

## Settings

| Variable | Meaning |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Postgres address. Required in production unless `DATA_DIR` is set |
| `DATA_DIR` | Folder for the built-in database. Only for a disk that is never wiped |
| `PORT` | Defaults to 4000. Most hosts set it for you |
| `TRUST_PROXY` | How many proxies sit in front, usually `1` when hosted. Leave it out if there are none |
| `ALLOW_SIGNUP` | `false` stops new companies signing up |

## Backups

**Settings > Download all records** saves everything in one file to read or move elsewhere. Billfold cannot load that file back in, so also back up the database itself.

- Hosted database: `pg_dump "<DATABASE_URL>" > backup.sql`
- Docker: `docker compose exec -T db pg_dump -U billing billing > backup.sql`

Restore into an empty database with `psql "<DATABASE_URL>" < backup.sql`. Try a restore once before you depend on it.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Set DATABASE_URL to a Postgres database" in the log | The variable is missing. Add it and deploy again |
| Sign-in appears to work, then returns to the sign-in page | Open the site at its `https` address. Behind a proxy, check `TRUST_PROXY` |
| The first page is slow | A free service was asleep. Wait a minute, or use a paid instance |
| "The camera only works over a secure (https) address" | Open the site over HTTPS |
| An owner forgot their password | Run `node server/reset-password.js <email> <new password>` where the app runs, with the same `DATABASE_URL` |
