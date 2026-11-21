class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Parses a route parameter that must be a positive integer id. */
function parseId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new HttpError(400, 'Invalid id');
  }
  return n;
}

module.exports = { HttpError, parseId };
