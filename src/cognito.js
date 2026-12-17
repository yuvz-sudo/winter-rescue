// Minimal Amazon Cognito sign-in (USER_PASSWORD_AUTH over HTTPS) without the SDK.
// Tokens stay in this browser's localStorage; the ID token is sent to the API,
// which verifies it and reads the user's group (role) and team.
const KEY = "wr-session";

async function call(cfg, target, body) {
  const res = await fetch(`https://cognito-idp.${cfg.region}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService." + target,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const name = (data.__type || "").split("#").pop();
    throw Error(
      name === "NotAuthorizedException" || name === "UserNotFoundException"
        ? "Incorrect email or password"
        : data.message || "Sign-in failed",
    );
  }
  return data;
}

export const claims = (token) => {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return {};
  }
};
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
};
const save = (s) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));

export async function signIn(cfg, email, password) {
  const out = await call(cfg, "InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: cfg.clientId,
    AuthParameters: { USERNAME: email.trim(), PASSWORD: password },
  });
  if (out.ChallengeName) throw Error("This account needs a password change. Ask your administrator.");
  const r = out.AuthenticationResult;
  save({ id: r.IdToken, refresh: r.RefreshToken });
  return claims(r.IdToken);
}

export function signOut() {
  save(null);
}

// A valid ID token, refreshed when it is about to expire; null when signed out.
export async function idToken(cfg) {
  const s = load();
  if (!s) return null;
  if (claims(s.id).exp * 1000 - Date.now() > 60000) return s.id;
  try {
    const out = await call(cfg, "InitiateAuth", {
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: cfg.clientId,
      AuthParameters: { REFRESH_TOKEN: s.refresh },
    });
    save({ ...s, id: out.AuthenticationResult.IdToken });
    return out.AuthenticationResult.IdToken;
  } catch {
    save(null);
    return null;
  }
}

export const signedIn = () => !!load();
