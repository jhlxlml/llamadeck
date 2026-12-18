function contentSecurityPolicy(nonce = '') {
  if (nonce && !/^[a-zA-Z0-9+/=_-]+$/.test(nonce)) throw Error('Invalid CSP nonce');
  return [
    "default-src 'none'",
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ''}`,
    // React's theme swatches and Vite's development CSS use inline styles,
    // not inline executable scripts.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:", "font-src 'self' data:",
    nonce ? "connect-src 'self' ws://127.0.0.1:1420" : "connect-src 'none'",
    "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'none'",
  ].join('; ');
}
module.exports = { contentSecurityPolicy };
