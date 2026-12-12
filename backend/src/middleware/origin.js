// คำขอจากเบราว์เซอร์ต้องมาจาก origin ที่อนุญาต (กัน CSRF ร่วมกับ cookie SameSite=Lax)
// Requests carrying cookies must supply an allowed Origin for every write.
// Non-browser clients without cookies may omit Origin; permissions still apply.
export function createOriginPolicy(allowedOrigins) {
  const origins = new Set(allowedOrigins);
  const allows = (origin) => origin === undefined || origins.has(origin);
  return {
    allows,
    middleware(request, response, next) {
      const origin = request.headers.origin;
      const writes = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
      // Google's redirect back to the callback is a cross-site top-level navigation.
      const googleCallback = request.method === 'GET' && request.path === '/auth/google/callback';
      if ((request.headers['sec-fetch-site'] === 'cross-site' && !googleCallback) ||
          (writes && origin === undefined && request.headers.cookie)) {
        return response.status(403).json({ error: { code: 'ORIGIN_DENIED', message: 'Origin required for browser writes' } });
      }
      if (writes && request.headers['content-type'] && !request.is('application/json')) {
        return response.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Use application/json' } });
      }
      response.vary('Origin');
      if (!allows(origin)) {
        return response.status(403).json({ error: { code: 'ORIGIN_DENIED', message: 'Origin not allowed' } });
      }
      if (origin !== undefined) {
        response.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' });
      }
      if (request.method === 'OPTIONS' && origin !== undefined) {
        return response.set({
          'Access-Control-Allow-Methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        }).sendStatus(204);
      }
      return next();
    },
  };
}
