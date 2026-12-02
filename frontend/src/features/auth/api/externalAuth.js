const verifierKey = 'tripio-oauth-verifier';
const callbackPrefix = '#tripio-oauth?';

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function createExternalChallenge(cryptoApi = globalThis.crypto) {
  if (!cryptoApi?.subtle) {
    throw new Error('Đăng nhập Google/Facebook cần kết nối HTTPS hoặc localhost.');
  }
  const verifier = base64Url(cryptoApi.getRandomValues(new Uint8Array(32)));
  const digest = await cryptoApi.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

export async function startExternalLogin(apiUrl, provider) {
  const { verifier, challenge } = await createExternalChallenge();
  sessionStorage.setItem(verifierKey, verifier);
  const query = new URLSearchParams({ origin: window.location.origin, challenge });
  window.location.assign(`${apiUrl}/auth/external/${provider}?${query}`);
}

export function takeExternalCallback() {
  if (!window.location.hash.startsWith(callbackPrefix)) return null;
  const query = new URLSearchParams(window.location.hash.slice(callbackPrefix.length));
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  const verifier = sessionStorage.getItem(verifierKey);
  sessionStorage.removeItem(verifierKey);
  return { status: query.get('status'), grant: query.get('grant'), verifier };
}
