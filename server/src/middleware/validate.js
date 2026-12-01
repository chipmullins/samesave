// Checks req.body against a zod schema before the controller runs.
// Bad input gets a 400 with a list of what's wrong; good input replaces
// req.body with the cleaned-up version (extra fields stripped).
const { HttpError } = require('./errors');

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      throw new HttpError(400, 'Invalid request', details);
    }
    req.body = result.data;
    next();
  };
}

module.exports = validate;
