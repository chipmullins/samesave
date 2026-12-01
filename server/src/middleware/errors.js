// HttpError lets any controller or service stop a request with a status code:
//   throw new HttpError(404, 'Game not found')
// errorHandler turns those (and unexpected crashes) into JSON responses.
// Express 5 passes errors thrown in async handlers here automatically.
class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
  }
  if (err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({ error: 'Already exists' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'File too large' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
}

module.exports = { HttpError, notFound, errorHandler };
