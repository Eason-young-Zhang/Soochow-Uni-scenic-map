(function initSharedFrontendDataApp(global) {
  const apiClient = global.SharedFrontendApiClient;

  async function loadMapData(options) {
    const apiBase = options && options.apiBase;

    if (!apiClient) {
      throw new Error("frontend api client unavailable");
    }

    const [flowersResult, fencesResult] = await Promise.all([
      apiClient.fetchMapLiteFlowers(apiBase),
      apiClient.fetchFences(apiBase)
    ]);

    return {
      flowersResult,
      fencesResult
    };
  }

  function loadFlowerDetail(options) {
    const apiBase = options && options.apiBase;
    const flowerId = options && options.flowerId;

    if (!apiClient) {
      throw new Error("frontend api client unavailable");
    }

    return apiClient.fetchFlowerDetail(apiBase, flowerId);
  }

  function loadWeatherCurrent(options) {
    const apiBase = options && options.apiBase;

    if (!apiClient) {
      throw new Error("frontend api client unavailable");
    }

    return apiClient.fetchWeatherCurrent(apiBase);
  }

  global.SharedFrontendDataApp = {
    loadFlowerDetail,
    loadMapData,
    loadRemoteAppData: loadMapData,
    loadFlowerTypes: ({ apiBase }) => apiClient.fetchFlowerTypes(apiBase),
    loadWeatherSummary: loadWeatherCurrent,
    loadWeatherCurrent
  };
})(window);
