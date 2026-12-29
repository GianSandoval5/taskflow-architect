export const states = { PENDING: 'Pendiente', IN_PROGRESS: 'En curso', DONE: 'Completada' };
export const priorities = { HIGH: 'Alta', MEDIUM: 'Media', LOW: 'Baja' };
export type Status = keyof typeof states;
export type Draft = { title: string; description: string; priority: keyof typeof priorities };
export type Task = Draft & { id: string; status: Status; version: number };
export type Report = {
  pending: number;
  completed: number;
  total: number;
  averageSeconds: number | null;
  generatedAt: string;
};
export type Session = { email: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export function explain(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'No pudimos conectar con el servidor. Vuelve a intentarlo.';
}
async function request<T>(
  path: string,
  method = 'GET',
  data?: unknown,
  version?: number,
): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    signal: AbortSignal.timeout(10000),
    headers: {
      ...(data ? { 'Content-Type': 'application/json' } : {}),
      ...(version ? { 'If-Match': '"' + version + '"' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('auth/'))
      window.dispatchEvent(new Event('session-ended'));
    const error = await res.json().catch(() => ({}));
    const msg = Array.isArray(error.message) ? error.message[0] : error.message;
    throw new ApiError(
      res.status === 429
        ? 'Demasiados intentos. Espera un momento.'
        : msg || 'No se pudo completar la operación.',
      res.status,
    );
  }
  if (res.status === 204) return undefined as T;
  if (path.endsWith('.csv')) return (await res.blob()) as T;
  return res.json();
}
export const api = {
  me: () => request<Session>('auth/me'),
  login: (mode: 'register' | 'login', email: string, password: string) =>
    request<Session>('auth/' + mode, 'POST', { email, password }),
  logout: () => request<void>('auth/logout', 'POST', {}),
  list: () => request<Task[]>('tasks'),
  add: (draft: Draft) => request<Task>('tasks', 'POST', draft),
  patch: ({ id, version }: Task, changes: Partial<Draft> & { status?: Status }) =>
    request<Task>('tasks/' + id, 'PATCH', changes, version),
  remove: ({ id, version }: Task) => request<void>('tasks/' + id, 'DELETE', undefined, version),
  report: () => request<Report>('reports'),
  csv: () => request<Blob>('reports.csv'),
};
