(function initFlowerDetailModule(global) {
  function captureScroll(container) {
    return {
      scrollTop: container ? Number(container.scrollTop || 0) : 0
    };
  }

  function restoreScroll(container, snapshot) {
    if (!container || !snapshot) return;
    container.scrollTop = Number(snapshot.scrollTop || 0);
  }

  function normalizeGalleryImages(item) {
    if (!item) return [];
    if (Array.isArray(item.images)) return item.images.filter(Boolean);
    return [item.imageUrl, item.cardUrl, item.thumbnailUrl].filter(Boolean);
  }

  global.FlowerDetailModule = {
    captureScroll,
    normalizeGalleryImages,
    restoreScroll
  };
})(window);
