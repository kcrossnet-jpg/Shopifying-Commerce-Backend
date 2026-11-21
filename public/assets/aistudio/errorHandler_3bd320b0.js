const { HttpError } = require('../utils/httpError');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// Express requires four arguments for this to be treated as an error handler.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  // PostgreSQL error codes
  if (err.code === '23505') return res.status(409).json({ error: 'Duplicate value' });
  if (err.code === '23503') return res.status(400).json({ error: 'Invalid reference' });
  if (err.code === '23514') return res.status(400).json({ error: 'Value out of allowed range' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });

  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}

module.exports = { notFound, errorHandler };
