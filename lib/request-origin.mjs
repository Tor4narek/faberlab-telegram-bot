// PUBLIC_BASE_URL is the trusted external origin when running behind a reverse proxy.
export function publicOrigin(req) {
  try { return new URL(process.env.PUBLIC_BASE_URL || req.url).origin; }
  catch { return null; }
}

export function isSameOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin || origin === 'null') return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && parsed.origin === publicOrigin(req);
  } catch { return false; }
}

export function isSecureRequest(req) {
  return publicOrigin(req)?.startsWith('https://') === true;
}
