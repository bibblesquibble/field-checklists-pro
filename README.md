# Field Checklists Pro

Offline-first mobile and web field safety checklist application built with React, TypeScript, Tailwind CSS, jsPDF, and Capacitor 7 for Android.

## Overview

Field Checklists Pro provides **two completely independent checklists** accessible from the top navigation bar:

1. **Job Brief** — Structured 2-page utility/survey field job briefing tool with 4 quick job presets (`Boundary & Staking`, `Bore Route Staking`, `Utility Staking`, `Topo`), an optional `Active Substation` site modifier, Crew Initials tracking, Zone of Protection / LOTO section, PPE / Mitigation Tools / Environmental checklists, 5-row Risk Mitigation Matrix with Effective Insulation Peer Check, mandatory Red-Stop supervisor call gate, and 2-page US Letter PDF export.
2. **Drone Pre-Flight** — Compact 1-page UAS Pre-Flight Checklist featuring all 18 Pre-Start items (`1a`, `1b`, `2`–`17`) and 6 Motor Start / Flight items (`1`–`6`), smart aircraft defaults, live Open-Meteo weather integration, FAA ArcGIS airspace & LAANC lookup drawer, 14 CFR §107.51(d) & §107.29 checks, and strict 1-page US Letter PDF export.

Switching between tabs preserves each draft independently without blocking or forcing completion of the other checklist.

## Key Features

- **Offline-First & Daylight-Readable**: High-contrast dark-navy (`#0f1f38`) header, crisp light cards, and glove-friendly `>= 44px` touch targets.
- **Zero-Server On-Device PDFs**: Generates vector-checkbox US Letter PDFs directly on the device (`2 pages` for Job Brief, `1 page` for Drone Pre-Flight) and shares them via the native Android share sheet or browser download.
- **GPS, Weather, Airspace & Google Maps Share Intent**: Automatically captures local date/time, reverse-geocodes GPS coordinates or shared Google Maps pins, fetches live Open-Meteo weather, and queries public FAA ArcGIS airspace/LAANC layers.
- **Private Branding & Team Setup**: Upload a company logo (auto-trimmed with white backing for dark header and PDF placement), configure optional form headers/codes/emergency dispatch numbers, and export/import a Private Team Template JSON file directly in the **Setup** modal.
- **Local History & Safe Duplicate**: Save completed checklists on-device, reopen past records, create safe duplicates (automatically clearing active sign-offs and safety ticks), and export CSV or JSON backups.

## Local Development

### Prerequisites

- Node.js 20+ (Node 24 recommended)
- npm 10+
- For local Android builds: JDK 21 and Android SDK

### Commands

```bash
# Install dependencies
npm install

# Start Vite dev server
npm run dev

# Type-check with TypeScript
npm run typecheck

# Run Vitest unit & integration suite
npm test

# Build production web bundle (dist/)
npm run build

# Generate full-bleed dark-navy icons & splash assets
npm run icons
```

## Android Build & CI

The `android/` folder is generated deterministically from the web bundle and patched by `scripts/patch-android.mjs`:

```bash
npm run build
node scripts/generate-icons.mjs
npx cap add android
node scripts/patch-android.mjs
npx @capacitor/assets generate --android --iconBackgroundColor '#0f1f38' --splashBackgroundColor '#0f1f38'
npx cap sync android
```

### Automated GitHub Actions Releases

`.github/workflows/build-android.yml` runs TypeScript checks, Vitest, Vite build, icon generation, Capacitor Android patching, and Gradle APK packaging on every push/PR to `main` and publishes a GitHub Release on `v*` tags (with `SHA256SUMS.txt`).

To sign Release APKs in GitHub Actions, add these four repository secrets (when omitted, CI safely builds a Debug APK):

- `ANDROID_KEYSTORE_BASE64` — Base64-encoded `.jks` keystore
- `KEYSTORE_PASS` — Keystore password
- `KEY_ALIAS` — Signing key alias
- `KEY_PASS` — Signing key password

## Privacy & Team Configuration

No company names, logos, internal form numbers, or personnel contact details are stored in source control. Use the in-app **Setup** modal to customize your organization's template and crew roster on-device, or place an optional gitignored `src/data/privateSeed.local.json` file locally before building for first-boot seeding.
