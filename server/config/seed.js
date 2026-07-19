// Optional: populates the database with demo users, a project, tasks and comments.
// Run with: npm run seed  (after tables are created via schema.sql)

const bcrypt = require('bcryptjs');
const pool = require('./db');

async function seed() {
  try {
    const passwordHash = await bcrypt.hash('password123', 10);

    const usersResult = await pool.query(
      `INSERT INTO users (name, email, password_hash, avatar_color) VALUES
       ('Ada Lovelace', 'ada@example.com', $1, '#3454D1'),
       ('Alan Turing', 'alan@example.com', $1, '#FF6B4A'),
       ('Grace Hopper', 'grace@example.com', $1, '#29A86B')
       RETURNING id, name`,
      [passwordHash]
    );
    const [ada, alan, grace] = usersResult.rows;
    console.log('Created demo users (password for all: password123):', usersResult.rows.map(u => u.name).join(', '));

    const projectResult = await pool.query(
      `INSERT INTO projects (name, description, owner_id) VALUES ($1, $2, $3) RETURNING id`,
      ['Website Relaunch', 'Redesign and rebuild the company marketing site.', ada.id]
    );
    const projectId = projectResult.rows[0].id;

    await pool.query(
      `INSERT INTO project_members (project_id, user_id, role) VALUES
       ($1, $2, 'owner'), ($1, $3, 'member'), ($1, $4, 'member')`,
      [projectId, ada.id, alan.id, grace.id]
    );

    const tasksResult = await pool.query(
      `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, created_by, position) VALUES
       ($1, 'Wireframe homepage', 'Sketch low-fidelity wireframes for the new homepage layout.', 'todo', 'high', $2, $3, 0),
       ($1, 'Set up CI pipeline', 'Configure GitHub Actions to run tests on every PR.', 'in_progress', 'medium', $4, $3, 0),
       ($1, 'Draft content copy', 'Write copy for the About and Services pages.', 'done', 'low', $2, $3, 0)
       RETURNING id`,
      [projectId, alan.id, ada.id, grace.id]
    );

    await pool.query(
      `INSERT INTO comments (task_id, user_id, content) VALUES ($1, $2, $3)`,
      [tasksResult.rows[0].id, ada.id, 'Let\'s align on mobile-first layout before starting desktop.']
    );

    console.log('Seed complete. Demo project ID:', projectId);
    process.exit(0);
  } catch (err) {
    console.error('Seed failed:', err);
    process.exit(1);
  }
}

seed();
