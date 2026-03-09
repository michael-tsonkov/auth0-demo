# Email Service Integration Options

## Option 1 — Multiple Audience Tokens (Current Implementation)

### How it works

The SPA authenticates the user against its own API audience (`https://spa-service/`). When
the user triggers an email action, the SPA requests a **second, dedicated token** from Auth0
for the Email Service audience (`https://email-service`) using `getTokenSilently()`. That
token is sent directly from the browser to the Email Service.

```
User logs in
  SPA → Auth0:  Authorization Code + PKCE
  Auth0 → SPA:  token { aud: "https://spa-service/", sub: "user123" }

User clicks Send Email
  SPA → Auth0:  getTokenSilently({ audience: "https://email-service", scope: "send:email" })
  Auth0 → SPA:  token { aud: "https://email-service", scope: "send:email", sub: "user123" }

SPA → Email Service:  POST /send
                      Authorization: Bearer <email-service-token>

Email Service validates:
  iss matches Auth0 tenant? ✓
  aud === "https://email-service"? ✓
  scope includes "send:email"? ✓
```

### Validation layers

The Email Service enforces **two independent guards**:

1. **Audience check** — the token must have been explicitly issued for `https://email-service`.
   A token for any other audience is cryptographically rejected, regardless of its scopes.
2. **Scope check** — the token must carry the `send:email` permission.

### Strengths

- Strongest token binding: a token is only valid for the one service it was issued for.
- User identity (`sub`) is preserved in the token — the Email Service knows who triggered the action.
- No backend proxy required; the SPA calls the Email Service directly.

### Weaknesses

- Requires a one-time consent popup the first time the user accesses the Email Service
  audience (unless "Allow Skipping User Consent" is enabled in the Auth0 dashboard).
- Two Auth0 API registrations must be maintained (`spa-service` and `email-service`).

### Auth0 dashboard requirements

- Email Service API registered with identifier `https://email-service`.
- `send:email` permission defined on that API.
- SPA application authorised to request tokens for the Email Service API.

---

## Option 2 — Per-Service Audiences, Scope-Only Validation (No New Token)

### How it works

Both Auth0 API registrations remain — `https://spa-service/` and `https://email-service`
exist as separate resources. The difference from Option 1 is that the Email Service drops
its audience check from the JWT middleware. The SPA sends its **existing token** (issued
for `https://spa-service/`) directly to the Email Service. Access is controlled purely by
the presence of the `send:email` scope, which must be requested at login time.

```
User logs in
  SPA → Auth0:  Authorization Code + PKCE
                audience: "https://spa-service/", scope: "send:email"
  Auth0 → SPA:  token { aud: "https://spa-service/", scope: "send:email", sub: "user123" }

User clicks Send Email
  SPA → Email Service:  POST /send
                        Authorization: Bearer <same SPA token — no second token fetched>

Email Service validates:
  iss matches Auth0 tenant? ✓
  scope includes "send:email"? ✓
  aud === "https://email-service"? ✗ — check is removed
```

### Validation layers

Only **one guard** at the Email Service:

1. **Scope check** — the token must carry `send:email`.

The audience is no longer verified at the Email Service level. The signature and issuer are
still validated (the token must be a genuine Auth0 JWT), but any token from this tenant
with `send:email` passes, regardless of which audience it was issued for.

### Difference from Option 1

| | Option 1 | Option 2 |
|---|---|---|
| Auth0 API registrations | Two (spa-service + email-service) | Two (spa-service + email-service) |
| Second token for email service | Yes — dedicated `https://email-service` token | No — SPA token is reused |
| Audience validated at Email Service | Yes — must be `https://email-service` | No — audience check removed |
| Scope validated at Email Service | Yes | Yes |
| Consent popup | Yes, first time for new audience | No — single token from login |
| Token binding | Token bound to one service | Token accepted by any service that drops audience check |

### Changes required to the current code

**`spa/app.js`**

Remove `EMAIL_SERVICE_AUDIENCE`, the `getTokenSilently()` call for the second audience,
and the consent popup fallback. Request `send:email` as part of the initial login and reuse
the SPA token:

