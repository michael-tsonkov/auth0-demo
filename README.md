# Auth0 Multi-Audience Email Service Demo

## Overview

This demo shows how an Auth0 SPA can call multiple APIs that expect **different audience values** in the access token — without a backend intermediary.

The SPA authenticates a user, then requests a **second** token specifically for the Email Service audience via `getTokenSilently()`, and calls the Email Service directly from the browser.

---

## Problem Statement

Our platform dynamically creates **Auth0 Organizations**, each with its own API (Resource Server). We need a **shared Email Service** that any organization's SPA can call to send emails.

The challenge: the SPA is configured with one audience (its organization API), but the Email Service expects a **different** audience in the access token. A token issued for `org-api` will be rejected by the Email Service, and vice versa.

---

## Solution: Multiple Audience Tokens

The Auth0 SPA SDK can request tokens for **multiple audiences** in the same session using `getTokenSilently()` with different `audience` parameters. Each call returns a token scoped to that specific API.

```
Step 1: User logs in
  SPA → Auth0:  Authorization Code + PKCE
  Auth0 → SPA:  access_token { aud: "org-api", sub: "auth0|user123" }

Step 2: User clicks "Send Email"
  SPA → Auth0:  getTokenSilently({ audience: "email-service", scope: "send:email" })
  Auth0 → SPA:  access_token { aud: "email-service", scope: "send:email", sub: "auth0|user123" }

Step 3: SPA calls Email Service directly
  SPA → Email Service:  POST /send
                        Authorization: Bearer <email-service-token>

Step 4: Email Service validates token
  iss = our Auth0 tenant? ✓   aud = email-service? ✓   scope has send:email? ✓

Step 5: Email is sent (simulated in this demo)
```

No backend proxy is needed. The Email Service validates the token against its own audience, regardless of which organization's SPA made the request.

---

## The `consent_required` Problem and Fix

### What happened

When `getTokenSilently()` is called for a second audience, Auth0 needs the user to consent to that new audience and scope (`send:email`). However, `getTokenSilently()` is a **silent, non-interactive** call — it runs in a hidden iframe with `prompt=none` and cannot show any UI.

Auth0 responds with `consent_required`, meaning: *"I need to ask the user but have no way to do so."*

Enabling **Allow Skipping User Consent** on the Email Service API in the Auth0 dashboard is the right setting, but it only applies to users who already have an active consent record for that audience. On first access there is no record yet, so the error still occurs.

### The fix

The SPA catches `consent_required` and falls back to `loginWithPopup()` for the email service audience. A popup **can** show UI, so the user sees the consent screen once, approves it, and the popup closes. From that point on, `getTokenSilently()` works silently for all subsequent sends.

```js
// spa/app.js — token acquisition with consent fallback
let emailToken;
try {
  emailToken = await auth0Client.getTokenSilently({
    authorizationParams: {
      audience: EMAIL_SERVICE_AUDIENCE,
      scope: 'send:email',
    },
  });
} catch (e) {
  if (e.error === 'consent_required' || e.error === 'interaction_required') {
    // One-time popup to gather consent for the email service audience
    await auth0Client.loginWithPopup({
      authorizationParams: {
        audience: EMAIL_SERVICE_AUDIENCE,
        scope: 'send:email',
      },
    });
    // Now silent acquisition works
    emailToken = await auth0Client.getTokenSilently({
      authorizationParams: {
        audience: EMAIL_SERVICE_AUDIENCE,
        scope: 'send:email',
      },
    });
  } else {
    throw e;
  }
}
```

---

## Auth0 Dashboard Setup

### Step 1: Create the Email Service API

1. Go to **Applications → APIs → + Create API**
2. Fill in:
   - **Name:** `Email Service`
   - **Identifier:** `https://email-service` (this is the `audience` value)
   - **Signing Algorithm:** RS256
3. Click **Create**
4. Go to the **Permissions** tab and add:

   | Permission | Description |
   |------------|-------------|
   | `send:email` | Send emails on behalf of a user |

5. Go to the **Settings** tab and enable **Allow Skipping User Consent**

### Step 2: Create the Organization API (optional)

Only needed if you want to run the Org API service. The email flow does not depend on it.

1. Go to **Applications → APIs → + Create API**
2. Fill in:
   - **Name:** `Organization API`
   - **Identifier:** `https://spa-service/`

### Step 3: Create the SPA Application

1. Go to **Applications → Applications → + Create Application**
2. Fill in:
   - **Name:** `Org Frontend`
   - **Application Type:** `Single Page Application`
3. Go to **Settings** and configure:
   - **Allowed Callback URLs:** `http://localhost:3000`
   - **Allowed Logout URLs:** `http://localhost:3000`
   - **Allowed Web Origins:** `http://localhost:3000`
4. Note down the **Client ID**

---

## Project Setup

### 1. Install dependencies

```bash
cd email-service && npm install
```

### 2. Configure the Email Service

```bash
cp email-service/.env.example email-service/.env
```

Edit `email-service/.env`:

### 3. Configure the SPA

Edit the constants at the top of [spa/app.js](spa/app.js):

```js
const AUTH0_DOMAIN = 'your-tenant.auth0.com';
const AUTH0_CLIENT_ID = '<Client ID from Step 3>';
const AUTH0_AUDIENCE = 'https://spa-service/';

const EMAIL_SERVICE_AUDIENCE = 'https://email-service';
const EMAIL_SERVICE_URL = 'http://localhost:3002';
```

`AUTH0_AUDIENCE` is the identifier of your Organization API (Step 2 in the dashboard setup). `EMAIL_SERVICE_AUDIENCE` must match the identifier you gave the Email Service API (Step 1).

### 4. Start the services

In one terminal, start the Email Service:

```bash
npm run start:email-service
# → http://localhost:3002
```

In a second terminal, serve the SPA:

```bash
npm run start:spa
# → http://localhost:3000
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

