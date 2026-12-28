export class RequestError extends Error {
  constructor(message, status = 400, details = {}) { super(message); this.status = status; Object.assign(this, details); }
}
