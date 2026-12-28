# Masai Reddit Tracker

Tracks posts and comments on Reddit that mention Masai School, plus r/MasaiSchool_in, r/LeapByMasai, r/IITJodhpurBSMgmtTech and r/MBAIndiaCareers.

## Put it on Vercel

1. In Vercel, choose **Add New, Project** and import this repository. Leave the build settings as they are (`vercel.json` sets them).
2. Under **Environment Variables**, add `ADMIN_PASSWORD` with 12 characters or more. Deploy.
3. In the project, open **Storage**, add **Upstash Redis** (the free plan is enough) and connect it to the project. Then redeploy.
4. Open the site, go to **Admin**, sign in, paste your Apify API key and press **Check and save**. Then press **Refresh now**.

If admin sign-in fails, check that `ADMIN_PASSWORD` is enabled for the environment you opened (**Production** for the production domain, **Preview** for a preview deployment). Enter only the password as the variable's value, without surrounding quotes or `ADMIN_PASSWORD=`. It must be at least 12 characters. After changing environment variables or connecting Redis, create a new deployment and open that deployment or the production domain; an older deployment URL keeps its previous values. Redis stores settings and login attempt counts, not the admin password. After too many attempts, wait 15 minutes before retrying.

Reddit is read again once a day, at about 8 am India time. Without step 3 the site shows the starting data but cannot save anything or refresh.

## Run it on your own server

Needs Node 18 or newer. Nothing to install.

```bash
ADMIN_PASSWORD='choose-a-password' node server.js
```

Open http://localhost:3000 and follow step 4 above.

For local testing, run `npm run dev` without `ADMIN_PASSWORD` and sign in with `rinkumoni@123`. This temporary default only works with `NODE_ENV=development` outside Vercel. Setting `ADMIN_PASSWORD` overrides it. `npm start` and Vercel require `ADMIN_PASSWORD` with at least 12 characters.

With Docker:

```bash
docker build -t masai-reddit-tracker . && docker run -p 3000:3000 -e ADMIN_PASSWORD='choose-a-password' -v tracker-data:/app/data masai-reddit-tracker
```

| Setting | Meaning |
| --- | --- |
| `ADMIN_PASSWORD` | Admin sign-in; at least 12 characters outside local development. The temporary `rinkumoni@123` default is available only through `npm run dev` outside Vercel. |
| `APIFY_TOKEN` | Optional. Sets the key on the server instead of in the Admin page. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis. Vercel adds these when you connect the storage. |
| `CRON_SECRET` | Optional, Vercel only. Limits the daily refresh address to Vercel itself. |
| `PORT`, `DATA_DIR`, `REFRESH_HOURS` | Own server only. Default to 3000, `./data` and 24. |

## Reviewing mentions

Opening a mention while signed in marks it as opened. **Mark as checked** records that someone reviewed it. This version has one shared admin sign-in, so it stores the time but not the person's name.

The sentiment score is favourable minus critical mentions, divided by all mentions, times 100. "This week" is the last 7 days including today; the previous week is the 7 days before.

## Good to know

- The key is never sent to a browser. On Vercel it is stored encrypted with your admin password, so enter it again if you change the password. On your own server it is kept unencrypted in `data/key.json`, readable only by the user running the server.
- Anyone who can open the address can read the app. Only changes need the admin password.
- Reddit is read with three free Apify Actors by red_crawler. Before running one, the server checks that it is still free and skips it if not. Free Actors can still use a little of your Apify plan's platform usage.
- Reddit gives a score and an upvote percentage, not separate counts. Upvotes and downvotes shown are estimates.
- Tone labels in `tones.json` were made by reading each item. New items get a keyword guess, marked "guess", until someone changes it.

## Files

`index.html`, `styles.css`, `app.js` are the app. `core.js` turns Reddit results into mentions. `service.js` is the API and `store.js` saves to files or Redis; `server.js` runs them on your own server, `api/` and `build.js` on Vercel. `data.js` is the starting data, public Reddit posts and comments. `refresh.js` is the daily job used by the Claude version.
