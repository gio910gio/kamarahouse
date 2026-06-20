const queryCache = new Map();

export function cachedQuery(key, loader, { force = false, ttlMs = 30_000 } = {}) {
  const now = Date.now();
  const cached = queryCache.get(key);

  if (cached?.promise) {
    return cached.promise;
  }

  if (!force && cached?.value !== undefined && cached.expiresAt > now) {
    return Promise.resolve(cached.value);
  }

  const entry = cached || {};
  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (!value?.error) {
        entry.value = value;
        entry.expiresAt = Date.now() + ttlMs;
      }
      return value;
    })
    .finally(() => {
      entry.promise = null;
    });

  entry.promise = promise;
  queryCache.set(key, entry);
  return promise;
}

export function invalidateQueryCache(keyPrefix) {
  for (const key of queryCache.keys()) {
    if (key === keyPrefix || key.startsWith(`${keyPrefix}:`)) {
      queryCache.delete(key);
    }
  }
}
