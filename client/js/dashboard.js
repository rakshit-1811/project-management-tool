// ============================================
// Dashboard page logic
// ============================================

document.getElementById('notif-mount').innerHTML = notifDropdownHTML();
renderSidebarUser();
initNotifications();
setupGlobalSocket();

const gridMount = document.getElementById('project-grid-mount');

async function loadProjects() {
  try {
    const { projects } = await api.getProjects();
    renderProjects(projects);
  } catch (err) {
    gridMount.innerHTML = `<p class="error-msg">Couldn't load projects: ${escapeHtml(err.message)}</p>`;
  }
}

function renderProjects(projects) {
  if (projects.length === 0) {
    gridMount.innerHTML = `
      <div class="empty-state">
        <h3>No projects yet</h3>
        <p>Create your first project board to start assigning tasks and collaborating.</p>
      </div>`;
    return;
  }

  gridMount.innerHTML = `<div class="project-grid">${projects.map(p => `
    <a class="project-card" href="board.html?id=${p.id}">
      <div class="card-top">
        <h3>${escapeHtml(p.name)}</h3>
        <span class="role-pill">${p.role}</span>
      </div>
      <p class="desc">${escapeHtml(p.description || 'No description provided.')}</p>
      <div class="meta">
        <span>${p.task_count} task${p.task_count == 1 ? '' : 's'}</span>
        <span>${p.member_count} member${p.member_count == 1 ? '' : 's'}</span>
      </div>
    </a>
  `).join('')}</div>`;
}

// ---------- New project modal ----------
const projectModal = document.getElementById('project-modal');
const openModal = () => { projectModal.classList.add('show'); document.getElementById('project-name').focus(); };
const closeModal = () => {
  projectModal.classList.remove('show');
  document.getElementById('project-form').reset();
  document.getElementById('project-error').classList.remove('show');
};

document.getElementById('new-project-btn').addEventListener('click', openModal);
document.getElementById('close-project-modal').addEventListener('click', closeModal);
document.getElementById('cancel-project-btn').addEventListener('click', closeModal);
projectModal.addEventListener('click', (e) => { if (e.target === projectModal) closeModal(); });

document.getElementById('submit-project-btn').addEventListener('click', async () => {
  const name = document.getElementById('project-name').value.trim();
  const description = document.getElementById('project-desc').value.trim();
  const errorEl = document.getElementById('project-error');

  if (!name) {
    errorEl.textContent = 'Project name is required.';
    errorEl.classList.add('show');
    return;
  }

  try {
    await api.createProject(name, description);
    closeModal();
    showToast('Project created', 'success');
    loadProjects();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.classList.add('show');
  }
});

loadProjects();
