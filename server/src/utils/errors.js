// An error that carries an HTTP status code, e.g. throw new HttpError(403, 'Not allowed').
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const notFound = (what = 'Item') => new HttpError(404, `${what} not found`);
