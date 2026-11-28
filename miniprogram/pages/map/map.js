const api = require("../../utils/api");
const { normalizeFlower, normalizeFlowers } = require("../../utils/flower-adapter");
const { flowersToMarkers } = require("../../utils/marker-adapter");
const { CAMPUS_CENTER, DEFAULT_SCALE, FALLBACK_FLOWER_TYPES, MONTH_OPTIONS } = require("../../utils/constants");
const { formatDateTime, getCurrentMonth, getFreshnessText } = require("../../utils/date");

function buildTypeMap(types) {
  return (Array.isArray(types) && types.length ? types : FALLBACK_FLOWER_TYPES).reduce((map, item) => {
    const key = item.typeKey || item.type || "";
    if (!key) return map;
    map[key] = {
      label: item.label || key,
      color: item.color || "#d48a96"
    };
    return map;
  }, {});
}

function applyTypeInfo(flowers, typeMap) {
  return flowers.map((flower) => {
    const typeInfo = typeMap[flower.type] || typeMap.other || {};
    return {
      ...flower,
      typeLabel: typeInfo.label || flower.typeLabel || flower.type,
      markerColor: flower.markerColor || typeInfo.color || "#d48a96"
    };
  });
}

function normalizeToken(value) {
  return String(value || "").trim().toLowerCase();
}

function colorToRgba(color, alpha) {
  const value = String(color || "").trim();
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (!hex) return "rgba(169,93,118,0.12)";
  const raw = hex[1];
  const red = parseInt(raw.slice(0, 2), 16);
  const green = parseInt(raw.slice(2, 4), 16);
  const blue = parseInt(raw.slice(4, 6), 16);
  return `rgba(${red},${green},${blue},${alpha})`;
}

const SEASON_THEME_TOKENS = {
  spring: {
    brand: "#a95d76",
    brandStrong: "#8b4760",
    accent: "#e4c76a",
    muted: "#7d6a61",
    panel: "rgba(255,252,248,0.94)",
    panelBorder: "rgba(169,93,118,0.34)",
    soft: "rgba(169,93,118,0.12)"
  },
  summer: {
    brand: "#138b8f",
    brandStrong: "#0e6a6d",
    accent: "#2ab79b",
    muted: "#4f6e68",
    panel: "rgba(246,253,251,0.94)",
    panelBorder: "rgba(19,139,143,0.34)",
    soft: "rgba(19,139,143,0.12)"
  },
  autumn: {
    brand: "#d06b1f",
    brandStrong: "#a65215",
    accent: "#ef9a36",
    muted: "#846247",
    panel: "rgba(255,250,243,0.94)",
    panelBorder: "rgba(208,107,31,0.34)",
    soft: "rgba(208,107,31,0.13)"
  },
  winter: {
    brand: "#566472",
    brandStrong: "#424d58",
    accent: "#7f93a3",
    muted: "#667581",
    panel: "rgba(248,251,253,0.94)",
    panelBorder: "rgba(86,100,114,0.32)",
    soft: "rgba(86,100,114,0.12)"
  }
};

