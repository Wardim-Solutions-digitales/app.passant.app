import type { Me, Period, SetupInput, Stats } from '../shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

async function request<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'error');
  return data as T;
}

export const api = {
  me: () => request<Me>('/api/me'),
  setup: (input: SetupInput) => request<{ ok: true }>('/api/setup', input),
  login: (email: string, password: string) => request<{ ok: true }>('/api/login', { email, password }),
  logout: () => request<{ ok: true }>('/api/logout', undefined, 'POST'),
  stats: (siteId: number, period: Period) => request<Stats>(`/api/sites/${siteId}/stats?period=${period}`),
};
