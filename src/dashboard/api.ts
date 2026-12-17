import { stretchPassword } from '../shared/password';
import type { ApiKey, Filters, Goal, GoalInput, InstallCheck, Me, Origins, Overview, People, Period, Role, SetupInput, SiteInfo, SiteInput, Stats } from '../shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    /** A sentence for the person, when the server sends one. */
    public detail?: string,
  ) {
    super(code);
  }
}

export async function request<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; detail?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'error', data.detail);
  return data as T;
}

export const api = {
  me: () => request<Me>('/api/me'),
  // The password itself never leaves the browser: see shared/password.ts.
  setup: async (input: SetupInput) =>
    request<{ ok: true }>('/api/setup', { ...input, password: await stretchPassword(input.email, input.password) }),
  login: async (email: string, password: string) =>
    request<{ ok: true }>('/api/login', { email, password: await stretchPassword(email, password) }),
  logout: () => request<{ ok: true }>('/api/logout', undefined, 'POST'),
  changePassword: async (email: string, current: string, password: string) =>
    request<{ ok: true }>('/api/password', { current: await stretchPassword(email, current), password: await stretchPassword(email, password) }),
  overview: (period: Period) => request<Overview>(`/api/overview?period=${period}`),
  addSite: (input: SiteInput) => request<{ site: SiteInfo }>('/api/sites', input),
  updateSite: (id: number, change: { timezone: string; name: string }) => request<{ ok: true }>(`/api/sites/${id}`, change, 'PUT'),
  favorite: (id: number, on: boolean) => request<{ ok: true }>(`/api/sites/${id}/favorite`, undefined, on ? 'PUT' : 'DELETE'),
  deleteSite: (id: number) => request<{ ok: true }>(`/api/sites/${id}`, undefined, 'DELETE'),
  checkInstall: (id: number) => request<InstallCheck>(`/api/sites/${id}/install`, {}),
  share: (id: number) => request<{ token: string }>(`/api/sites/${id}/share`, {}, 'PUT'),
  unshare: (id: number) => request<{ ok: true }>(`/api/sites/${id}/share`, undefined, 'DELETE'),
  goals: (id: number) => request<{ goals: Goal[]; events: string[] }>(`/api/sites/${id}/goals`),
  createGoal: (id: number, goal: GoalInput) => request<{ ok: true }>(`/api/sites/${id}/goals`, goal),
  updateGoal: (id: number, goal: Goal) => request<{ ok: true }>(`/api/sites/${id}/goals/${goal.id}`, goal, 'PUT'),
  deleteGoal: (id: number, goal: number) => request<{ ok: true }>(`/api/sites/${id}/goals/${goal}`, undefined, 'DELETE'),
  // What a public link opens. As for invitations, the token travels in the body.
  sharedSite: (token: string) => request<{ site: SiteInfo }>('/api/share/site', { token }),
  sharedStats: (token: string, period: Period, filters: Filters) => request<Stats>('/api/share/stats', { token, period, filters }),
  sharedOrigins: (token: string, period: Period, filters: Filters) => request<Origins>('/api/share/origins', { token, period, filters }),
  people: () => request<People>('/api/people'),
  keys: () => request<{ keys: ApiKey[] }>('/api/keys'),
  createKey: (name: string) => request<{ key: string }>('/api/keys', { name }),
  deleteKey: (id: number) => request<{ ok: true }>(`/api/keys/${id}`, undefined, 'DELETE'),
  invite: (input: { email: string; role: Role; sites: number[] }) => request<{ token: string; sent?: boolean }>('/api/invites', input),
  cancelInvite: (email: string) => request<{ ok: true }>('/api/invites', { email }, 'DELETE'),
  updatePerson: (id: number, sites: number[]) => request<{ ok: true }>(`/api/people/${id}`, { sites }, 'PUT'),
  removePerson: (id: number) => request<{ ok: true }>(`/api/people/${id}`, undefined, 'DELETE'),
  resetLink: (id: number) => request<{ token: string }>(`/api/people/${id}/reset`, {}),
  // The token travels in the body, never in an address a server would log.
  openInvite: (token: string) => request<{ email: string }>('/api/invites/open', { token }),
  acceptInvite: async (token: string, email: string, password: string) =>
    request<{ ok: true }>('/api/invites/accept', { token, password: await stretchPassword(email, password) }),
  openReset: (token: string) => request<{ email: string }>('/api/reset/open', { token }),
  acceptReset: async (token: string, email: string, password: string) =>
    request<{ ok: true }>('/api/reset', { token, password: await stretchPassword(email, password) }),
  stats: (siteId: number, period: Period, filters: Filters = {}) =>
    request<Stats>(`/api/sites/${siteId}/stats?${new URLSearchParams({ period, ...filters })}`),
  origins: (siteId: number, period: Period, filters: Filters) =>
    request<Origins>(`/api/sites/${siteId}/origins?${new URLSearchParams({ period, ...filters })}`),
};
