(function initSharedSubmissionAgent(global) {
  const skills = global.SharedSubmissionSkills;

  function getImagePipeline() {
    return global.SharedImageUploadPipeline || null;
  }

  async function ensureImageVariants(file, existingImageVariants) {
    if (existingImageVariants && existingImageVariants.displayFile && existingImageVariants.thumbnailFile) {
      return existingImageVariants;
    }
    const imagePipeline = getImagePipeline();
    if (!imagePipeline || typeof imagePipeline.compressImageVariants !== "function") {
      throw new Error("图片压缩技能不可用");
    }
    return imagePipeline.compressImageVariants(file, { includeDataUrl: true });
  }

  async function ensureImageVariantList(files, existingImageVariants) {
    const sourceFiles = Array.isArray(files) ? files.filter(Boolean).slice(0, 3) : (files ? [files] : []);
    const existingList = Array.isArray(existingImageVariants)
      ? existingImageVariants
      : (existingImageVariants ? [existingImageVariants] : []);
    const variants = [];
    for (const [index, file] of sourceFiles.entries()) {
      variants.push(await ensureImageVariants(file, existingList[index] || null));
    }
    return variants;
  }

  async function inspectSelection(options) {
    const files = Array.isArray(options && options.files)
      ? options.files.filter(Boolean).slice(0, 3)
      : ((options && options.file) ? [options.file] : []);
    const file = files[0] || null;
    const getFallbackCoordinates = options && options.getFallbackCoordinates;
    const preferredCoords = options && options.preferredCoords;
    const coords = preferredCoords
      && Number.isFinite(Number(preferredCoords.lng))
      && Number.isFinite(Number(preferredCoords.lat))
      ? {
        lng: Number(preferredCoords.lng),
        lat: Number(preferredCoords.lat),
        source: String(preferredCoords.source || "manual-map").trim() || "manual-map"
      }
      : await skills.resolveLocation({
        file,
        getFallbackCoordinates
      });
    let imageVariants = null;
    let compressedEstimate = null;
    let thumbnailEstimate = null;
    let exifDate = "";
    try {
      const captureDate = await skills.extractCaptureDateFromFile(file);
      if (captureDate) exifDate = captureDate;
    } catch (error) {
      exifDate = "";
    }

    try {
      imageVariants = await ensureImageVariantList(files, null);
      compressedEstimate = imageVariants.reduce((sum, item) => sum + Number(item.displayBytes || 0), 0) || null;
      thumbnailEstimate = imageVariants.reduce((sum, item) => sum + Number(item.thumbnailBytes || 0), 0) || null;
    } catch (error) {
      imageVariants = null;
    }

    return {
      coords,
      compressedEstimate,
      thumbnailEstimate,
      imageVariants,
      exifDate,
      formatNotice: skills.buildImageFormatNotice(file, coords.source === "exif"),
      confirmed: false
    };
  }

  async function buildSubmissionRequest(options) {
    const files = Array.isArray(options && options.files)
      ? options.files.filter(Boolean).slice(0, 3)
      : ((options && options.file) ? [options.file] : []);
    const formData = options && options.formData;
    const selectedTypes = options && options.selectedTypes;
    const currentMonth = options && options.currentMonth;
    const typeLabelsMap = options && options.typeLabelsMap;
    const existingImageVariants = options && options.imageVariants;
    const coords = options && options.coords;

    const imageVariants = await ensureImageVariantList(files, existingImageVariants);
    const draft = skills.normalizeSubmissionDraft({
      selectedTypes,
      typeLabelsMap,
      name: formData.get("name"),
      customType: formData.get("customType"),
      status: formData.get("status"),
      month: Number(formData.get("month") || currentMonth),
      locationText: formData.get("locationText"),
      note: formData.get("note"),
      coords
    });
    if (!draft.ok) {
      const error = new Error(draft.errors[0] || "投稿表单校验失败");
      error.code = "SUBMISSION_VALIDATION_FAILED";
      error.details = draft.errors.slice();
      throw error;
    }
    const value = draft.value;
    const payload = {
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

    return {
      imageVariants,
      payload,
      draft: value
    };
  }

  async function preparePreviewAsset(options) {
    const imageVariants = Array.isArray(options && options.imageVariants)
      ? options.imageVariants
      : ((options && options.imageVariants) ? [options.imageVariants] : []);
    const originalFile = Array.isArray(options && options.originalFile)
      ? options.originalFile[0]
      : (options && options.originalFile);
    const usableVariants = imageVariants.filter((item) => item && item.displayDataUrl);
    if (!usableVariants.length) {
      return {
        images: [],
        thumbnailUrl: "",
        imageNotice: skills.buildUnsupportedImageNotice(originalFile),
        feedbackSuffix: "当前浏览器未能处理该图片格式，已保留点位和文字信息，但未保存图片。"
      };
    }
    return {
      images: usableVariants.map((item) => item.displayDataUrl),
      thumbnailUrl: usableVariants[0].thumbnailDataUrl || usableVariants[0].displayDataUrl,
      imageNotice: "",
      feedbackSuffix: `${usableVariants.length} 张图片已按展示图(2560px)和缩略图(512px)生成并保存。`
    };
  }

  global.SharedSubmissionAgent = {
    buildSubmissionRequest,
    ensureImageVariants,
    ensureImageVariantList,
    inspectSelection,
    preparePreviewAsset
  };
})(window);
