import { env } from '../config/env.js';
import { HttpError } from '../utils/errors.js';

export const notFoundHandler = (req, res) => res.status(404).json({ error: `No such route: ${req.method} ${req.path}` });

// Every error in the app ends up here and is turned into a tidy JSON reply: { error: "..." }
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err?.name === 'CastError') return res.status(400).json({ error: 'Invalid id.' });
  if (err?.code === 11000) return res.status(409).json({ error: 'That record already exists.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON in request.' });
  if (err?.name === 'MulterError') return res.status(400).json({ error: `Upload problem: ${err.message}` });
  console.error(err);
  res.status(500).json({ error: env.isProd ? 'Something went wrong on our side.' : err.message });
}
