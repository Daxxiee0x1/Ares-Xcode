function sendError(res, status, code, message, details) {
  const error = { code, message };
  if (details && details.length > 0) {
    error.details = details;
  }
  return res.status(status).json({ error });
}

export function createRateLimiter({ windowMs = 60_000, max = 300, byAccount = false } = {}) {
  const buckets = new Map();

  return function rateLimit(req, res, next) {
    const now = Date.now();
    const key = (byAccount && req.account?.id) || req.ip || req.socket.remoteAddress || "unknown";
    let entry = buckets.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const resetEpoch = Math.ceil(entry.resetAt / 1000);

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(resetEpoch));

    // Prune expired buckets opportunistically to cap memory growth.
    if (buckets.size > 1000) {
      for (const [k, v] of buckets) {
        if (now >= v.resetAt) buckets.delete(k);
      }
    }

    if (entry.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return sendError(
        res,
        429,
        "RATE_LIMITED",
        "Terlalu banyak permintaan. Coba lagi beberapa saat lagi.",
      );
    }

    return next();
  };
}
