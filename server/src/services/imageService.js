// 图片处理服务：负责上传图压缩、派生图生成（64/256，512 仅兼容开关）与文件清理。
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const config = require("../config");

function deriveThumbnailUrl(imageUrl) {
  if (!imageUrl) return "";
  return imageUrl.replace(/-processed\.jpg$/i, "-thumb.jpg");
}

function deriveMarkerIconUrl(imageUrl) {
  if (!imageUrl) return "";
  return imageUrl.replace(/-processed\.jpg$/i, "-marker64.jpg");
}

function deriveCardUrl(imageUrl) {
  if (!imageUrl) return "";
  return imageUrl.replace(/-processed\.jpg$/i, "-card256.jpg");
}

function toUploadPathFromUrl(fileUrl) {
  const raw = String(fileUrl || "").trim();
  if (!raw) return "";
  const match = /^\/uploads\/([a-zA-Z0-9_.-]+)$/.exec(raw);
  if (!match || match[1] === '.' || match[1] === '..') return "";
  return path.join(config.uploadDir, match[1]);
}

async function computeDominantColorFromImageUrl(fileUrl) {
  const filePath = toUploadPathFromUrl(fileUrl);
  if (!filePath || !fs.existsSync(filePath)) {
    return "";
  }
  const stats = await sharp(filePath, {
    failOn: "none",
    animated: false,
    limitInputPixels: 4096 * 4096
  }).stats();
  if (!stats || !stats.dominant) {
    return "";
  }
  const r = Number(stats.dominant.r);
  const g = Number(stats.dominant.g);
  const b = Number(stats.dominant.b);
  if (![r, g, b].every((value) => Number.isFinite(value))) {
    return "";
  }
  return `#${[r, g, b].map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
}

async function ensureMarkerIconForImage({ imageUrl, thumbnailUrl, markerUrl }) {
  const resolvedImageUrl = String(imageUrl || "").trim();
  if (!resolvedImageUrl) return "";
  const resolvedMarkerUrl = String(markerUrl || "").trim() || deriveMarkerIconUrl(resolvedImageUrl);
  const markerPath = toUploadPathFromUrl(resolvedMarkerUrl);
  if (markerPath && fs.existsSync(markerPath)) {
    return resolvedMarkerUrl;
  }
  const sourceCandidates = [
    toUploadPathFromUrl(String(thumbnailUrl || "").trim()),
    toUploadPathFromUrl(deriveThumbnailUrl(resolvedImageUrl)),
    toUploadPathFromUrl(deriveCardUrl(resolvedImageUrl)),
    toUploadPathFromUrl(resolvedImageUrl)
  ].filter(Boolean);
  const sourcePath = sourceCandidates.find((candidate) => fs.existsSync(candidate));
  if (!sourcePath || !markerPath) {
    return "";
  }
  await sharp(sourcePath, {
    failOn: "none",
    animated: false,
    limitInputPixels: 2048 * 2048
  })
    .resize({ width: 64, height: 64, fit: "cover", position: "centre" })
    .jpeg({ quality: 62, mozjpeg: true, chromaSubsampling: "4:2:0" })
    .toFile(markerPath);
  return resolvedMarkerUrl;
}

async function ensureCardImageForImage({ imageUrl, thumbnailUrl, cardUrl }) {
  const resolvedImageUrl = String(imageUrl || "").trim();
  if (!resolvedImageUrl) return "";
  const resolvedCardUrl = String(cardUrl || "").trim() || deriveCardUrl(resolvedImageUrl);
  const cardPath = toUploadPathFromUrl(resolvedCardUrl);
  if (cardPath && fs.existsSync(cardPath)) {
    return resolvedCardUrl;
  }
  const sourceCandidates = [
    toUploadPathFromUrl(String(thumbnailUrl || "").trim()),
    toUploadPathFromUrl(resolvedImageUrl)
  ].filter(Boolean);
  const sourcePath = sourceCandidates.find((candidate) => fs.existsSync(candidate));
  if (!sourcePath || !cardPath) {
    return "";
  }
  await sharp(sourcePath, {
    failOn: "none",
    animated: false,
    limitInputPixels: 4096 * 4096
  })
    .resize({ width: 256, height: 256, fit: "cover", position: "centre" })
    .jpeg({ quality: 66, mozjpeg: true, chromaSubsampling: "4:2:0" })
    .toFile(cardPath);
  return resolvedCardUrl;
}

function imageFamilyUrls(imageUrl) {
  if (!/^\/uploads\/[a-zA-Z0-9_-]+-processed\.jpg$/.test(String(imageUrl || ""))) return [];
  return [imageUrl, deriveThumbnailUrl(imageUrl), deriveMarkerIconUrl(imageUrl), deriveCardUrl(imageUrl)];
}

function cleanupProcessedImage(imageUrl) {
  for (const url of imageFamilyUrls(imageUrl)) fs.rmSync(toUploadPathFromUrl(url), {force:true});
}

async function writeDerived(pipeline, target) {
  const bytes = await pipeline.toBuffer();
  if (bytes.length > config.maxDerivedImageMb * 1024 * 1024) {
    throw Object.assign(new Error('Processed image exceeds storage limit'), {status:413, code:'DERIVED_IMAGE_TOO_LARGE'});
  }
  fs.writeFileSync(target, bytes, {flag:'wx'});
}

function cleanupTempFile(file) {
  if (!file || !file.path) return;
  if (fs.existsSync(file.path)) {
    fs.unlinkSync(file.path);
  }
}

async function processUploadedImage(file, thumbnailFile = null) {
  if (!file) {
    return {
      imageUrl: "",
      thumbnailUrl: "",
      imageOriginalName: ""
    };
  }

  const baseName = path.parse(file.filename).name;
  const outputBase = `${baseName}-processed.jpg`;
  const thumbBase = `${baseName}-thumb.jpg`;
  const markerBase = `${baseName}-marker64.jpg`;
  const cardBase = `${baseName}-card256.jpg`;
  const outputPath = path.resolve(config.uploadDir, outputBase);
  const thumbPath = path.resolve(config.uploadDir, thumbBase);
  const markerPath = path.resolve(config.uploadDir, markerBase);
  const cardPath = path.resolve(config.uploadDir, cardBase);

  try {
    const metadata = await sharp(file.path, { limitInputPixels: 4096 * 4096 }).metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format)) {
      const error = new Error("Only decoded JPEG, PNG, and WEBP are supported");
      error.status = 400; error.code = "UNSUPPORTED_FILE_TYPE"; throw error;
    }
    const pipeline = sharp(file.path, {
      failOn: "none",
      animated: false,
      limitInputPixels: 4096 * 4096
    })
      .rotate()
      .resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" });

    await writeDerived(pipeline
      .clone()
      .jpeg({ quality: 84, mozjpeg: true, chromaSubsampling: "4:4:4" }), outputPath);

    if (config.generateThumbnail512) {
      if (thumbnailFile && thumbnailFile.path && fs.existsSync(thumbnailFile.path)) {
        await writeDerived(sharp(thumbnailFile.path, {
          failOn: "none",
          animated: false,
          limitInputPixels: 2048 * 2048
        })
          .rotate()
          .resize({ width: 512, height: 512, fit: "cover", position: "centre" })
          .flatten({ background: "#ffffff" })
          .jpeg({ quality: 72, mozjpeg: true, chromaSubsampling: "4:4:4" }), thumbPath);
      } else {
        await writeDerived(pipeline
          .clone()
          .resize({ width: 512, height: 512, fit: "cover", position: "centre" })
          .jpeg({ quality: 72, mozjpeg: true, chromaSubsampling: "4:4:4" }), thumbPath);
      }
    }
    const markerSource = config.generateThumbnail512 && fs.existsSync(thumbPath) ? thumbPath : file.path;
    const cardSource = config.generateThumbnail512 && fs.existsSync(thumbPath) ? thumbPath : file.path;
    await writeDerived(sharp(markerSource, {
      failOn: "none",
      animated: false,
      limitInputPixels: 4096 * 4096
    })
      .rotate()
      .resize({ width: 64, height: 64, fit: "cover", position: "centre" })
      .jpeg({ quality: 62, mozjpeg: true, chromaSubsampling: "4:2:0" }), markerPath);
    await writeDerived(sharp(cardSource, {
      failOn: "none",
      animated: false,
      limitInputPixels: 4096 * 4096
    })
      .rotate()
      .resize({ width: 256, height: 256, fit: "cover", position: "centre" })
      .jpeg({ quality: 66, mozjpeg: true, chromaSubsampling: "4:2:0" }), cardPath);

    cleanupTempFile(file);
    cleanupTempFile(thumbnailFile);

    return {
      imageUrl: `/uploads/${outputBase}`,
      thumbnailUrl: config.generateThumbnail512 ? `/uploads/${thumbBase}` : "",
      markerUrl: `/uploads/${markerBase}`,
      cardUrl: `/uploads/${cardBase}`,
      imageOriginalName: file.originalname || ""
    };
  } catch (error) {
    [outputPath, thumbPath, markerPath, cardPath].forEach(p => fs.rmSync(p, { force: true }));
    if (error.code === 'ENOSPC') { error.status = 507; error.message = 'Insufficient upload storage'; }
    else if (!error.code && !error.status) { error.status = 400; error.code = 'INVALID_IMAGE'; error.message = 'Image cannot be decoded within the supported limits'; }
    throw error;
  } finally {
    cleanupTempFile(file); cleanupTempFile(thumbnailFile);
  }
}

module.exports = {
  cleanupProcessedImage,
  imageFamilyUrls,
  computeDominantColorFromImageUrl,
  deriveCardUrl,
  deriveMarkerIconUrl,
  deriveThumbnailUrl,
  ensureCardImageForImage,
  ensureMarkerIconForImage,
  processUploadedImage
};
