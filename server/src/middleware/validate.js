import { HttpError } from '../utils/errors.js';

// Checks incoming data against a zod schema. Bad data is rejected with a clear 400 message.
export const validate = (schema) => (req, _res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join('.');
    throw new HttpError(400, field ? `${field}: ${issue.message}` : issue.message, result.error.issues);
  }
  req.body = result.data; // the cleaned-up version (trimmed, lowercased, etc.)
  next();
};
