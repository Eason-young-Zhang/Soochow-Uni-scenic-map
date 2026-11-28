(function initSharedFrontendSubmissionApp(global) {
  const apiClient = global.SharedFrontendApiClient;

  async function submitSubmission(options) {
    const apiBase = options && options.apiBase;
    const imageVariants = options && options.imageVariants;
    const payload = options && options.payload;

    if (!apiClient || typeof apiClient.createSubmission !== "function") {
      throw new Error("frontend api client unavailable");
    }

    return apiClient.createSubmission(apiBase, {
      imageVariants,
      payload
    });
  }

  async function submitV2Submission(options) {
    const apiBase = options && options.apiBase;
    const imageVariants = options && options.imageVariants;
    const payload = options && options.payload;

    if (!apiClient || typeof apiClient.createV2Submission !== "function") {
      throw new Error("frontend v2 api client unavailable");
    }

    return apiClient.createV2Submission(apiBase, {
      imageVariants,
      payload
    });
  }

  async function fetchReceipt(options) {
    const apiBase = options && options.apiBase;
    if (!apiClient || typeof apiClient.fetchSubmissionReceipt !== "function") {
      throw new Error("frontend receipt api unavailable");
    }
    return apiClient.fetchSubmissionReceipt(apiBase, options);
  }

  async function withdrawSubmission(options) {
    const apiBase = options && options.apiBase;
    if (!apiClient || typeof apiClient.withdrawSubmission !== "function") {
      throw new Error("frontend withdraw api unavailable");
    }
    return apiClient.withdrawSubmission(apiBase, options);
  }

  global.SharedFrontendSubmissionApp = {
    fetchReceipt,
    submitSubmission,
    submitV2Submission,
    withdrawSubmission
  };
})(window);
