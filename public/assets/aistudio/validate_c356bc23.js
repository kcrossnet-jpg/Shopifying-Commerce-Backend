const { HttpError } = require('../utils/httpError');

/**
 * Validates req[source] ('body' | 'query' | 'params') against a zod schema.
 * On success the parsed (typed, defaulted) data is stored in req.validated[source].
 */
function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      return next(
        new HttpError(400, 'Validation failed', result.error.flatten().fieldErrors)
      );
    }
    req.validated = { ...(req.validated || {}), [source]: result.data };
    next();
  };
}

module.exports = { validate };