```js
// No EMAIL_SERVICE_AUDIENCE constant needed

// At login — request the scope upfront so the token already carries it
auth0Client = await auth0.createAuth0Client({
    domain: AUTH0_DOMAIN,
    clientId: AUTH0_CLIENT_ID,
    authorizationParams: {
        audience: AUTH0_AUDIENCE,           // https://spa-service/
        scope: 'openid profile email send:email',
    },
});

// When sending email — no second token, no popup fallback
const emailToken = await auth0Client.getTokenSilently();

const response = await fetch(`${EMAIL_SERVICE_URL}/send`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${emailToken}` },
    body: JSON.stringify({ to, subject }),
});
```

**`email-service/server.js`**

Remove the `audience` option from `checkJwt` so the middleware only validates the
signature and issuer. Keep `requiredScopes` as the sole access guard:

```js
const checkJwt = auth({
    issuerBaseURL: `https://${process.env.AUTH0_DOMAIN}`,
    // audience intentionally omitted — scope is the only access control
});

app.post('/send', checkJwt, requiredScopes('send:email'), handler);
```

**`email-service/.env`**

`AUTH0_AUDIENCE` is no longer used by the middleware and can be removed.

### Weaknesses

- The Email Service accepts any valid JWT from this Auth0 tenant that carries `send:email`,
  regardless of what it was originally issued for. A token obtained for a different service
  or purpose would pass if it somehow carries that scope.
- There is no cryptographic binding between the token and the Email Service. If `send:email`
  is ever granted to another application on the same tenant, those tokens also become valid
  against the Email Service.
- Harder to audit: the `aud` claim in logs will point to `https://spa-service/`, not the
  Email Service, making it less clear which service the token was actually used against.

---

## Option 3 — Dedicated Email Service per Instance (M2M Client Credentials)

### How it works

Each platform instance provisions its own Auth0 **Machine-to-Machine (M2M) application**.
The Email Service is a backend process — not called directly from the browser. When an email
needs to be sent, the backend authenticates to Auth0 using the **client credentials grant**
(its own `client_id` and `client_secret`), receives a service token, and calls the Email
Service with that token. No user token is involved in the call to the Email Service.

```
User triggers action in SPA
  SPA → Backend API:  POST /trigger-email
                      Authorization: Bearer <user token for backend API>

Backend API → Auth0:  POST /oauth/token
                      grant_type: client_credentials
                      client_id: <instance-specific M2M client>
                      client_secret: <secret>
                      audience: "https://email-service"

Auth0 → Backend API:  token { aud: "https://email-service", sub: "<M2M client id>" }
                      (no user sub — this is a machine identity)

Backend API → Email Service:  POST /send
                              Authorization: Bearer <M2M token>

Email Service validates:
  iss matches Auth0 tenant? ✓
  aud === "https://email-service"? ✓
  (scope check optional — M2M grants can include scopes)
```

### Validation layers

- **Audience check** — same strength as Option 1.
- **Client identity** — the Email Service can optionally inspect the `sub` claim to verify
  that only authorised M2M clients are calling it.
- No user scope validation needed (or it can be added via M2M scopes in Auth0).

### Strengths

- The SPA is never involved in authenticating to the Email Service — no consent popups,
  no second token in the browser.
- Each instance has its own credentials; compromising one does not affect others.
- User identity does not need to travel to the Email Service — separation of concerns is
  clean. The backend decides whether the user is allowed to send email; the Email Service
  only cares about the machine identity.
- Suitable for high-volume or automated email scenarios where there is no interactive user.

### Weaknesses

- Requires a backend API between the SPA and the Email Service. The SPA cannot call the
  Email Service directly.
- Each instance must have a registered M2M application in Auth0, and its `client_secret`
  must be securely stored and rotated.
- User identity is not in the Email Service token. If you need to audit who triggered an
  email, the backend must pass that information in the request body, not the token.
- More infrastructure to provision and manage per instance.

### Auth0 dashboard requirements per instance

- One M2M application registered per instance (Applications → Machine to Machine).
- The M2M application authorised to call the Email Service API.
- Scopes granted to the M2M application (e.g. `send:email`) in the API authorisation settings.

---