// An error the browser may see. Everything else becomes "500 internal".
export class ApiError extends Error {
  constructor(status, code, message = code, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
