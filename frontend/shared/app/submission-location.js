(function initSubmissionLocationModule(global) {
  function createLocationMeta({ coords, previous, confirmed = false } = {}) {
    const lng = Number(coords && coords.lng);
    const lat = Number(coords && coords.lat);
    return {
      coords: Number.isFinite(lng) && Number.isFinite(lat)
        ? {
          lng,
          lat,
          source: String((coords && coords.source) || "map-center").trim() || "map-center"
        }
        : null,
      compressedEstimate: previous && previous.compressedEstimate ? previous.compressedEstimate : null,
      thumbnailEstimate: previous && previous.thumbnailEstimate ? previous.thumbnailEstimate : null,
      imageVariants: previous && previous.imageVariants ? previous.imageVariants : null,
      formatNotice: previous && previous.formatNotice ? previous.formatNotice : "",
      confirmed: Boolean(confirmed)
    };
  }

  function isManualLocationSource(source) {
    return source === "manual-map" || source === "manual-adjust" || source === "manual-drag";
  }

  function shouldRequireLocationConfirmation(meta) {
    return !(meta && meta.coords && meta.confirmed);
  }

  global.SubmissionLocationModule = {
    createLocationMeta,
    isManualLocationSource,
    shouldRequireLocationConfirmation
  };
})(window);
