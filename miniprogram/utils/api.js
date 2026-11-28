const { request } = require("./request");

function getHealth() {
  return request({
    path: "/api/health"
  });
}

function getFlowers() {
  return request({
    path: "/api/flowers?view=map-lite"
  });
}

function getFlowerDetail(id) {
  return request({
    path: `/api/flowers/${id}`
  });
}

function getFlowerTypes() {
  return request({
    path: "/api/flower-types?includeInactive=0"
  });
}

function getFences() {
  return request({
    path: "/api/fences"
  });
}

function getWeatherCurrent() {
  return request({
    path: "/api/weather/current"
  });
}

module.exports = {
  getFences,
  getFlowerDetail,
  getFlowers,
  getFlowerTypes,
  getHealth,
  getWeatherCurrent
};
