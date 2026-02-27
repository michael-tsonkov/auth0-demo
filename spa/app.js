const AUTH0_DOMAIN = 'dev-n546okam721xwbg2.eu.auth0.com';
const AUTH0_CLIENT_ID = 'VjoPLi9JJf71NaL9b1bBIxzdhc9X1cN9';
const AUTH0_AUDIENCE = 'https://spa-service/';


const EMAIL_SERVICE_AUDIENCE = 'https://email-service';
const EMAIL_SERVICE_URL = 'http://localhost:3002';

// const AUTH0_DOMAIN = 'your-tenant.auth0.com';
// const AUTH0_CLIENT_ID = '<Client ID from Step 3>';
// const AUTH0_AUDIENCE = 'https://spa-service/';

// const EMAIL_SERVICE_AUDIENCE = 'https://email-service';
// const EMAIL_SERVICE_URL = 'http://localhost:3002';

let auth0Client = null;


const logEl = document.getElementById('log');

function log(message, type = 'info') {
  const time = new Date().toLocaleTimeString();
  const line = document.createElement('div');
  line.innerHTML = `<span class="time">[${time}]</span> <span class="${type}">${message}</span>`;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}

function showLoggedIn(user) {
  document.getElementById('login-section').style.display = 'none';
  document.getElementById('auth-section').style.display = 'block';
  document.getElementById('email-section').style.display = 'block';
  document.getElementById('user-name').textContent = user.name;
  document.getElementById('user-email').textContent = user.email;
}

function showLoggedOut() {
  document.getElementById('login-section').style.display = 'block';
  document.getElementById('auth-section').style.display = 'none';
  document.getElementById('email-section').style.display = 'none';
}

async function initAuth0() {
  log('Initializing Auth0 SPA SDK...');
  log(`redirect_uri: ${window.location.origin}`, 'info');

  auth0Client = await auth0.createAuth0Client({
    domain: AUTH0_DOMAIN,
    clientId: AUTH0_CLIENT_ID,
    useRefreshTokens: true,
    useRefreshTokensFallback: true,
    authorizationParams: {
      audience: AUTH0_AUDIENCE,
      redirect_uri: window.location.origin,
    },
  });

  const query = window.location.search;
  if (query.includes('code=') && query.includes('state=')) {
    log('Handling Auth0 redirect callback...');
    await auth0Client.handleRedirectCallback();

    window.history.replaceState({}, document.title, window.location.pathname);
    log('Redirect callback handled successfully', 'success');
  }

  const isAuthenticated = await auth0Client.isAuthenticated();

  if (isAuthenticated) {
    const user = await auth0Client.getUser();
    log(`Logged in as: ${user.email}`, 'success');
    showLoggedIn(user);
  } else {
    log('Not authenticated. Click "Log In" to start.');
    showLoggedOut();
  }
}

document.getElementById('btn-login').addEventListener('click', async () => {
  if (!auth0Client) {
    log('Auth0 client is not initialized. Please try again later.', 'error');
    return;
  }

  log('Redirecting to Auth0 login page...');
  log(`  audience: ${AUTH0_AUDIENCE}`, 'warn');
  log('  flow: Authorization Code + PKCE', 'warn');
  await auth0Client.loginWithRedirect();
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  log('Logging out...');
  await auth0Client.logout({
    logoutParams: { returnTo: window.location.origin },
  });
});

document.getElementById('btn-send').addEventListener('click', async () => {
  const btn = document.getElementById('btn-send');
  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    log('');
    log('=== SEND EMAIL FLOW ===', 'warn');
    log('[Step 1] Requesting token for email-service audience...');
    log(`[Step 1]   audience: ${EMAIL_SERVICE_AUDIENCE}`, 'info');
    log(`[Step 1]   scope: send:email`, 'info');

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
        log('[Step 1] Consent required — opening popup for one-time approval...', 'warn');
        await auth0Client.loginWithPopup({
          authorizationParams: {
            audience: EMAIL_SERVICE_AUDIENCE,
            scope: 'send:email',
          },
        });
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

    log(`[Step 1] Got email-service token (${emailToken.substring(0, 20)}...)`, 'success');

    const to = document.getElementById('email-to').value;
    const subject = document.getElementById('email-subject').value;

    log(`[Step 2] Calling email-service directly: POST ${EMAIL_SERVICE_URL}/send`);
    log(`[Step 2] Authorization: Bearer <email-service-token>`, 'info');

    const response = await fetch(`${EMAIL_SERVICE_URL}/send`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${emailToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ to, subject }),
    });

    const result = await response.json();

    if (response.ok) {
      log(`[Step 2] Email sent successfully!`, 'success');
      log(`  Response: ${JSON.stringify(result.details || result)}`, 'success');
    } else {
      log(`[Step 2] Failed: ${result.error || result.message}`, 'error');
    }

    log('=== FLOW COMPLETE ===', 'warn');
    log('');
  } catch (error) {
    log(`Error: ${error.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send Email';
  }
});

initAuth0().catch((err) => {
  log(`Auth0 init error: ${err.message}`, 'error');
  log('Make sure you have configured AUTH0_DOMAIN and AUTH0_CLIENT_ID in app.js', 'warn');
  showLoggedOut();
});
