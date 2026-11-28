(function initSubmissionUploadModule(global) {
  const MAX_SUBMISSION_IMAGES = 3;

  function normalizeFiles(files, limit = MAX_SUBMISSION_IMAGES) {
    const items = Array.isArray(files)
      ? files
      : (files && typeof files.length === "number" ? Array.from(files) : (files ? [files] : []));
    return items.filter((file) => file instanceof File && file.name).slice(0, limit);
  }

  function getFilesFromInputOrDraft(input, draft, limit = MAX_SUBMISSION_IMAGES) {
    const inputFiles = normalizeFiles(input && input.files, limit);
    if (inputFiles.length) return inputFiles;
    if (draft && Array.isArray(draft.imageFiles)) return normalizeFiles(draft.imageFiles, limit);
    return normalizeFiles(draft && draft.imageFile, limit);
  }

  function createFileSignature(files) {
    return normalizeFiles(files).map((file) => `${file.name}:${file.size}:${file.lastModified}`).join("|");
  }

  function totalBytes(files) {
    return normalizeFiles(files).reduce((sum, file) => sum + Number(file.size || 0), 0);
  }

  function createPreviewTitle(files) {
    const imageFiles = normalizeFiles(files);
    if (!imageFiles.length) return "尚未选择图片";
    if (imageFiles.length === 1) return imageFiles[0].name;
    return `${imageFiles.length} 张图片 · ${imageFiles.map((file) => file.name).join(" / ")}`;
  }

  global.SubmissionUploadModule = {
    MAX_SUBMISSION_IMAGES,
    createFileSignature,
    createPreviewTitle,
    getFilesFromInputOrDraft,
    normalizeFiles,
    totalBytes
  };
})(window);
