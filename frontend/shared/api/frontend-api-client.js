(function initSharedFrontendApiClient(global) {
  function toAbsoluteBackendUrl(apiBase, url) {
    if (!url) return "";
    if (/^https?:\/\//i.test(url)) return url;
    return `${apiBase}${url.startsWith("/") ? "" : "/"}${url}`;
  }

  async function requestJson(url, options) {
    const response = await fetch(url, options);
    const isJson = String(response.headers.get("content-type") || "").includes("application/json");
    const body = isJson ? await response.json() : null;

    if (!response.ok) {
      const nested = body && body.error;
      const message = (body && body.message) || (nested && nested.message) || `HTTP_${response.status}`;
      const error = new Error(message);
      error.status = response.status;
      error.body = body;
      error.code = (body && body.code) || (nested && nested.code) || "";
      throw error;
    }

    return body;
  }

  function fetchFlowerTypes(apiBase) {
    return requestJson(`${apiBase}/api/flower-types?includeInactive=0`);
  }

  function fetchMapLiteFlowers(apiBase) {
    return requestJson(`${apiBase}/api/flowers?view=map-lite`);
  }

  function fetchFlowerDetail(apiBase, flowerId) {
    return requestJson(`${apiBase}/api/flowers/${flowerId}`);
  }

  function fetchFences(apiBase) {
    return requestJson(`${apiBase}/api/fences`);
  }

  function fetchWeatherCurrent(apiBase) {
    return requestJson(`${apiBase}/api/weather/current`);
  }

  function createSubmission(apiBase, options) {
    const imageVariants = options && options.imageVariants;
    const payload = (options && options.payload) || {};
    const form = new FormData();
    const variantList = Array.isArray(imageVariants)
      ? imageVariants
      : (imageVariants ? [imageVariants] : []);

    variantList.slice(0, 3).forEach((variant, index) => {
      if (variant && variant.displayFile) {
        form.append("images", variant.displayFile, variant.displayFile.name || `display-${index + 1}.jpg`);
      }
      if (variant && variant.thumbnailFile) {
        form.append("thumbnails", variant.thumbnailFile, variant.thumbnailFile.name || `thumbnail-${index + 1}.jpg`);
      }
    });
    Object.entries(payload).forEach(([key, value]) => {
      form.append(key, String(value ?? ""));
    });

    return requestJson(`${apiBase}/api/submissions`, {
      method: "POST",
      body: form
    });
  }

  // v2 投稿：multipart，payload 为 JSON 字符串，images 只发展示图（不发客户端缩略图）。
  function createV2Submission(apiBase, options) {
    const imageVariants = options && options.imageVariants;
    const payload = (options && options.payload) || {};
    const form = new FormData();
    const variantList = Array.isArray(imageVariants)
      ? imageVariants
      : (imageVariants ? [imageVariants] : []);

    form.append("payload", JSON.stringify(payload));
    variantList.slice(0, 3).forEach((variant, index) => {
      if (variant && variant.displayFile) {
        form.append("images", variant.displayFile, variant.displayFile.name || `display-${index + 1}.jpg`);
      }
    });

    return requestJson(`${apiBase}/api/v2/submissions`, {
      method: "POST",
      body: form
    });
  }

  // v2 本人回执：凭证走 Authorization，不出现在 URL。
  function fetchSubmissionReceipt(apiBase, options) {
    const id = options && options.id;
    const receiptToken = String((options && options.receiptToken) || "");
    if (!id || !receiptToken) throw new Error("缺少投稿 ID 或凭证");
    return requestJson(`${apiBase}/api/v2/submissions/${encodeURIComponent(id)}/receipt`, {
      headers: { Authorization: `Bearer ${receiptToken}` }
    });
  }

  // v2 本人撤回：仅限尚未被运营处理的 pending，需携带 version。
  function withdrawSubmission(apiBase, options) {
    const id = options && options.id;
    const receiptToken = String((options && options.receiptToken) || "");
    if (!id || !receiptToken) throw new Error("缺少投稿 ID 或凭证");
    return requestJson(`${apiBase}/api/v2/submissions/${encodeURIComponent(id)}/withdraw`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${receiptToken}`
      },
      body: JSON.stringify({ version: Number((options && options.version) || 0) })
    });
  }

  global.SharedFrontendApiClient = {
    createSubmission,
    createV2Submission,
    fetchFences,
    fetchFlowerDetail,
    fetchFlowerTypes,
    fetchMapLiteFlowers,
    fetchSubmissionReceipt,
    fetchWeatherCurrent,
    requestJson,
    toAbsoluteBackendUrl,
    withdrawSubmission
  };
})(window);
