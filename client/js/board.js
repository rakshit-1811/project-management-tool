// ============================================
// Board page logic
// ============================================

document.getElementById('notif-mount').innerHTML = notifDropdownHTML();
renderSidebarUser();
initNotifications();

const urlParams = new URLSearchParams(window.location.search);
const projectId = urlParams.get('id');
if (!projectId) window.location.href = 'dashboard.html';

let project = null;
let members = [];
let tasks = [];
let activeTaskId = null;

const STATUSES = ['todo', 'in_progress', 'done'];

// ---------- Initial load ----------
async function loadBoard() {
  try {
    const [{ project: p, members: m }, { tasks: t }] = await Promise.all([
      api.getProject(projectId),
      api.getTasks(projectId),
    ]);
    project = p;
    members = m;
    tasks = t;

    document.getElementById('board-title').textContent = project.name;
    renderMemberStack();
    populateAssigneeDropdowns();
    renderColumns();

    const socket = setupGlobalSocket();
    if (socket) {
      socket.emit('join_project', projectId);
      registerSocketListeners(socket);
    }
  } catch (err) {
    document.getElementById('board-title').textContent = 'Error loading board';
    showToast(err.message, 'error');
  }
}

function renderMemberStack() {
  document.getElementById('member-stack').innerHTML = members.map(m => `
    <div class="avatar avatar-sm" style="background:${m.avatar_color}" title="${escapeHtml(m.name)}">${initials(m.name)}</div>
  `).join('');
}

function populateAssigneeDropdowns() {
  const options = `<option value="">Unassigned</option>` + members.map(m =>
    `<option value="${m.id}">${escapeHtml(m.name)}</option>`
  ).join('');
  document.getElementById('new-task-assignee').innerHTML = options;
  document.getElementById('detail-assignee').innerHTML = options;
}

// ---------- Rendering columns ----------
function renderColumns() {
  STATUSES.forEach(status => {
    const container = document.getElementById(`cards-${status}`);
    const columnTasks = tasks.filter(t => t.status === status).sort((a, b) => a.position - b.position);
    document.getElementById(`count-${status}`).textContent = columnTasks.length;

    container.innerHTML = columnTasks.map(t => taskCardHTML(t)).join('');

    container.querySelectorAll('.task-card').forEach(card => {
      card.addEventListener('click', () => openTaskDetail(Number(card.dataset.id)));
      card.addEventListener('dragstart', handleDragStart);
      card.addEventListener('dragend', handleDragEnd);
    });
  });

  updateProgressBar();
}

function taskCardHTML(t) {
  const isOverdue = t.due_date && new Date(t.due_date) < new Date() && t.status !== 'done';
  return `
    <div class="task-card priority-${t.priority}" draggable="true" data-id="${t.id}">
      <h4>${escapeHtml(t.title)}</h4>
      <div class="task-meta">
        <div class="badges">
          ${t.due_date ? `<span class="badge ${isOverdue ? 'badge-overdue' : 'badge-due'}">${formatDate(t.due_date)}</span>` : ''}
          ${t.comment_count > 0 ? `<span class="badge badge-comments">💬 ${t.comment_count}</span>` : ''}
        </div>
        ${t.assignee_name ? `<div class="avatar avatar-sm" style="background:${t.assignee_color}" title="${escapeHtml(t.assignee_name)}">${initials(t.assignee_name)}</div>` : ''}
      </div>
    </div>
  `;
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function updateProgressBar() {
  const total = tasks.length;
  const done = tasks.filter(t => t.status === 'done').length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  document.getElementById('board-progress-fill').style.width = `${pct}%`;
}

// ---------- Drag and drop ----------
let draggedTaskId = null;

function handleDragStart(e) {
  draggedTaskId = Number(e.target.dataset.id);
  e.target.classList.add('dragging');
}
function handleDragEnd(e) {
  e.target.classList.remove('dragging');
}

document.querySelectorAll('.column-cards').forEach(col => {
  col.addEventListener('dragover', (e) => {
    e.preventDefault();
    col.classList.add('drag-over');
  });
  col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
  col.addEventListener('drop', async (e) => {
    e.preventDefault();
    col.classList.remove('drag-over');
    const newStatus = col.dataset.status;
    if (draggedTaskId == null) return;

    const task = tasks.find(t => t.id === draggedTaskId);
    if (!task || task.status === newStatus) return;

    const newPosition = tasks.filter(t => t.status === newStatus).length;

    // Optimistic update
    task.status = newStatus;
    task.position = newPosition;
    renderColumns();

    try {
      await api.moveTask(draggedTaskId, newStatus, newPosition);
    } catch (err) {
      showToast('Could not move task: ' + err.message, 'error');
      loadBoard();
    }
  });
});

// ---------- Add task (per column button) ----------
let targetStatusForNewTask = 'todo';
document.querySelectorAll('.add-card-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    targetStatusForNewTask = btn.dataset.status;
    openTaskCreateModal();
  });
});

