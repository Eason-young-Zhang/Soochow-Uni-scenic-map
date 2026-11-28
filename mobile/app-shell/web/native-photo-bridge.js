(function initNativePhotoBridge(global) {
  function getCapacitor() {
    return global.Capacitor || null;
  }

  function getNativePhotoPlugin() {
    const capacitor = getCapacitor();
    return capacitor && capacitor.Plugins ? capacitor.Plugins.NativePhoto : null;
  }

  function isAvailable() {
    const plugin = getNativePhotoPlugin();
    return Boolean(plugin && typeof plugin.pickImageWithMetadata === "function");
  }

  function normalizeGps(raw) {
    if (!raw || raw.lat == null || raw.lng == null || raw.lat === "" || raw.lng === "") return null;
    const lat = Number(raw.lat);
    const lng = Number(raw && raw.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng, source: "native-photo-location" };
  }

  async function fileFromNativeResult(result) {
    const capacitor = getCapacitor();
    const fileUri = String(result && result.fileUri || "").trim();
    if (!fileUri) {
      throw new Error("原生相册没有返回可读取图片。");
    }
    const webUrl = capacitor && typeof capacitor.convertFileSrc === "function"
      ? capacitor.convertFileSrc(fileUri)
      : fileUri;
    const response = await fetch(webUrl);
    if (!response.ok) {
      throw new Error("无法读取原生相册临时图片。");
    }
    const blob = await response.blob();
    const fileName = String(result.fileName || "native-photo.jpg").trim() || "native-photo.jpg";
    const mimeType = String(result.mimeType || blob.type || "image/jpeg").trim();
    return new File([blob], fileName, {
      type: mimeType,
      lastModified: Date.now()
    });
  }

  async function pickImageWithMetadata() {
    const plugin = getNativePhotoPlugin();
    if (!plugin || typeof plugin.pickImageWithMetadata !== "function") {
      throw new Error("当前 App 未启用原生相册元数据桥接。");
    }
    const result = await plugin.pickImageWithMetadata();
    const rawItems = Array.isArray(result && result.items) && result.items.length ? result.items.slice(0, 3) : [result];
    let files;
    try {
      // Wait for every read before releasing files, even if one read fails.
      const reads = await Promise.allSettled(rawItems.map(fileFromNativeResult));
      const failure = reads.find(read => read.status === "rejected");
      if (failure) throw failure.reason;
      files = reads.map(read => read.value);
    } finally {
      if (typeof plugin.releaseTemporaryImages === "function") {
        try { await plugin.releaseTemporaryImages({fileNames: rawItems.map(item => item && item.fileName).filter(Boolean)}); }
        catch { console.warn("Native photo temporary files will be reclaimed by expiry cleanup."); }
      }
    }
    const firstItem = rawItems[0] || result;
    const coords = normalizeGps(firstItem && firstItem.gps);
    return {
      file: files[0],
      files,
      metadata: firstItem || {},
      items: rawItems,
      coords,
      capturedAt: firstItem && firstItem.capturedAt ? String(firstItem.capturedAt) : "",
      source: "native-photo-location"
    };
  }

  global.NativePhotoBridge = {
    isAvailable,
    pickImageWithMetadata
  };
})(window);
