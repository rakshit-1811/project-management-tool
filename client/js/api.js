// ============================================
// API helper - wraps fetch() with auth headers
// ============================================

const API_BASE = 'http://localhost:5000/api';

function getToken() {
  return localStorage.getItem('token');
}

function getCurrentUser() {
  const raw = localStorage.getItem('user');
  return raw ? JSON.parse(raw) : null;
}

function saveSession(user, token) {
  localStorage.setItem('user', JSON.stringify(user));
  localStorage.setItem('token', token);
}

function clearSession() {
  localStorage.removeItem('user');
  localStorage.removeItem('token');
}

function requireAuth() {
  if (!getToken()) {
    window.location.href = 'index.html';
  }
}

/**
 * Core request helper. Throws an Error with the server's message on failure.
 */
async function apiRequest(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data;
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession();
      window.location.href = 'index.html';
    }
    throw new Error(data.error || 'Something went wrong.');
  }

  return data;
}

const api = {
  register: (name, email, password) =>
    apiRequest('/auth/register', { method: 'POST', body: { name, email, password }, auth: false }),
  login: (email, password) =>
    apiRequest('/auth/login', { method: 'POST', body: { email, password }, auth: false }),
  me: () => apiRequest('/auth/me'),

  getProjects: () => apiRequest('/projects'),
  createProject: (name, description) => apiRequest('/projects', { method: 'POST', body: { name, description } }),
  getProject: (id) => apiRequest(`/projects/${id}`),
  addMember: (projectId, email) => apiRequest(`/projects/${projectId}/members`, { method: 'POST', body: { email } }),
  deleteProject: (id) => apiRequest(`/projects/${id}`, { method: 'DELETE' }),

  getTasks: (projectId) => apiRequest(`/tasks/project/${projectId}`),
  createTask: (projectId, task) => apiRequest('/tasks', { method: 'POST', body: { project_id: projectId, ...task } }),
  updateTask: (taskId, updates) => apiRequest(`/tasks/${taskId}`, { method: 'PUT', body: updates }),
  moveTask: (taskId, status, position) => apiRequest(`/tasks/${taskId}/move`, { method: 'PATCH', body: { status, position } }),
  deleteTask: (taskId) => apiRequest(`/tasks/${taskId}`, { method: 'DELETE' }),

  getComments: (taskId) => apiRequest(`/comments/task/${taskId}`),
  addComment: (taskId, content) => apiRequest(`/comments/task/${taskId}`, { method: 'POST', body: { content } }),
  deleteComment: (commentId) => apiRequest(`/comments/${commentId}`, { method: 'DELETE' }),

  getNotifications: () => apiRequest('/notifications'),
  markNotificationRead: (id) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () => apiRequest('/notifications/read-all', { method: 'PATCH' }),
};