const taskCreateModal = document.getElementById('task-create-modal');
function openTaskCreateModal() {
  taskCreateModal.classList.add('show');
  document.getElementById('new-task-title').focus();
}
function closeTaskCreateModal() {
  taskCreateModal.classList.remove('show');
  document.getElementById('task-create-form').reset();
  document.getElementById('task-create-error').classList.remove('show');
}
document.getElementById('close-task-create').addEventListener('click', closeTaskCreateModal);
document.getElementById('cancel-task-create').addEventListener('click', closeTaskCreateModal);
taskCreateModal.addEventListener('click', (e) => { if (e.target === taskCreateModal) closeTaskCreateModal(); });

document.getElementById('submit-task-create').addEventListener('click', async () => {
  const title = document.getElementById('new-task-title').value.trim();
  const errorEl = document.getElementById('task-create-error');
  if (!title) {
    errorEl.textContent = 'Task title is required.';
    errorEl.classList.add('show');
    return;
  }

  const payload = {
    title,
    description: document.getElementById('new-task-desc').value.trim(),
    assignee_id: document.getElementById('new-task-assignee').value || null,
    priority: document.getElementById('new-task-priority').value,
    due_date: document.getElementById('new-task-due').value || null,
  };

  try {
    const { task } = await api.createTask(projectId, payload);
    // If created for a non-'todo' column, move it right away
    if (targetStatusForNewTask !== 'todo') {
      await api.moveTask(task.id, targetStatusForNewTask, 0);
      task.status = targetStatusForNewTask;
    }
    tasks.push(task);
    renderColumns();
    closeTaskCreateModal();
    showToast('Task created', 'success');
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.add('show');
  }
});

// ---------- Task detail modal ----------
const taskDetailModal = document.getElementById('task-detail-modal');

async function openTaskDetail(taskId) {
  activeTaskId = taskId;
  const task = tasks.find(t => t.id === taskId);
  if (!task) return;

  document.getElementById('detail-task-title').textContent = task.title;
  document.getElementById('detail-task-desc').textContent = task.description || 'No description provided.';
  document.getElementById('detail-assignee').value = task.assignee_id || '';
  document.getElementById('detail-priority').value = task.priority;
  document.getElementById('detail-due').value = task.due_date ? task.due_date.split('T')[0] : '';

  taskDetailModal.classList.add('show');
  await loadComments(taskId);
}

function closeTaskDetail() {
  taskDetailModal.classList.remove('show');
  activeTaskId = null;
}
document.getElementById('close-task-detail').addEventListener('click', closeTaskDetail);
taskDetailModal.addEventListener('click', (e) => { if (e.target === taskDetailModal) closeTaskDetail(); });

// Auto-save on field change
document.getElementById('detail-assignee').addEventListener('change', async (e) => {
  if (!activeTaskId) return;
  try {
    const { task } = await api.updateTask(activeTaskId, { assignee_id: e.target.value || null });
    updateLocalTask(task);
  } catch (err) { showToast(err.message, 'error'); }
});
document.getElementById('detail-priority').addEventListener('change', async (e) => {
  if (!activeTaskId) return;
  try {
    const { task } = await api.updateTask(activeTaskId, { priority: e.target.value });
    updateLocalTask(task);
  } catch (err) { showToast(err.message, 'error'); }
});
document.getElementById('detail-due').addEventListener('change', async (e) => {
  if (!activeTaskId) return;
  try {
    const { task } = await api.updateTask(activeTaskId, { due_date: e.target.value || null });
    updateLocalTask(task);
  } catch (err) { showToast(err.message, 'error'); }
});

