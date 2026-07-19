// ============================================
// Shared logic used by both dashboard.html and board.html
// ============================================

requireAuth();
const currentUser = getCurrentUser();

function initials(name) {
  return name.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

function timeAgo(dateStr) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function showToast(message, type = 'default') {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function renderSidebarUser() {
  const el = document.getElementById('sidebar-user-info');
  if (!el || !currentUser) return;
  el.innerHTML = `
    <div class="avatar avatar-sm" style="background:${currentUser.avatar_color || '#3454D1'}">${initials(currentUser.name)}</div>
    <div style="flex:1; min-width:0;">
      <div class="name">${escapeHtml(currentUser.name)}</div>
      <a href="#" class="logout" id="logout-link">Log out</a>
    </div>
  `;
  document.getElementById('logout-link').addEventListener('click', (e) => {
    e.preventDefault();
    clearSession();
    if (window.appSocket) window.appSocket.disconnect();
    window.location.href = 'index.html';
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

// ---------- Notifications dropdown ----------
async function initNotifications() {
  const bellBtn = document.getElementById('bell-btn');
  const dropdown = document.getElementById('notif-dropdown');
  if (!bellBtn || !dropdown) return;

  bellBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const isShowing = dropdown.classList.contains('show');
    if (!isShowing) {
      await loadNotifications();
    }
    dropdown.classList.toggle('show');
  });

  document.addEventListener('click', (e) => {
    if (!dropdown.contains(e.target) && e.target !== bellBtn) {
      dropdown.classList.remove('show');
    }
  });

  document.getElementById('mark-all-read').addEventListener('click', async () => {
    await api.markAllNotificationsRead();
    await loadNotifications();
  });

  await refreshBadge();
}

async function refreshBadge() {
  try {
    const { unread_count } = await api.getNotifications();
    const badge = document.getElementById('bell-badge');
    if (unread_count > 0) {
      badge.textContent = unread_count > 9 ? '9+' : unread_count;
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  } catch (err) { /* silent */ }
}

async function loadNotifications() {
  const list = document.getElementById('notif-list');
  try {
    const { notifications } = await api.getNotifications();
    if (notifications.length === 0) {
      list.innerHTML = `<div class="notif-empty">You're all caught up.</div>`;
      return;
    }
    list.innerHTML = notifications.map(n => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}">
        <div class="notif-dot" style="visibility:${n.is_read ? 'hidden' : 'visible'}"></div>
        <div>
          <div class="msg">${escapeHtml(n.message)}</div>
          <div class="time">${timeAgo(n.created_at)}</div>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('.notif-item').forEach(item => {
      item.addEventListener('click', async () => {
        const id = item.dataset.id;
        await api.markNotificationRead(id);
        item.classList.remove('unread');
        item.querySelector('.notif-dot').style.visibility = 'hidden';
        refreshBadge();
      });
    });

    refreshBadge();
  } catch (err) {
    list.innerHTML = `<div class="notif-empty">Couldn't load notifications.</div>`;
  }
}

function notifDropdownHTML() {
  return `
    <div class="bell-wrap">
      <button class="bell-btn" id="bell-btn">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
        <span class="bell-badge" id="bell-badge" style="display:none;"></span>
      </button>
      <div class="notif-dropdown" id="notif-dropdown">
        <div class="notif-header">
          <h4>Notifications</h4>
          <button id="mark-all-read">Mark all read</button>
        </div>
        <div id="notif-list"><div class="notif-empty">Loading...</div></div>
      </div>
    </div>
  `;
}

// ---------- Socket connection shared across pages ----------
function setupGlobalSocket() {
  window.appSocket = connectSocket();
  if (!window.appSocket) return window.appSocket;

  window.appSocket.on('notification:new', (notification) => {
    showToast(notification.message);
    refreshBadge();
  });

  return window.appSocket;
}
