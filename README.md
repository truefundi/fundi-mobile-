# Fundi Platform — Mobile Application

The mobile frontend application for the Fundi platform, built with **Expo SDK 54**, **React Native 0.81**, and **TypeScript** using **Expo Router v6**.

---

## 1. Quick Start Guide

### Step 1: Install Dependencies
```bash
pnpm install
```

### Step 2: Configure the API and Firebase

Copy `artifacts/site-visit-logger/.env.example` to
`artifacts/site-visit-logger/.env`, then set the API URL reachable from the
phone and the Google OAuth Web client ID. Never put Firebase service-account
credentials in the mobile app.

Download and place the Firebase native configuration files here:

- Android: `artifacts/site-visit-logger/google-services.json`
- iOS: `artifacts/site-visit-logger/GoogleService-Info.plist`

The app's Expo config already references these paths. Do not commit the API
service-account key.

### Step 3: Build and start the mobile app

React Native Firebase uses native code, so Expo Go is not supported. Build and
install a development client after adding the Firebase files:

```bash
pnpm --filter @workspace/site-visit-logger exec expo run:android
pnpm dev:app
```

For iOS, run `pnpm --filter @workspace/site-visit-logger exec expo run:ios` on
macOS with Xcode installed, then start Metro with `pnpm dev:app`.

### Step 4: Start mobile app (other modes)

```bash
# Start in LAN mode
pnpm dev:app

# Start in Tunnel mode
pnpm dev:app:tunnel

# Start in Web browser preview
pnpm dev:app:web
```

---

## 2. Code Quality & Typechecking

```bash
pnpm typecheck
```

---

## 3. Firebase Console setup

1. Create or select the Fundi Firebase project.
2. In **Project settings → General**, add an Android app with package name
   `com.truefundi.app`, and an iOS app with bundle ID `com.truefundi.app`.
3. Download each app configuration file. Put `google-services.json` in
   `artifacts/site-visit-logger/` and `GoogleService-Info.plist` in the same
   directory. These names and locations must match `app.json`.
4. In **Authentication → Sign-in method**, enable **Google** and complete the
   support email setup.
5. In **Project settings → General → Your apps / Web app**, use the OAuth 2.0
   Web client ID associated with Google sign-in as
   `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in the mobile `.env`.
6. Add the Android signing SHA-1 and SHA-256 fingerprints for debug and release
   builds in the Android app settings in Firebase. Download
   `google-services.json` again after changing Firebase app configuration.
7. For the API, generate a Firebase Admin service-account key in **Project
   settings → Service accounts**. Base64-encode its JSON and set
   `FIREBASE_SERVICE_ACCOUNT_BASE64` in the API's private `.env`. On Linux,
   `base64 -w 0 service-account.json` prints the value. Never commit or send
   this key to the mobile application.

Changing native packages or either Firebase config file requires rebuilding and
reinstalling the development client; restarting Metro alone is not sufficient.

## 4. Project Structure

```
mobile/
├── artifacts/
│   └── site-visit-logger/    # Core Expo React Native application
├── lib/
│   ├── api-client-react/     # Type-safe React Query API client
│   ├── api-spec/             # OpenAPI specification
│   ├── api-zod/              # Zod validation schemas
│   └── db/                   # Database schemas
├── start-mobile.sh           # Automated Linux launch script
├── .gitignore                # Protects secrets & logs
└── package.json              # Monorepo workspace configuration
```
