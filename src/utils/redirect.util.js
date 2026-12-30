/** Chemin interne sûr pour redirection post-login (évite les open redirects). */
function safeNextPath(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) {
    return null;
  }
  return raw;
}

module.exports = { safeNextPath };
