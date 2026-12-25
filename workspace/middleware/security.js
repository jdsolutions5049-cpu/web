const isProduction = process.env.NODE_ENV === 'production';

const workspaceSecurityHeaders = (req, res, next) => {
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data:",
    "font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net data:",
    "style-src 'self' https://fonts.googleapis.com https://cdn.jsdelivr.net",
    "script-src 'self'",
    "connect-src 'self'",
  ].join('; ');

  res.set({
    'Content-Security-Policy': isProduction ? `${csp}; upgrade-insecure-requests` : csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });

  if (isProduction && req.secure) {
    res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
};

const workspaceNoStore = (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

const isWorkspaceSameOrigin = (req) => {
  const host = req.get('host') || '';
  const origin = (req.headers.origin || '').replace(/\/$/, '');
  const referer = (req.headers.referer || '').replace(/\/$/, '');
  if (!host) return false;
  if (origin) return origin === `http://${host}` || origin === `https://${host}`;
  if (!referer) return false;
  try {
    return new URL(referer).host === host;
  } catch {
    return false;
  }
};

const workspaceRequestGuard = (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (!isWorkspaceSameOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: same-origin browser request required.' });
  }
  next();
};

const workspaceErrorHandler = (error, req, res, next) => {
  console.error('JD WorkSpace request failed:', {
    method: req.method,
    path: req.path,
    userId: req.wsUser?.id || null,
    role: req.wsUser?.primaryRoleSlug || null,
    correlationId: req.get ? req.get('x-request-id') || null : null,
    name: error.name,
    code: error.code,
    message: error.message,
    stack: error.stack,
  });
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500;
  const message = status < 500
    ? (error.message || 'The request could not be processed.')
    : 'An unexpected workspace server error occurred.';
  if (req.accepts('html') && !req.path.startsWith('/api') && !req.path.endsWith('/json')) {
    return res.status(status).render('error', {
      title: status === 403 ? 'Access Denied' : (status === 404 ? 'Not Found' : 'Workspace Error'),
      statusCode: status,
      message,
    });
  }
  res.status(status).json({ error: message });
};

module.exports = {
  workspaceSecurityHeaders,
  workspaceNoStore,
  workspaceRequestGuard,
  workspaceErrorHandler,
};
