# Finora

Finora is a local demo for reviewing simulated UPI payment risks and exploring User and Guardian views. It does not connect to a bank or make payments.

## Features

- Simulated payment risk checks and sample payment scenarios
- User and Guardian demo views, available side by side from **Explore demo**
- Demo-only phone-number forms; no SMS, OTP, or real account is used
- Trusted payees, risk history, and community report examples
- English, Hindi, and Tamil interface options, plus an elder-friendly large-text mode

## Run locally

Requirements: Node.js 22.9 or later.

```powershell
npm start
```

Open [http://localhost:3000](http://localhost:3000) in a browser. To use a different port in PowerShell:

```powershell
$env:PORT = "3001"
npm start
```

## Demo sign-in

Select **Login** on the homepage to open separate User and Guardian demo forms. Enter a phone number in international format (for example, `+919876543210`) and continue. The number is validated locally only; it is not sent or saved. No verification code is sent.

Select **Explore demo** to view the User and Guardian sample dashboards side by side. The Guardian view is illustrative and is not linked to a real User account.

Demo sessions and changes are temporary. They are held in memory and are cleared when the session ends or the server restarts.

## Checks

Run the project syntax checks with:

```powershell
npm run check
```

## Project layout

- `server.js` — local web server and demo API
- `index.html`, `login.html` — homepage, demo dashboards, and demo sign-in
- `js/` — demo interactions, risk checks, sample data, and translations
- `css/` — page styling
- `assets/` — local illustrations and other static assets

