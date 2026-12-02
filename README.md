# Mettle Jobs

An installable phone app (PWA) for sending Mettle Logistics jobs straight into the weekly billing Google Sheet.

- **Add job**: pick the client and job, set the date, number of people (or hours for OT) and an optional time or PO, then tap **Send job**. The app writes a line such as `A-NTFH 3Dec 5 PO4512` into the next empty row of the **Messages** sheet, and the workbook does the costing.
- **Jobs on the sheet**: what's on the Messages sheet this week, with the sheet's own status (OK, Unknown code, Not this week…). A wrong job can be removed.
- **This week**: totals to bill, worker pay, margin and the checks from the **Week Summary** sheet.

The job list comes from the **Rate Card** sheet, so a new job code added there shows up in the app.

## How it is built

```
public/          static app (index.html, app.js, styles.css, manifest, service worker, icons)
api/codes.js     GET  job list from 'Rate Card'!A2:H40
api/jobs.js      GET/POST/DELETE job lines in Messages!A2:A61
api/week.js      GET  totals and checks from 'Week Summary'!A5:M48
api/_lib/        Google Sheets client (service-account JWT, no dependencies) and helpers
scripts/dev.mjs  local server that runs the same API
```

There are no npm dependencies and no build step. There is no login: anyone with the app link can send and remove jobs and see the week's totals, so share the link only with people who should have it. To add a PIN later, set `APP_PIN` in Vercel.

## Deploy to Vercel (one time, about 15 minutes)

1. **Make a Google service account** (this is the app's own Google login):
   1. Go to [console.cloud.google.com](https://console.cloud.google.com), create a project (e.g. "Mettle Jobs").
   2. APIs & Services > Library > enable **Google Sheets API**.
   3. APIs & Services > Credentials > Create credentials > **Service account**. Give it any name, skip the optional steps.
   4. Open the service account > Keys > Add key > Create new key > **JSON**. A file downloads. Keep it private.
2. **Share the billing Google Sheet** with the service account's email (it ends in `iam.gserviceaccount.com`) as **Editor**.
3. **Import this repo in Vercel**: [vercel.com/new](https://vercel.com/new) > pick `sitimariarahim86/mettle` > leave Framework as "Other" > before deploying, open **Environment Variables** and add these three:

   | Name | Value |
   |---|---|
   | `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON file |
   | `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON file (the whole thing, including `-----BEGIN PRIVATE KEY-----`) |
   | `SHEET_ID` | the long ID in the sheet link: `docs.google.com/spreadsheets/d/<SHEET_ID>/edit` |

4. Click **Deploy**. Open the address Vercel gives you and send a test job.

## Install on a phone

- **iPhone (Safari)**: open the app link > Share > **Add to Home Screen**.
- **Android (Chrome)**: open the link > tap **Install app** at the bottom of the page, or menu > **Install app**.

## Run locally

```bash
npm run dev:mock   # sample data, http://localhost:3000
npm run dev        # real sheet, reads .env (copy .env.example)
```

## Notes

- The workbook's Messages sheet holds 60 lines per week. Start each week by changing the date on **Setup** and clearing last week's lines in **Messages** column A.
- Jobs dated outside the week on Setup show as "Not this week" until the week changes.
- Optional PIN: add `APP_PIN` in Vercel and redeploy; phones will then ask for it once.