Page({
  data: {
    loading: true,
    refreshing: false,
    errorMessage: "",
    emptyMessage: "",
    noSourceData: false,
    allFlowers: [],
    flowers: [],
    markers: [],
    filterTypes: [],
    selectedTypes: [],
    // 用户是否手动改过图层选择；为 true 时刷新保留“全不选”等显式状态。
    typesTouched: false,
    currentMonth: getCurrentMonth(),
    monthOptions: MONTH_OPTIONS,
    activeId: null,
    selectedFlower: null,
    detailLoading: false,
    weatherLoading: false,
    weatherSummary: "天气同步中",
    weatherDetail: "使用后端缓存天气",
    weatherError: "",
    mapCenter: CAMPUS_CENTER,
    scale: DEFAULT_SCALE,
    showLocation: false,
    mobileMenuOpen: false,
    layerCollapsed: true,
    detailCollapsed: true,
    locateCache: false,
    listViewMode: "list",
    filterSummary: "图层加载中",
    resultSummary: "正在加载花点...",
    sourceSummary: "后端数据",
    seasonKey: "spring",
    themeColor: SEASON_THEME_TOKENS.spring.brand,
    themeStrongColor: SEASON_THEME_TOKENS.spring.brandStrong,
    themeAccentColor: SEASON_THEME_TOKENS.spring.accent,
    themePanelColor: SEASON_THEME_TOKENS.spring.panel,
    themePanelBorderColor: SEASON_THEME_TOKENS.spring.panelBorder,
    themeSoftColor: SEASON_THEME_TOKENS.spring.soft,
    topControlPx: 92,
    weatherControlPx: 170,
    stateControlPx: 242
  },

  onLoad() {
    this.setupChromeLayout();
    this.mapContext = wx.createMapContext("mainMap", this);
    this.loadMapData();
    this.loadWeatherData();
  },

  setupChromeLayout() {
    let topControlPx = 92;
    try {
      const menuRect = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null;
      const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      if (menuRect && menuRect.bottom) {
        topControlPx = Math.ceil(menuRect.bottom + 12);
      } else {
        topControlPx = Math.ceil((windowInfo.statusBarHeight || 24) + 60);
      }
    } catch (error) {
      topControlPx = 92;
    }
    this.setData({
      topControlPx,
      weatherControlPx: topControlPx + 78,
      stateControlPx: topControlPx + 150
    });
  },

  onPullDownRefresh() {
    Promise.all([
      this.loadMapData({ refreshing: true }),
      this.loadWeatherData({ silent: true })
    ]).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  async loadMapData(options = {}) {
    const refreshing = Boolean(options.refreshing);
    this.setData({
      loading: !refreshing,
      refreshing,
      errorMessage: "",
      emptyMessage: refreshing ? this.data.emptyMessage : "",
      sourceSummary: "后端数据"
    });

    try {
      const [flowersResult, flowerTypesResult] = await Promise.all([
        api.getFlowers(),
        api.getFlowerTypes().catch(() => ({ items: FALLBACK_FLOWER_TYPES }))
      ]);
      const remoteTypes = Array.isArray(flowerTypesResult.items) && flowerTypesResult.items.length
        ? flowerTypesResult.items
        : FALLBACK_FLOWER_TYPES;
      const typeMap = buildTypeMap(remoteTypes);
      const allFlowers = applyTypeInfo(normalizeFlowers(flowersResult.items), typeMap)
        .map((item) => this.decorateFlowerForView(item));
      const filterTypes = this.buildFilterTypes(remoteTypes, allFlowers);
      const selectedTypes = this.data.typesTouched
        ? this.data.selectedTypes.filter((type) => filterTypes.some((item) => item.typeKey === type))
        : filterTypes.map((item) => item.typeKey);
      const currentMonth = this.resolveInitialMonth({
        allFlowers,
        filterTypes,
        selectedTypes,
        preferredMonth: this.data.currentMonth
      });
      const nextState = this.buildFilteredState({
        allFlowers,
        filterTypes,
        selectedTypes,
        currentMonth,
        requestedActiveId: this.data.activeId
      });

      this.setData({
        ...nextState,
        allFlowers,
        filterTypes: this.decorateFilterTypes(filterTypes, selectedTypes),
        selectedTypes,
        currentMonth,
        seasonKey: this.getSeasonKey(currentMonth),
        ...this.getThemeTokens(currentMonth),
        detailCollapsed: true,
        loading: false,
        refreshing: false,
        noSourceData: !allFlowers.length,
        errorMessage: "",
        sourceSummary: "后端数据",
        filterSummary: this.buildFilterSummary(selectedTypes, currentMonth)
      });

      if (nextState.selectedFlower) {
        this.loadSelectedFlowerDetail(nextState.selectedFlower.id);
      } else {
        this.setData({ detailLoading: false });
      }
    } catch (error) {
      const message = error && error.message ? error.message : "花点数据加载失败";
      this.setData({
        loading: false,
        refreshing: false,
        errorMessage: message,
        emptyMessage: "",
        noSourceData: false,
        resultSummary: "加载失败",
        sourceSummary: "后端暂不可用"
      });
      wx.showToast({
        title: "花点加载失败",
        icon: "none"
      });
    }
  },

  decorateFlowerForView(flower) {
    if (!flower) return null;
    const sourceText = this.getSourceText(flower);
    return {
      ...flower,
      sourceText,
      recordTimeText: formatDateTime(flower.recordTime),
      freshnessText: getFreshnessText(flower.recordTime),
      locationSourceText: this.getLocationSourceText(flower.locationSource),
      primaryImage: flower.cardUrl || flower.coverImageUrl || flower.thumbnailUrl || "",
      hasImage: Boolean(flower.cardUrl || flower.coverImageUrl || flower.thumbnailUrl),
      displayTags: this.buildDisplayTags(flower),
      phenologyText: flower.phenologySummary && flower.phenologySummary.predictedText
        ? flower.phenologySummary.predictedText
        : "预测待补充",
      phenologyTimelineText: flower.phenologySummary && flower.phenologySummary.timelineText
        ? flower.phenologySummary.timelineText
        : "花期预演待补充",
      phenologyForecastText: flower.phenologySummary && flower.phenologySummary.forecastText
        ? flower.phenologySummary.forecastText
        : ""
    };
  },

  async loadWeatherData(options = {}) {
    this.setData({
      weatherLoading: !options.silent,
      weatherError: ""
    });
    try {
      const result = await api.getWeatherCurrent();
      const weather = result && result.data ? result.data : result;
      this.setData({
        ...this.buildWeatherState(weather),
        weatherLoading: false,
        weatherError: ""
      });
    } catch (error) {
      this.setData({
        weatherLoading: false,
        weatherSummary: "天气待同步",
        weatherDetail: "后端天气缓存暂不可用",
        weatherError: error && error.message ? error.message : "天气同步失败"
      });
    }
  },

  buildWeatherState(weather) {
    if (!weather || typeof weather !== "object") {
      return {
        weatherSummary: "天气待同步",
        weatherDetail: "后端天气缓存暂不可用"
      };
    }
    const city = weather.city || "苏州";
    const text = weather.weather || "天气待补充";
    const temperature = weather.temperature ? `${weather.temperature}°C` : "";
    const wind = weather.windDirection && weather.windPower
      ? `${weather.windDirection}风 ${weather.windPower}级`
      : "";
    const humidity = weather.humidity ? `湿度 ${weather.humidity}%` : "";
    const stale = weather.stale ? "缓存" : "";
    const summaryParts = [city, text, temperature].filter(Boolean);
    const detailParts = [wind, humidity, stale].filter(Boolean);
    return {
      weatherSummary: summaryParts.join(" · ") || "天气待同步",
      weatherDetail: detailParts.join(" · ") || "使用后端缓存天气"
    };
  },

  buildDisplayTags(flower) {
    const tags = Array.isArray(flower.flowerTags) ? flower.flowerTags : [];
    const merged = [flower.typeLabel].concat(tags)
      .map((tag) => String(tag || "").trim())
      .filter(Boolean);
    return Array.from(new Set(merged)).slice(0, 6);
  },

  buildFilterTypes(types, flowers) {
    const usedTypes = new Set((flowers || []).map((flower) => flower.type).filter(Boolean));
    const source = Array.isArray(types) && types.length ? types : FALLBACK_FLOWER_TYPES;
    const normalized = source
      .filter((item) => item && item.isActive !== false)
      .map((item) => ({
        typeKey: item.typeKey || item.type || "",
        label: item.label || item.typeKey || item.type || "未分类",
        color: item.color || "#a95d76",
        aliases: Array.isArray(item.aliases) ? item.aliases : []
      }))
      .filter((item) => item.typeKey);
    const known = new Set(normalized.map((item) => item.typeKey));
    usedTypes.forEach((type) => {
      if (!known.has(type)) {
        normalized.push({
          typeKey: type,
          label: type,
          color: "#6f7f8d",
          aliases: []
        });
      }
    });
    return normalized;
  },

  decorateFilterTypes(filterTypes, selectedTypes) {
    const selected = new Set(selectedTypes || []);
    return (filterTypes || []).map((item) => ({
      ...item,
      displayLabel: this.getCompactTypeLabel(item.label || item.typeKey),
      selected: selected.has(item.typeKey),
      chipBackground: selected.has(item.typeKey) ? item.color : colorToRgba(item.color, 0.16),
      chipBorderColor: selected.has(item.typeKey) ? item.color : colorToRgba(item.color, 0.38),
      chipTextColor: selected.has(item.typeKey) ? "#ffffff" : item.color
    }));
  },

  getCompactTypeLabel(label) {
    const value = String(label || "").trim();
    if (!value) return "其它";
    if (value.includes("不确定")) return "其它";
    if (value.length > 4) return value.slice(0, 4);
    return value;
  },

  buildAliasMap(filterTypes) {
    const aliasMap = new Map();
    (filterTypes || []).forEach((item) => {
      aliasMap.set(normalizeToken(item.typeKey), item.typeKey);
      aliasMap.set(normalizeToken(item.label), item.typeKey);
      (item.aliases || []).forEach((alias) => {
        aliasMap.set(normalizeToken(alias), item.typeKey);
      });
    });
    return aliasMap;
  },

  flowerMatchesFilters(flower, selectedTypes, currentMonth, filterTypes) {
    const selected = new Set(selectedTypes || []);
    if (!selected.size) return false;
    const aliasMap = this.buildAliasMap(filterTypes);
    const primaryType = aliasMap.get(normalizeToken(flower.type)) || flower.type;
    const tagTypes = (flower.flowerTags || []).map((tag) => aliasMap.get(normalizeToken(tag)) || normalizeToken(tag));
    const typeMatched = selected.has(primaryType) || tagTypes.some((type) => selected.has(type));
    const monthMatched = !Array.isArray(flower.months) || !flower.months.length || flower.months.includes(Number(currentMonth));
    return typeMatched && monthMatched;
  },

  buildFilteredState({ allFlowers, filterTypes, selectedTypes, currentMonth, requestedActiveId }) {
    const visibleFlowers = (allFlowers || []).filter((flower) => (
      this.flowerMatchesFilters(flower, selectedTypes, currentMonth, filterTypes)
    ));
    const requestedId = Number(requestedActiveId);
    const activeId = requestedId && visibleFlowers.some((item) => Number(item.id) === requestedId)
      ? requestedId
      : null;
    const selectedFlower = activeId
      ? visibleFlowers.find((item) => Number(item.id) === Number(activeId))
      : null;
    const mapCenter = selectedFlower
      ? { longitude: selectedFlower.longitude, latitude: selectedFlower.latitude }
      : this.data.mapCenter || CAMPUS_CENTER;
    const selectedCount = (selectedTypes || []).length;
    const emptyMessage = this.buildEmptyMessage({
      visibleCount: visibleFlowers.length,
      totalCount: (allFlowers || []).length,
      selectedCount,
      currentMonth
    });

    return {
      flowers: visibleFlowers,
      markers: flowersToMarkers(visibleFlowers, { activeId }),
      activeId,
      selectedFlower: selectedFlower || null,
      mapCenter,
      emptyMessage,
      resultSummary: `${visibleFlowers.length} / ${(allFlowers || []).length} 个结果 · ${currentMonth}月 · ${selectedCount} 个图层开启`
    };
  },

  buildFilterSummary(selectedTypes, currentMonth) {
    const count = Array.isArray(selectedTypes) ? selectedTypes.length : 0;
    return `${currentMonth}月 · ${count} 个图层`;
  },

  getSeasonKey(month) {
    const value = Number(month);
    if (value >= 3 && value <= 5) return "spring";
    if (value >= 6 && value <= 8) return "summer";
    if (value >= 9 && value <= 11) return "autumn";
    return "winter";
  },

  getThemeTokens(month) {
    const season = this.getSeasonKey(month);
    const tokens = SEASON_THEME_TOKENS[season] || SEASON_THEME_TOKENS.spring;
    return {
      themeColor: tokens.brand,
      themeStrongColor: tokens.brandStrong,
      themeAccentColor: tokens.accent,
      themePanelColor: tokens.panel,
      themePanelBorderColor: tokens.panelBorder,
      themeSoftColor: tokens.soft
    };
  },

  resolveInitialMonth({ allFlowers, filterTypes, selectedTypes, preferredMonth }) {
    const preferred = Number(preferredMonth);
    const hasPreferredResult = (allFlowers || []).some((flower) => (
      this.flowerMatchesFilters(flower, selectedTypes, preferred, filterTypes)
    ));
    if (hasPreferredResult) return preferred;

    const months = Array.from(new Set((allFlowers || []).flatMap((flower) => (
      Array.isArray(flower.months) ? flower.months : []
    )))).filter((month) => Number.isInteger(month) && month >= 1 && month <= 12);
    if (!months.length) return preferred;
    const current = getCurrentMonth();
    return months.sort((a, b) => Math.abs(a - current) - Math.abs(b - current))[0];
  },

  buildEmptyMessage({ visibleCount, totalCount, selectedCount, currentMonth }) {
    if (visibleCount > 0) return "";
    if (!totalCount) return "当前后端没有可显示的正式花点。";
    if (!selectedCount) return "当前没有启用任何花种图层。可以全选花种恢复显示。";
    return `当前 ${currentMonth} 月与已启用花种组合下暂无花点。可以切换月份或放宽花种筛选。`;
  },

  applyFilters(partial = {}) {
    const selectedTypes = partial.selectedTypes || this.data.selectedTypes;
    const currentMonth = partial.currentMonth || this.data.currentMonth;
    const filterTypes = this.data.filterTypes;
    const nextState = this.buildFilteredState({
      allFlowers: this.data.allFlowers,
      filterTypes,
      selectedTypes,
      currentMonth,
      requestedActiveId: this.data.activeId
    });
    this.setData({
      ...nextState,
      selectedTypes,
      currentMonth,
      seasonKey: this.getSeasonKey(currentMonth),
      ...this.getThemeTokens(currentMonth),
      filterTypes: this.decorateFilterTypes(filterTypes, selectedTypes),
      filterSummary: this.buildFilterSummary(selectedTypes, currentMonth)
    });
    if (nextState.selectedFlower) {
      this.loadSelectedFlowerDetail(nextState.selectedFlower.id);
    } else {
      this.setData({ detailLoading: false });
    }
  },

  getSourceText(flower) {
    if (!flower) return "来源待补充";
    if (flower.sourceKind === "submission-approved" || flower.reviewStatus === "approved") return "审核通过";
    if (flower.sourceKind === "seed") return "秋景图标注";
    if (flower.sourceKind === "admin") return "后台维护";
    return "正式花点";
  },

  getLocationSourceText(source) {
    if (source === "native-photo-location") return "App 系统相册位置";
    if (source === "exif") return "图片 EXIF GPS";
    if (source === "geolocation") return "浏览器定位";
    if (source === "manual-map") return "手动选点";
    if (source === "manual-adjust" || source === "manual-drag") return "手动修正";
    if (source === "map-center") return "地图中心兜底";
    if (source === "admin") return "后台维护";
    if (source === "seed") return "秋景图资料";
    return "定位来源待补充";
  },

  handleMarkerTap(event) {
    const markerId = event.detail && event.detail.markerId;
    if (!markerId) return;
    this.selectFlower(markerId, { pan: true, expandDetail: false });
  },

  handleCardTap(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    this.closeMobileMenu();
    this.selectFlower(id, { pan: true, expandDetail: false });
  },

  selectFlower(id, options = {}) {
    const flower = this.data.flowers.find((item) => Number(item.id) === Number(id));
    if (!flower) return;
    const activeId = Number(flower.id);
    const mapCenter = options.pan
      ? { longitude: flower.longitude, latitude: flower.latitude }
      : this.data.mapCenter;

    this.setData({
      activeId,
      selectedFlower: this.decorateFlowerForView(flower),
      markers: flowersToMarkers(this.data.flowers, { activeId }),
      mapCenter,
      scale: options.pan ? Math.max(this.data.scale, 17) : this.data.scale,
      detailCollapsed: options.expandDetail === true ? false : true
    });
    this.loadSelectedFlowerDetail(activeId);
  },

  async loadSelectedFlowerDetail(id) {
    if (!id) return;
    const request = {};
    this.activeDetailRequest = request;
    this.setData({ detailLoading: true });
    try {
      const detail = normalizeFlower(await api.getFlowerDetail(id));
      if (this.activeDetailRequest !== request || Number(this.data.activeId) !== Number(id)) return;
      const merged = this.decorateFlowerForView({
        ...this.data.flowers.find((item) => Number(item.id) === Number(id)),
        ...detail
      });
      const flowers = this.data.flowers.map((item) => (
        Number(item.id) === Number(id) ? merged : item
      ));
      const allFlowers = this.data.allFlowers.map((item) => (
        Number(item.id) === Number(id) ? merged : item
      ));
      this.setData({
        allFlowers,
        flowers,
        selectedFlower: merged
      });
    } catch (error) {
      // Keep the map-list record when its detail is unavailable.
    } finally {
      if (this.activeDetailRequest === request) this.setData({ detailLoading: false });
    }
  },

  recenterCampus() {
    this.setData({
      mapCenter: CAMPUS_CENTER,
      scale: DEFAULT_SCALE,
      locateCache: false,
      mobileMenuOpen: false
    });
  },

  handleLocateOrReturn() {
    if (this.data.locateCache) {
      this.recenterCampus();
      return;
    }
    this.locateUser();
  },

  locateUser() {
    wx.getLocation({
      type: "gcj02",
      success: (location) => {
        this.setData({
          mapCenter: {
            longitude: location.longitude,
            latitude: location.latitude
          },
          scale: 17,
          showLocation: true,
          locateCache: true,
          mobileMenuOpen: false
        });
      },
      fail: () => {
        wx.showToast({
          title: "定位权限未开启",
          icon: "none"
        });
      }
    });
  },

  retryLoad() {
    this.loadMapData();
    this.loadWeatherData({ silent: true });
  },

  handleFilterChange(event) {
    const selectedTypes = event.detail && Array.isArray(event.detail.selectedTypes)
      ? event.detail.selectedTypes
      : [];
    this.setData({ typesTouched: true });
    this.applyFilters({ selectedTypes });
  },

  handleMonthChange(event) {
    const month = Number(event.detail && event.detail.month);
    if (!Number.isInteger(month) || month < 1 || month > 12) return;
    this.applyFilters({ currentMonth: month });
  },

  resetFilters() {
    const selectedTypes = this.data.filterTypes.map((item) => item.typeKey);
    const currentMonth = this.resolveInitialMonth({
      allFlowers: this.data.allFlowers,
      filterTypes: this.data.filterTypes,
      selectedTypes,
      preferredMonth: getCurrentMonth()
    });
    this.applyFilters({
      selectedTypes,
      currentMonth
    });
  },

  setListViewMode(event) {
    const mode = event.currentTarget.dataset.mode === "grid" ? "grid" : "list";
    this.setData({ listViewMode: mode });
  },

  previewSelectedImage(event) {
    const flower = this.data.selectedFlower;
    const urls = flower && Array.isArray(flower.imageUrls) ? flower.imageUrls : [];
    if (!urls.length) {
      wx.showToast({
        title: "当前花点暂无图片",
        icon: "none"
      });
      return;
    }
    const index = Number(event.detail && event.detail.index) || 0;
    wx.previewImage({
      urls,
      current: urls[Math.max(0, Math.min(index, urls.length - 1))]
    });
  },

  previewCardImage(event) {
    const id = event.currentTarget.dataset.id;
    const flower = this.data.flowers.find((item) => Number(item.id) === Number(id));
    const urls = flower && Array.isArray(flower.imageUrls) ? flower.imageUrls : [];
    if (!urls.length) return;
    wx.previewImage({
      urls,
      current: urls[0]
    });
  },

  focusNearestFlower() {
    if (!this.data.flowers.length) {
      wx.showToast({
        title: "暂无可定位花点",
        icon: "none"
      });
      return;
    }
    const fallback = () => this.applyNearestFlower(this.data.mapCenter || CAMPUS_CENTER);
    wx.getLocation({
      type: "gcj02",
      success: (location) => this.applyNearestFlower({ longitude: location.longitude, latitude: location.latitude }),
      fail: fallback
    });
  },

  distanceMeters(from, to) {
    const toRad = (value) => (Number(value) * Math.PI) / 180;
    const lat1 = toRad(from.latitude);
    const lat2 = toRad(to.latitude);
    const dLat = lat2 - lat1;
    const dLng = toRad(Number(to.longitude) - Number(from.longitude));
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
  },

  applyNearestFlower(origin) {
    const candidates = this.data.flowers.filter((flower) => (
      Number.isFinite(Number(flower.longitude)) && Number.isFinite(Number(flower.latitude))
    ));
    if (!candidates.length) {
      wx.showToast({ title: "暂无可定位花点", icon: "none" });
      return;
    }
    const target = candidates.reduce((best, flower) => {
      const distance = this.distanceMeters(origin, flower);
      return !best || distance < best.distance ? { flower, distance } : best;
    }, null).flower;
    this.closeMobileMenu();
    this.selectFlower(target.id, { pan: true, expandDetail: false });
  },

  openMobileMenu() {
    this.setData({ mobileMenuOpen: true });
  },

  closeMobileMenu() {
    this.setData({ mobileMenuOpen: false });
  },

  toggleDetailPanel() {
    this.setData({
      detailCollapsed: !this.data.detailCollapsed
    });
  },

  toggleLayerPanel() {
    this.setData({
      layerCollapsed: !this.data.layerCollapsed
    });
  },

  showUploadUnavailable() {
    wx.showToast({
      title: "投稿将在后续阶段开放",
      icon: "none"
    });
  },

  noop() {
  }
});
