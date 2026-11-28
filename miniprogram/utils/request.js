const env = require("../config/env");

function joinUrl(base, path) {
  const normalizedBase = String(base || "").replace(/\/+$/, "");
  const normalizedPath = String(path || "").startsWith("/") ? path : `/${path || ""}`;
  return `${normalizedBase}${normalizedPath}`;
}

function buildErrorMessage(error, fallback) {
  if (!error) return fallback || "网络请求失败";
  const rawMessage = String(error.errMsg || error.message || "");
  if (/timeout/i.test(rawMessage)) return "请求超时，请确认本地后端已启动并可访问";
  if (error.message) return error.message;
  if (error.errMsg) return error.errMsg;
  return fallback || "网络请求失败";
}

function request(options) {
  const method = String(options.method || "GET").toUpperCase();
  const path = options.path || "/";
  const data = options.data || {};
  const header = options.header || {};

  if (env.USE_CLOUD_CONTAINER) {
    return requestByCloudContainer({ method, path, data, header });
  }

  return requestByHttp({ method, path, data, header });
}

function requestByHttp({ method, path, data, header }) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: joinUrl(env.API_BASE_URL, path),
      method,
      data,
      header,
      timeout: env.REQUEST_TIMEOUT_MS || 12000,
      success(response) {
        const statusCode = Number(response.statusCode);
        if (statusCode >= 200 && statusCode < 300) {
          resolve(response.data);
          return;
        }
        const message = response.data && response.data.message
          ? response.data.message
          : `接口返回 ${statusCode}`;
        reject(new Error(message));
      },
      fail(error) {
        reject(new Error(buildErrorMessage(error, "无法连接后端服务")));
      }
    });
  });
}

function requestByCloudContainer({ method, path, data, header }) {
  if (!wx.cloud || typeof wx.cloud.callContainer !== "function") {
    return Promise.reject(new Error("当前基础库不支持云托管调用"));
  }
  if (!env.CLOUD_SERVICE_NAME) {
    return Promise.reject(new Error("未配置云托管服务名"));
  }

  return wx.cloud.callContainer({
    path,
    method,
    data,
    header: {
      ...header,
      "X-WX-SERVICE": env.CLOUD_SERVICE_NAME
    }
  }).then((response) => {
    const statusCode = Number(response.statusCode || response.status);
    if (!statusCode || (statusCode >= 200 && statusCode < 300)) {
      return response.data;
    }
    const message = response.data && response.data.message
      ? response.data.message
      : `云托管接口返回 ${statusCode}`;
    throw new Error(message);
  });
}

function toAbsoluteUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value) || /^wxfile:\/\//i.test(value)) return value;
  return joinUrl(env.API_BASE_URL, value);
}

module.exports = {
  request,
  toAbsoluteUrl
};
