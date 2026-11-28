function createSubmissionError(message, { status = 400, code = "BAD_REQUEST" } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function badRequest(message) {
  return createSubmissionError(message, {
    status: 400,
    code: "BAD_REQUEST"
  });
}

function notFound(message) {
  return createSubmissionError(message, {
    status: 404,
    code: "NOT_FOUND"
  });
}

module.exports = {
  badRequest,
  notFound
};
