const jwt = require('jsonwebtoken');
const { HttpError } = require('../utils/httpError');

/**
 * Creates middleware that requires a valid JWT of the given type
 * ('admin' or 'customer'). Sets req.auth = { sub, type, role? }.
 */
function requireType(type) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return next(new HttpError(401, 'Missing access token'));
    }
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (payload.type !== type) {
        return next(new HttpError(403, 'Forbidden'));
      }
      req.auth = payload;
      next();
    } catch {
      next(new HttpError(401, 'Invalid or expired token'));
    }
  };
}

module.exports = {
  requireAdmin: requireType('admin'),
  requireCustomer: requireType('customer'),
};
