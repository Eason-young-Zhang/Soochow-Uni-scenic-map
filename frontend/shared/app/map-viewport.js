(function initMapViewportModule(global) {
  function isCompactLayout(width) {
    return Number(width) < 1080;
  }

  function createMapViewSnapshot({ lng, lat, zoom, now = Date.now() } = {}) {
    const nextLng = Number(lng);
    const nextLat = Number(lat);
    const nextZoom = Number(zoom);
    if (!Number.isFinite(nextLng) || !Number.isFinite(nextLat) || !Number.isFinite(nextZoom)) return null;
    return {
      lng: nextLng,
      lat: nextLat,
      zoom: nextZoom,
      ts: now
    };
  }

  function validateMapViewSnapshot(data, { maxAgeMs = 1000 * 60 * 60 * 24 * 14, now = Date.now() } = {}) {
    const snapshot = createMapViewSnapshot({
      lng: data && data.lng,
      lat: data && data.lat,
      zoom: data && data.zoom,
      now: Number(data && data.ts) || 0
    });
    if (!snapshot) return null;
    if (Math.abs(snapshot.lng) > 180 || Math.abs(snapshot.lat) > 90) return null;
    if (snapshot.zoom < 3 || snapshot.zoom > 22) return null;
    if (!snapshot.ts || now - snapshot.ts > maxAgeMs) return null;
    return snapshot;
  }

  global.MapViewportModule = {
    createMapViewSnapshot,
    isCompactLayout,
    validateMapViewSnapshot
  };
})(window);
