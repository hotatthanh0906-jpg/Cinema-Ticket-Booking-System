// Test-only substitute until the shared AppError from slice 1 is available.
export class TestAppError extends Error {
  constructor(code, status, message, details = []) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
