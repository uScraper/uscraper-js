/**
 * Typed errors bound to the API's stable machine `code` values.
 * Branch on `code`, never on prose — messages may change, codes are contract.
 */
export class UscraperError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code?: string,
    public readonly detail?: string,
    public readonly errors?: Record<string, string[]>,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ApiError extends UscraperError {}
export class AuthenticationError extends UscraperError {}
export class InsufficientScopeError extends UscraperError {}
export class InsufficientCreditsError extends UscraperError {}
export class ValidationError extends UscraperError {}
export class UnsupportedCapabilityError extends UscraperError {}
export class NotFoundError extends UscraperError {}
export class RateLimitError extends UscraperError {}
export class ExportExpiredError extends UscraperError {}
export class TimeoutError extends UscraperError {}

const BY_CODE: Record<string, typeof UscraperError> = {
  unauthorized: AuthenticationError,
  insufficient_scope: InsufficientScopeError,
  insufficient_credits: InsufficientCreditsError,
  validation_failed: ValidationError,
  unsupported_capability: UnsupportedCapabilityError,
  not_found: NotFoundError,
  rate_limited: RateLimitError,
  export_expired: ExportExpiredError,
};

const BY_STATUS: Record<number, typeof UscraperError> = {
  401: AuthenticationError,
  402: InsufficientCreditsError,
  403: InsufficientScopeError,
  404: NotFoundError,
  410: ExportExpiredError,
  422: ValidationError,
  429: RateLimitError,
};

export function raiseForProblem(status: number, payload: any, retryAfter?: number): never {
  const code = payload?.code;
  const title = payload?.title ?? `API error ${status}`;
  const Cls = (code && BY_CODE[code]) ?? BY_STATUS[status] ?? ApiError;
  throw new Cls(title, status, code, payload?.detail, payload?.errors, retryAfter);
}
