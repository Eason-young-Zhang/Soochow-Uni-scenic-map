(function initSharedImageUploadPipeline(global) {
  const DEFAULT_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

  function validateImageFile(file, options) {
    const allowedTypes = Array.isArray(options && options.allowedTypes) && (options && options.allowedTypes.length)
      ? options.allowedTypes
      : DEFAULT_ALLOWED_TYPES;
    const maxBytes = Number((options && options.maxBytes) || DEFAULT_MAX_BYTES);
    if (!(file instanceof File) || !file.name) {
      return { ok: false, code: "MISSING_FILE", message: "请先选择一张图片。" };
    }
    if (file.size <= 0) {
      return { ok: false, code: "EMPTY_FILE", message: "所选图片为空文件，请重新选择。" };
    }
    if (file.size > maxBytes) {
      return { ok: false, code: "FILE_TOO_LARGE", message: "图片过大，请选择 10MB 以内文件。" };
    }
    if (file.type && !allowedTypes.includes(file.type)) {
      return { ok: false, code: "UNSUPPORTED_TYPE", message: "仅支持 JPG / PNG / WEBP 图片。" };
    }
    return { ok: true };
  }

  async function compressImageVariants(file, options) {
    const includeDataUrl = !(options && options.includeDataUrl === false);
    const display = await compressImageToFile(file, {
      maxDimension: Number((options && options.displayMaxDimension) || 2560),
      quality: Number((options && options.displayQuality) || 0.82),
      fileName: String((options && options.displayFileName) || "display.jpg")
    });
    const thumbnail = await compressImageToFile(file, {
      maxDimension: Number((options && options.thumbnailMaxDimension) || 512),
      quality: Number((options && options.thumbnailQuality) || 0.68),
      fileName: String((options && options.thumbnailFileName) || "thumbnail.jpg"),
      squareCrop: true
    });

    let displayDataUrl = "";
    let thumbnailDataUrl = "";
    if (includeDataUrl) {
      displayDataUrl = await blobToDataURL(display.blob);
      thumbnailDataUrl = await blobToDataURL(thumbnail.blob);
    }

    return {
      displayFile: display.file,
      thumbnailFile: thumbnail.file,
      displayDataUrl,
      thumbnailDataUrl,
      displayBytes: display.file.size,
      thumbnailBytes: thumbnail.file.size
    };
  }

  async function compressImageToFile(file, options) {
    const maxDimension = Number((options && options.maxDimension) || 1800);
    const quality = Number((options && options.quality) || 0.82);
    const fileName = String((options && options.fileName) || "compressed.jpg");
    const squareCrop = Boolean(options && options.squareCrop);
    const image = await loadImageFromFile(file);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas context unavailable");

    if (squareCrop) {
      const side = Math.max(1, Math.round(maxDimension));
      const scale = Math.max(side / image.width, side / image.height);
      const drawWidth = Math.round(image.width * scale);
      const drawHeight = Math.round(image.height * scale);
      const offsetX = Math.round((side - drawWidth) / 2);
      const offsetY = Math.round((side - drawHeight) / 2);
      canvas.width = side;
      canvas.height = side;
      context.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
    } else {
      const ratio = Math.min(1, maxDimension / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    }

    const blob = await canvasToBlob(canvas, "image/jpeg", quality);
    return {
      file: new File([blob], fileName, { type: "image/jpeg" }),
      blob
    };
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("canvas toBlob failed"));
          return;
        }
        resolve(blob);
      }, type, quality);
    });
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(image);
      };
      image.onerror = (error) => {
        URL.revokeObjectURL(objectUrl);
        reject(error);
      };
      image.src = objectUrl;
    });
  }

  global.SharedImageUploadPipeline = {
    validateImageFile,
    compressImageVariants,
    compressImageToFile
  };
})(window);
