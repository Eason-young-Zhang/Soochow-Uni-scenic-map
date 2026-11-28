// Security policy shared by startup and request boundaries.
const { isIP } = require("node:net");
function validateSecurityConfig(config) {
  for (const proxy of config.trustedProxies || []) {
    const [address, prefix, extra] = proxy.split('/');
    const version = isIP(address);
    const maxPrefix = version === 4 ? 32 : 128;
    if (!version || extra !== undefined || (prefix !== undefined && (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > maxPrefix))) {
      throw new Error('TRUSTED_PROXIES must contain explicit IPs or non-universal CIDRs');
    }
  }
  if (config.adminAuthBypass) {
    if (!['development', 'test'].includes(config.nodeEnv) || !['127.0.0.1', '::1'].includes(config.host)) {
      throw new Error('ADMIN_AUTH_BYPASS requires NODE_ENV=development/test and HOST=127.0.0.1/::1');
    }
  } else if (!config.adminUsername || !config.adminPassword) {
    throw new Error('ADMIN_USERNAME and ADMIN_PASSWORD are required; refusing to start without administrator protection');
  }

  // 生产环境拒绝通配/空/多来源 CORS，避免任意站点携带已登录会话访问管理接口。
  const allowedOrigin = String(config.allowedOrigin || "").trim();
  if (config.nodeEnv === "production") {
    if (!allowedOrigin || allowedOrigin === "*" || allowedOrigin.includes("*")) {
      throw new Error('ALLOWED_ORIGIN must be an explicit origin in production; wildcard is not allowed');
    }
    if (/[\s,]/.test(allowedOrigin)) {
      throw new Error('ALLOWED_ORIGIN must be a single explicit origin');
    }
  }
}

// Fixed window, bounded memory, global budget as well as per-peer budget.
// req.ip only considers forwarding headers from explicitly configured trusted proxies.
function createSubmissionLimiter({ windowMs, max, globalMax }) {
  const peers = new Map();
  let deadline = 0;
  let total = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= deadline) {
      peers.clear(); total = 0; deadline = now + windowMs;
    }
    const peer = req.ip || req.socket.remoteAddress || 'unknown';
    const count = peers.get(peer) || 0;
    if (count >= max || total >= globalMax) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((deadline - now) / 1000))));
      if (req.baseUrl === '/api/v2/submissions') {
        return res.status(429).json({ error: { code: 'RATE_LIMITED', message: '投稿过于频繁，请稍后重试' } });
      }
      return res.status(429).json({ error: 'SUBMISSION_RATE_LIMIT', message: '投稿过于频繁，请稍后重试' });
    }
    peers.set(peer, count + 1); total += 1;
    next();
  };
}
module.exports = { validateSecurityConfig, createSubmissionLimiter };
