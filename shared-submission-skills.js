(function initSharedSubmissionSkills(global) {
  function toTrimmedString(value) {
    return String(value || "").trim();
  }

  function isJpegLikeFile(file) {
    const name = String((file && file.name) || "").toLowerCase();
    const type = String((file && file.type) || "").toLowerCase();
    return type.includes("jpeg") || type.includes("jpg") || /\.(jpg|jpeg)$/.test(name);
  }

  function isHeicLikeFile(file) {
    const name = String((file && file.name) || "").toLowerCase();
    const type = String((file && file.type) || "").toLowerCase();
    return type.includes("heic") || type.includes("heif") || /\.(heic|heif)$/.test(name);
  }

  function readAscii(view, offset, length) {
    let result = "";
    for (let i = 0; i < length; i += 1) {
      result += String.fromCharCode(view.getUint8(offset + i));
    }
    return result;
  }

  function parseExifGps(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xFFD8) return null;
    let offset = 2;
    while (offset < view.byteLength) {
      const marker = view.getUint16(offset);
      offset += 2;
      if (marker === 0xFFE1) {
        const exifStart = offset + 2;
        if (readAscii(view, exifStart, 6) !== "Exif\u0000\u0000") return null;
        const tiffOffset = exifStart + 6;
        const littleEndian = readAscii(view, tiffOffset, 2) === "II";
        const readUint16 = (localOffset) => view.getUint16(localOffset, littleEndian);
        const readUint32 = (localOffset) => view.getUint32(localOffset, littleEndian);
        const readRational = (localOffset) => {
          const numerator = readUint32(localOffset);
          const denominator = readUint32(localOffset + 4);
          return denominator ? numerator / denominator : 0;
        };
        if (readUint16(tiffOffset + 2) !== 0x002A) return null;
        const ifd0Offset = tiffOffset + readUint32(tiffOffset + 4);
        const entryCount = readUint16(ifd0Offset);
        let gpsOffset = null;
        for (let i = 0; i < entryCount; i += 1) {
          const entryOffset = ifd0Offset + 2 + i * 12;
          if (readUint16(entryOffset) === 0x8825) {
            gpsOffset = tiffOffset + readUint32(entryOffset + 8);
            break;
          }
        }
        if (!gpsOffset) return null;
        const gpsEntryCount = readUint16(gpsOffset);
        let latRef = null;
        let lngRef = null;
        let latValues = null;
        let lngValues = null;
        for (let i = 0; i < gpsEntryCount; i += 1) {
          const entryOffset = gpsOffset + 2 + i * 12;
          const tag = readUint16(entryOffset);
          const type = readUint16(entryOffset + 2);
          const count = readUint32(entryOffset + 4);
          const valueOffset = entryOffset + 8;
          let actualOffset = readUint32(valueOffset);
          actualOffset = type === 2 && count <= 4 ? valueOffset : tiffOffset + actualOffset;
          if (tag === 1) latRef = String.fromCharCode(view.getUint8(actualOffset));
          if (tag === 3) lngRef = String.fromCharCode(view.getUint8(actualOffset));
          if (tag === 2 && count >= 3) latValues = [readRational(actualOffset), readRational(actualOffset + 8), readRational(actualOffset + 16)];
          if (tag === 4 && count >= 3) lngValues = [readRational(actualOffset), readRational(actualOffset + 8), readRational(actualOffset + 16)];
        }
        if (!latRef || !lngRef || !latValues || !lngValues) return null;
        const lat = latValues[0] + latValues[1] / 60 + latValues[2] / 3600;
        const lng = lngValues[0] + lngValues[1] / 60 + lngValues[2] / 3600;
        return {
          lat: latRef === "S" ? -lat : lat,
          lng: lngRef === "W" ? -lng : lng
        };
      }
      if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) break;
      const size = view.getUint16(offset);
      offset += size;
    }
    return null;
  }

  async function extractGpsFromFile(file) {
    try {
      if (!isJpegLikeFile(file)) return null;
      const buffer = await file.arrayBuffer();
      return parseExifGps(buffer);
    } catch (error) {
      return null;
    }
  }

  function getCurrentPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("浏览器不支持定位"));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => resolve({
          lng: position.coords.longitude,
          lat: position.coords.latitude
        }),
        reject,
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }

  async function resolveLocation(options) {
    const file = options && options.file;
    const getFallbackCoordinates = options && options.getFallbackCoordinates;
    const exif = await extractGpsFromFile(file);
    if (exif) {
      return { ...exif, source: "exif" };
    }
    try {
      const geo = await getCurrentPosition();
      return { ...geo, source: "geolocation" };
    } catch (error) {
      const fallback = typeof getFallbackCoordinates === "function"
        ? await getFallbackCoordinates()
        : null;
      if (fallback && Number.isFinite(Number(fallback.lng)) && Number.isFinite(Number(fallback.lat))) {
        return { lng: Number(fallback.lng), lat: Number(fallback.lat), source: "map-center" };
      }
      throw error;
    }
  }

  function buildImageFormatNotice(file, exifFound) {
    if (isHeicLikeFile(file)) {
      return exifFound
        ? "HEIC 已成功读到位置信息。"
        : "当前纯前端版本不能稳定解析 HEIC 的 EXIF；如果浏览器定位被拒，会自动回落到地图中心。";
    }
    return "";
  }

  function buildUnsupportedImageNotice(file) {
    if (isHeicLikeFile(file)) {
      return "当前浏览器无法稳定处理 HEIC 图片，已保留投稿点位和文字信息。若需要图片预览与持久化，建议先转成 JPG 后重新上传。";
    }
    return "当前浏览器未能处理这张图片，已保留投稿点位和文字信息。";
  }

  function locationSourceText(source) {
    if (source === "native-photo-location") return "App 系统相册位置";
    if (source === "exif") return "图片 EXIF GPS";
    if (source === "geolocation") return "浏览器定位";
    if (source === "manual-map") return "手动选点";
    if (source === "manual-adjust") return "手动修正";
    if (source === "manual-drag") return "手动修正";
    if (source === "map-center") return "地图中心兜底";
    return "示例数据";
  }

  function normalizeSubmissionDraft(input) {
    const selectedTypes = Array.isArray(input && input.selectedTypes) && input.selectedTypes.length
      ? input.selectedTypes.map((item) => toTrimmedString(item)).filter(Boolean)
      : ["sakura"];
    const type = selectedTypes[0];
    const month = Number((input && input.month) || 0);
    const status = toTrimmedString(input && input.status) || "盛开";
    const customType = toTrimmedString(input && input.customType);
    const typeLabelsMap = (input && input.typeLabelsMap) || {};
    const lookupTypeLabel = (key) => toTrimmedString(typeLabelsMap[key]) || key;
    const displayType = type === "other"
      ? (customType || lookupTypeLabel("other") || "其它 / 不确定")
      : lookupTypeLabel(type);
    const typeLabels = selectedTypes.map((entry) => entry === "other"
      ? (customType || lookupTypeLabel("other") || "其它 / 不确定")
      : lookupTypeLabel(entry));
    const displayName = toTrimmedString(input && input.name) || displayType;
    const locationText = toTrimmedString(input && input.locationText) || "用户未填写具体位置";
    const rawNote = toTrimmedString(input && input.note);
    const noteBody = rawNote || "等待更多现场补充。";
    const note = noteBody.startsWith("投稿：") ? noteBody : `投稿：${noteBody}`;
    const coords = input && input.coords;
    const errors = [];

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      errors.push("请选择有效月份。");
    }
    if (!displayName) {
      errors.push("请输入花卉名称。");
    }
    if (!coords || !Number.isFinite(Number(coords.lng)) || !Number.isFinite(Number(coords.lat))) {
      errors.push("请先确认图片位置。");
    }

    return {
      ok: errors.length === 0,
      errors,
      value: {
        selectedTypes,
        type,
        month,
        customType,
        typeLabels,
        displayType,
        displayName,
        status,
        locationText,
        note,
        coords: coords
          ? {
            lng: Number(coords.lng),
            lat: Number(coords.lat),
            source: toTrimmedString(coords.source) || "map-center"
          }
          : null
      }
    };
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function randomBytesHex(byteLength) {
    const size = Math.max(1, Math.floor(Number(byteLength) || 16));
    const bytes = new Uint8Array(size);
    const cryptoApi = (global && global.crypto) || (typeof crypto !== "undefined" ? crypto : null);
    if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
      cryptoApi.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  // v2：客户端预生成 128-bit 凭证（32 位小写十六进制），服务端只存哈希。
  function generateReceiptToken() {
    return randomBytesHex(16);
  }

  function generateClientRequestId() {
    const bytes = new Uint8Array(16);
    const cryptoApi = (global && global.crypto) || (typeof crypto !== "undefined" ? crypto : null);
    if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
      cryptoApi.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
    return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
  }

  function todayLocalDateText() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }

  function sanitizeObservationDate(value) {
    const text = toTrimmedString(value);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 2000) return null;
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    if (text > todayLocalDateText()) return null;
    return text;
  }

  function readExifAsciiValue(view, entryOffset, tiffOffset, readUint32) {
    const count = readUint32(entryOffset + 4);
    if (!count || count > 32) return "";
    const valueOffset = count <= 4 ? entryOffset + 8 : tiffOffset + readUint32(entryOffset + 8);
    let text = "";
    for (let i = 0; i < count; i += 1) {
      const code = view.getUint8(valueOffset + i);
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    return text;
  }

  // 读取 EXIF DateTimeOriginal（优先）或 DateTime，返回 YYYY-MM-DD；不做时区换算，异常返回 null。
  function parseExifDateTime(arrayBuffer) {
    try {
      const view = new DataView(arrayBuffer);
      if (view.byteLength < 4 || view.getUint16(0) !== 0xFFD8) return null;
      let offset = 2;
      while (offset < view.byteLength) {
        const marker = view.getUint16(offset);
        offset += 2;
        if (marker === 0xFFE1) {
          const exifStart = offset + 2;
          if (readAscii(view, exifStart, 6) !== "Exif\u0000\u0000") return null;
          const tiffOffset = exifStart + 6;
          const littleEndian = readAscii(view, tiffOffset, 2) === "II";
          const readUint16 = (localOffset) => view.getUint16(localOffset, littleEndian);
          const readUint32 = (localOffset) => view.getUint32(localOffset, littleEndian);
          if (readUint16(tiffOffset + 2) !== 0x002A) return null;
          const ifd0Offset = tiffOffset + readUint32(tiffOffset + 4);
          const entryCount = readUint16(ifd0Offset);
          let dateText = "";
          let exifIfdOffset = null;
          for (let i = 0; i < entryCount; i += 1) {
            const entryOffset = ifd0Offset + 2 + i * 12;
            const tag = readUint16(entryOffset);
            if (tag === 0x0132) dateText = readExifAsciiValue(view, entryOffset, tiffOffset, readUint32);
            if (tag === 0x8769) exifIfdOffset = tiffOffset + readUint32(entryOffset + 8);
          }
          if (exifIfdOffset) {
            const exifEntryCount = readUint16(exifIfdOffset);
            for (let i = 0; i < exifEntryCount; i += 1) {
              const entryOffset = exifIfdOffset + 2 + i * 12;
              const tag = readUint16(entryOffset);
              if (tag === 0x9003 || tag === 0x9004) {
                const candidate = readExifAsciiValue(view, entryOffset, tiffOffset, readUint32);
                if (candidate) dateText = candidate;
                break;
              }
            }
          }
          const match = /^(\d{4}):(\d{2}):(\d{2})/.exec(dateText);
          if (!match) return null;
          return sanitizeObservationDate(`${match[1]}-${match[2]}-${match[3]}`);
        }
        if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) return null;
        offset += view.getUint16(offset);
      }
      return null;
    } catch (error) {
      return null;
    }
  }

  async function extractCaptureDateFromFile(file) {
    try {
      if (!isJpegLikeFile(file)) return null;
      const buffer = await file.arrayBuffer();
      return parseExifDateTime(buffer);
    } catch (error) {
      return null;
    }
  }

  // 观测日期优先级：用户手填 > EXIF 拍摄时间 > 提交当天；来源与契约 observationDateSource 对齐。
  function resolveObservationDate(input) {
    const explicit = sanitizeObservationDate(input && input.observationDate);
    if (explicit) return { date: explicit, source: "user" };
    const exif = sanitizeObservationDate(input && input.exifDate);
    if (exif) return { date: exif, source: "exif" };
    return { date: todayLocalDateText(), source: "submitted" };
  }

  function normalizeFiniteCoordinate(value) {
    const lng = Number(value && value.lng);
    const lat = Number(value && value.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
    return { lng, lat };
  }

  function createV2Transport(input) {
    return {
      receiptToken: toTrimmedString(input && input.receiptToken) || generateReceiptToken(),
      clientRequestId: toTrimmedString(input && input.clientRequestId) || generateClientRequestId(),
      consentVersion: toTrimmedString(input && input.consentVersion)
    };
  }

  // v2 观测投稿 payload：双坐标（vantage=拍摄点位 / subject=植株位置）、花种可 null、观测日期带来源。
  function buildObservationV2Draft(input) {
    const transport = createV2Transport(input);
    const errors = [];
    if (!transport.consentVersion) errors.push("缺少授权版本 consentVersion。");
    const month = Number(input && input.month);
    if (!Number.isInteger(month) || month < 1 || month > 12) errors.push("请选择有效月份。");
    const vantage = normalizeFiniteCoordinate(input && (input.vantage || input.coords));
    if (!vantage) errors.push("请先确认拍摄点位。");
    const targetFlowerId = Number(input && input.targetFlowerId);
    const hasTarget = Number.isInteger(targetFlowerId) && targetFlowerId > 0;
    const subject = normalizeFiniteCoordinate(input && input.subject);
    if (!hasTarget && !subject) errors.push("请在地图上确认植株位置。");
    const selectedTypes = Array.isArray(input && input.selectedTypes)
      ? input.selectedTypes.map((item) => toTrimmedString(item)).filter(Boolean)
      : [];
    const flowerType = toTrimmedString(input && input.flowerType) || selectedTypes[0] || null;
    const observation = resolveObservationDate(input);
    const payload = {
      kind: "observation",
      clientRequestId: transport.clientRequestId,
      receiptToken: transport.receiptToken,
      consentVersion: transport.consentVersion,
      months: Number.isInteger(month) ? [month] : [],
      vantage,
      vantageSource: toTrimmedString(input && (input.vantageSource || (input.coords && input.coords.source))) || "manual-map",
      observationDate: observation.date,
      observationDateSource: observation.source
    };
    const name = toTrimmedString(input && input.name);
    if (name) payload.name = name;
    if (flowerType) payload.flowerType = flowerType;
    const customType = toTrimmedString(input && input.customType);
    if (customType) payload.customType = customType;
    const bloomStatus = toTrimmedString(input && input.status);
    if (bloomStatus) payload.bloomStatus = bloomStatus;
    const flowerTags = Array.isArray(input && input.flowerTags)
      ? input.flowerTags.map((item) => toTrimmedString(item)).filter(Boolean)
      : (Array.isArray(input && input.typeLabels) ? input.typeLabels.map((item) => toTrimmedString(item)).filter(Boolean) : []);
    if (flowerTags.length) payload.flowerTags = flowerTags;
    const locationText = toTrimmedString(input && input.locationText);
    if (locationText) payload.locationText = locationText;
    const note = toTrimmedString(input && input.note);
    if (note) payload.note = note;
    if (hasTarget) payload.targetFlowerId = targetFlowerId;
    if (subject) payload.subject = subject;
    return { ok: errors.length === 0, errors, payload, transport };
  }

  // v2 纠错 payload：targetFlowerId + proposedChanges（省略=不修改；null 仅允许清空 name/locationText/note）。
  function buildCorrectionV2Draft(input) {
    const transport = createV2Transport(input);
    const errors = [];
    if (!transport.consentVersion) errors.push("缺少授权版本 consentVersion。");
    const targetFlowerId = Number(input && input.targetFlowerId);
    if (!Number.isInteger(targetFlowerId) || targetFlowerId <= 0) errors.push("缺少目标花点 targetFlowerId。");
    const rawChanges = (input && input.proposedChanges) || {};
    if (typeof rawChanges !== "object" || Array.isArray(rawChanges)) errors.push("proposedChanges 必须是对象。");
    const allowedKeys = ["name", "flowerType", "months", "locationText", "note", "subject", "bloomStatus"];
    const nullableKeys = ["name", "locationText", "note"];
    const proposedChanges = {};
    Object.keys(rawChanges || {}).forEach((key) => {
      const value = rawChanges[key];
      if (!allowedKeys.includes(key)) {
        errors.push(`proposedChanges 含未知字段 ${key}。`);
        return;
      }
      if (key === "subject") {
        const subject = normalizeFiniteCoordinate(value);
        if (!subject) {
          errors.push("植株位置格式无效。");
          return;
        }
        proposedChanges.subject = subject;
        return;
      }
      if (key === "months") {
        const months = Array.isArray(value) ? value.map(Number).filter((item) => Number.isInteger(item) && item >= 1 && item <= 12) : [];
        if (!months.length) {
          errors.push("月份必须为非空 1–12 整数数组。");
          return;
        }
        proposedChanges.months = months;
        return;
      }
      if (key === "flowerType" || key === "bloomStatus") {
        const text = toTrimmedString(value);
        if (!text) {
          errors.push(`${key} 不能清空。`);
          return;
        }
        proposedChanges[key] = text;
        return;
      }
      if (value === null) {
        if (!nullableKeys.includes(key)) {
          errors.push(`${key} 不允许清空。`);
          return;
        }
        proposedChanges[key] = null;
        return;
      }
      proposedChanges[key] = toTrimmedString(value);
    });
    if (!Object.keys(proposedChanges).length) errors.push("proposedChanges 不能为空。");
    const payload = {
      kind: "correction",
      clientRequestId: transport.clientRequestId,
      receiptToken: transport.receiptToken,
      consentVersion: transport.consentVersion,
      targetFlowerId,
      proposedChanges
    };
    return { ok: errors.length === 0, errors, payload, transport };
  }

  // v2 下架申请：targetFlowerId 或 targetSubmissionId 二选一；本人观测下架另需目标观测凭证（transport.targetReceiptToken）。
  function buildRemovalV2Draft(input) {
    const transport = createV2Transport(input);
    const errors = [];
    if (!transport.consentVersion) errors.push("缺少授权版本 consentVersion。");
    const note = toTrimmedString(input && input.note);
    if (!note) errors.push("下架申请必须填写原因。");
    const targetFlowerId = Number(input && input.targetFlowerId);
    const targetSubmissionId = Number(input && input.targetSubmissionId);
    const hasFlower = Number.isInteger(targetFlowerId) && targetFlowerId > 0;
    const hasSubmission = Number.isInteger(targetSubmissionId) && targetSubmissionId > 0;
    if (hasFlower === hasSubmission) errors.push("targetFlowerId 与 targetSubmissionId 必须二选一。");
    const payload = {
      kind: "removal",
      clientRequestId: transport.clientRequestId,
      receiptToken: transport.receiptToken,
      consentVersion: transport.consentVersion,
      note
    };
    if (hasFlower) payload.targetFlowerId = targetFlowerId;
    if (hasSubmission) payload.targetSubmissionId = targetSubmissionId;
    return {
      ok: errors.length === 0,
      errors,
      payload,
      transport,
      targetReceiptToken: toTrimmedString(input && input.targetReceiptToken) || null
    };
  }

  function buildSubmissionPayload(input) {
    const draft = normalizeSubmissionDraft(input);
    if (!draft.ok) {
      const error = new Error(draft.errors[0] || "投稿表单校验失败");
      error.code = "SUBMISSION_VALIDATION_FAILED";
      error.details = draft.errors.slice();
      throw error;
    }
    const value = draft.value;
    return {
      name: value.displayName,
      type: value.type,
      customType: value.customType,
      status: value.status,
      period: `${value.month} 月 · ${value.status}`,
      month: value.month,
      flowerTags: JSON.stringify(value.typeLabels),
      locationText: value.locationText,
      note: value.note,
      lng: value.coords.lng,
      lat: value.coords.lat,
      locationSource: value.coords.source
    };
  }

  global.SharedSubmissionSkills = {
    buildCorrectionV2Draft,
    buildImageFormatNotice,
    buildObservationV2Draft,
    buildRemovalV2Draft,
    buildSubmissionPayload,
    buildUnsupportedImageNotice,
    extractCaptureDateFromFile,
    extractGpsFromFile,
    generateClientRequestId,
    generateReceiptToken,
    getCurrentPosition,
    isHeicLikeFile,
    isJpegLikeFile,
    locationSourceText,
    normalizeSubmissionDraft,
    parseExifDateTime,
    parseExifGps,
    resolveLocation,
    resolveObservationDate,
    sanitizeObservationDate
  };
})(window);
