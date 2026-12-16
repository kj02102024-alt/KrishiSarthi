export class ApiError extends Error {
  constructor(message, { status = 0, code = 'REQUEST_FAILED', details = null, isNetworkError = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

export function queryString(values = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export async function apiRequest(path, options = {}) {
  const { body, headers = {}, signal, ...rest } = options;
  const request = {
    ...rest,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', ...headers },
    signal,
  };
  if (body !== undefined) {
    request.headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, request);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Unable to reach the KrishiSarthi server. Check your connection and try again.', {
      code: 'NETWORK_ERROR', isNetworkError: true, details: error?.message,
    });
  }

  const contentType = response.headers.get('content-type') || '';
  let payload = null;
  try {
    payload = contentType.includes('application/json') ? await response.json() : await response.text();
  } catch {
    throw new ApiError('The server returned an unreadable response.', { status: response.status, code: 'INVALID_RESPONSE' });
  }

  if (!response.ok) {
    const errorValue = payload && typeof payload === 'object' ? payload.error : null;
    const message = typeof errorValue === 'string'
      ? errorValue
      : errorValue?.message || payload?.message || `Request failed (${response.status}).`;
    throw new ApiError(message, {
      status: response.status,
      code: errorValue?.code || payload?.code || `HTTP_${response.status}`,
      details: errorValue?.details ?? payload?.details ?? null,
    });
  }
  return payload;
}

export function maskedPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `••••••${digits.slice(-4)}` : '';
}

export function money(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value) || 0);
}

export function formatDate(value, language = 'en') {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const locale = ({ pb: 'pa-IN', en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN', gu: 'gu-IN', bn: 'bn-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN' })[language] || 'en-IN';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