document.getElementById('delete-task-btn').addEventListener('click', async () => {
  if (!activeTaskId) return;
  if (!confirm('Delete this task? This cannot be undone.')) return;
  try {
    await api.deleteTask(activeTaskId);
    tasks = tasks.filter(t => t.id !== activeTaskId);
    renderColumns();
    closeTaskDetail();
    showToast('Task deleted', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

function updateLocalTask(updatedTask) {
  const idx = tasks.findIndex(t => t.id === updatedTask.id);
  if (idx !== -1) tasks[idx] = { ...tasks[idx], ...updatedTask };
  renderColumns();
}

// ---------- Comments ----------
async function loadComments(taskId) {
  const list = document.getElementById('comments-list');
  list.innerHTML = '<p style="font-size:13px; color:var(--ink-faint);">Loading comments...</p>';
  try {
    const { comments } = await api.getComments(taskId);
    if (comments.length === 0) {
      list.innerHTML = '<p style="font-size:13px; color:var(--ink-faint);">No comments yet. Start the conversation.</p>';
      return;
    }
    list.innerHTML = comments.map(c => commentHTML(c)).join('');
  } catch (err) {
    list.innerHTML = `<p style="font-size:13px; color:var(--danger);">Could not load comments.</p>`;
  }
}

function commentHTML(c) {
  return `
    <div class="comment-item">
      <div class="avatar avatar-sm" style="background:${c.author_color || '#3454D1'}">${initials(c.author_name)}</div>
      <div class="comment-bubble">
        <div class="author">${escapeHtml(c.author_name)}</div>
        <div class="text">${escapeHtml(c.content)}</div>
        <div class="time">${timeAgo(c.created_at)}</div>
      </div>
    </div>
  `;
}

document.getElementById('send-comment-btn').addEventListener('click', submitComment);
document.getElementById('new-comment-input').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') submitComment();
});

async function submitComment() {
  const input = document.getElementById('new-comment-input');
  const content = input.value.trim();
  if (!content || !activeTaskId) return;

  try {
    await api.addComment(activeTaskId, content);
    input.value = '';
    await loadComments(activeTaskId);
    const task = tasks.find(t => t.id === activeTaskId);
    if (task) { task.comment_count = (task.comment_count || 0) + 1; renderColumns(); }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ---------- Members modal ----------
const membersModal = document.getElementById('members-modal');
document.getElementById('manage-members-btn').addEventListener('click', () => {
  renderMembersList();
  membersModal.classList.add('show');
});
document.getElementById('close-members-modal').addEventListener('click', () => membersModal.classList.remove('show'));
membersModal.addEventListener('click', (e) => { if (e.target === membersModal) membersModal.classList.remove('show'); });

function renderMembersList() {
  document.getElementById('members-list').innerHTML = members.map(m => `
    <div class="member-row">
      <div class="avatar avatar-sm" style="background:${m.avatar_color}">${initials(m.name)}</div>
      <div class="info">
        <div class="n">${escapeHtml(m.name)}</div>
        <div class="e">${escapeHtml(m.email)}</div>
      </div>
      <span class="role-pill">${m.role}</span>
    </div>
  `).join('');
}

document.getElementById('invite-btn').addEventListener('click', async () => {
  const emailInput = document.getElementById('invite-email');
  const errorEl = document.getElementById('invite-error');
  errorEl.classList.remove('show');
  const email = emailInput.value.trim();
  if (!email) return;

  try {
    await api.addMember(projectId, email);
    emailInput.value = '';
    showToast('Member added', 'success');
    const { members: updatedMembers } = await api.getProject(projectId);
    members = updatedMembers;
    renderMemberStack();
    populateAssigneeDropdowns();
    renderMembersList();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.add('show');
  }
});

// ---------- Real-time socket listeners ----------
function registerSocketListeners(socket) {
  socket.on('task:created', (task) => {
    if (task.project_id != projectId) return;
    if (tasks.some(t => t.id === task.id)) return;
    tasks.push(task);
    renderColumns();
  });

  socket.on('task:updated', (task) => {
    if (task.project_id != projectId) return;
    updateLocalTask(task);
  });

  socket.on('task:moved', (task) => {
    if (task.project_id != projectId) return;
    updateLocalTask(task);
  });

  socket.on('task:deleted', ({ id, project_id: pid }) => {
    if (pid != projectId) return;
    tasks = tasks.filter(t => t.id !== id);
    renderColumns();
    if (activeTaskId === id) closeTaskDetail();
  });

  socket.on('comment:added', ({ taskId, comment }) => {
    const task = tasks.find(t => t.id === taskId);
    if (task) {
      task.comment_count = (task.comment_count || 0) + 1;
      renderColumns();
    }
    if (activeTaskId === taskId) {
      loadComments(taskId);
    }
  });

  socket.on('member:added', ({ projectId: pid }) => {
    if (pid != projectId) return;
    api.getProject(projectId).then(({ members: m }) => {
      members = m;
      renderMemberStack();
      populateAssigneeDropdowns();
    });
  });

  socket.on('project:deleted', ({ projectId: pid }) => {
    if (pid != projectId) return;
    showToast('This project was deleted', 'error');
    setTimeout(() => window.location.href = 'dashboard.html', 1500);
  });
}

loadBoard();
