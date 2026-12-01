// OAuth 2.0 (código de autorización + PKCE) contra Google, usando un cliente
// de tipo "App de escritorio" y la redirección loopback que admite Thunderbird.

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
// gmail.modify cubre leer metadatos, etiquetar mensajes y gestionar etiquetas.
const SCOPE = "https://www.googleapis.com/auth/gmail.modify";

const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const randomString = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

/** URI de redirección loopback aceptada por identity.launchWebAuthFlow. */
export function redirectUri() {
  const sub = new URL(messenger.identity.getRedirectURL()).hostname.split(".")[0];
  return `http://127.0.0.1/mozoauth2/${sub}`;
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || `HTTP ${res.status}`);
    err.code = data.error;
    throw err;
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
}

export async function authorize({ clientId, clientSecret }, loginHint) {
  const verifier = randomString(48);
  const challenge = b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
  );
  const state = randomString(16);
  const redirect = redirectUri();

  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    access_type: "offline",
    prompt: "consent",
    ...(loginHint ? { login_hint: loginHint } : {}),
  });

  const result = new URL(
    await messenger.identity.launchWebAuthFlow({ url: url.href, interactive: true })
  );
  const error = result.searchParams.get("error");
  if (error) throw new Error(error);
  if (result.searchParams.get("state") !== state) throw new Error("OAuth state mismatch");
  const code = result.searchParams.get("code");
  if (!code) throw new Error("OAuth: no authorization code");

  return tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirect,
  });
}

export function refresh({ clientId, clientSecret }, refreshToken) {
  return tokenRequest({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

export async function revoke(token) {
  try {
    await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
  } catch {
    // Mejor esfuerzo: el usuario siempre puede revocar desde su cuenta de Google.
  }
}
