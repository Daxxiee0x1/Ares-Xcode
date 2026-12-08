const API_BASE = '/api/v1'

async function request(method, pathname, { body, signal } = {}) {
  const res = await fetch(`${API_BASE}${pathname}`, {
    method,
    signal,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 204) return null

  const payload = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = payload?.error?.message || `Server membalas ${res.status}`
    throw new Error(msg)
  }
  return payload?.data ?? payload
}

export const api = {
  listFiles: (signal) => request('GET', '/files?perPage=100', { signal }),
  patchFile: (nama, patch) => request('PATCH', `/files/${encodeURIComponent(nama)}`, { body: patch }),
  resetFile: (nama) => request('POST', `/files/${encodeURIComponent(nama)}/reset`),

  listTasks: (signal) => request('GET', '/tasks?perPage=100', { signal }),
  createTask: (payload) => request('POST', '/tasks', { body: payload }),
  patchTask: (id, patch) => request('PATCH', `/tasks/${encodeURIComponent(id)}`, { body: patch }),
  deleteTask: (id) => request('DELETE', `/tasks/${encodeURIComponent(id)}`),
  deleteCompletedTasks: () => request('DELETE', '/tasks?status=selesai'),

  getSettings: (signal) => request('GET', '/settings', { signal }),
  patchSettings: (patch) => request('PATCH', '/settings', { body: patch }),
  resetSettings: () => request('DELETE', '/settings'),

  getContributorCommits: (id, signal) =>
    request('GET', `/contributors/${encodeURIComponent(String(id))}/commits`, { signal }),
}
