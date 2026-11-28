// P3 管理端 v2 API 客户端（后台会话鉴权，credentials: include）。
// 仅提供传输层；字段映射与界面接线在 SUDA-Admin.html 中按 USE_V2_ADMIN 开关逐步接入。
(function initSharedAdminApiClient(global) {
  function buildQuery(params) {
    const search = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") return;
      search.set(key, String(value));
    });
    const text = search.toString();
    return text ? `?${text}` : "";
  }

  async function requestJson(apiBase, path, options) {
    const response = await fetch(`${apiBase}${path}`, {
      credentials: "include",
      ...(options || {})
    });
    const contentType = String(response.headers.get("content-type") || "");
    const body = contentType.includes("application/json") ? await response.json() : null;
    if (!response.ok) {
      const nested = body && body.error;
      const error = new Error((nested && nested.message) || (body && body.message) || `HTTP_${response.status}`);
      error.status = response.status;
      error.code = (nested && nested.code) || (body && body.code) || "";
      error.body = body;
      throw error;
    }
    return body;
  }

  // GET /api/v2/admin/submissions?status=&kind=&cursor=&limit=
  function fetchQueue(apiBase, params) {
    return requestJson(apiBase, `/api/v2/admin/submissions${buildQuery(params)}`);
  }

  // GET /api/v2/admin/submissions/:id
  function fetchDetail(apiBase, id) {
    return requestJson(apiBase, `/api/v2/admin/submissions/${encodeURIComponent(id)}`);
  }

  // PATCH /api/v2/admin/submissions/:id  { version, changes }
  function patchSubmission(apiBase, id, options) {
    return requestJson(apiBase, `/api/v2/admin/submissions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: Number(options && options.version),
        changes: (options && options.changes) || {}
      })
    });
  }

  // POST /api/v2/admin/submissions/:id/actions
  // action = approve | reject | delete | restore | reopenObservation
  function postAction(apiBase, id, options) {
    const allowedKeys = ["version", "action", "reasonCode", "note", "publication", "flowerId", "targetVersion", "targetFlowerVersion"];
    const payload = {};
    allowedKeys.forEach((key) => {
      const value = options && options[key];
      if (value !== undefined && value !== null && value !== "") payload[key] = value;
    });
    return requestJson(apiBase, `/api/v2/admin/submissions/${encodeURIComponent(id)}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
  }

  // GET /api/v2/admin/review-events?targetType=&targetId=&actor=&cursor=&limit=
  function fetchReviewEvents(apiBase, params) {
    return requestJson(apiBase, `/api/v2/admin/review-events${buildQuery(params)}`);
  }

  // PATCH /api/v2/admin/flowers/:id  { version, changes }
  function patchFlower(apiBase, id, options) {
    return requestJson(apiBase, `/api/v2/admin/flowers/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: Number(options && options.version),
        changes: (options && options.changes) || {}
      })
    });
  }

  global.SharedAdminApiClient = {
    buildQuery,
    fetchDetail,
    fetchQueue,
    fetchReviewEvents,
    patchFlower,
    patchSubmission,
    postAction
  };
})(window);
