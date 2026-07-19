const express = require('express');
const pool = require('../config/db');
const authenticate = require('../middleware/auth');
const requireProjectMember = require('../middleware/projectAccess');
const { notifyUser } = require('../utils/notify');
const { getIO } = require('../utils/socket');

const router = express.Router();
router.use(authenticate);

// GET /api/projects - list all projects the current user belongs to
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, pm.role,
              (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count,
              (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS member_count
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = $1
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );
    res.json({ projects: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error fetching projects.' });
  }
});

// POST /api/projects - create a new project (creator becomes owner)
router.post('/', async (req, res) => {
  const client = await pool.connect();
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Project name is required.' });

    await client.query('BEGIN');

    const projectResult = await client.query(
      `INSERT INTO projects (name, description, owner_id) VALUES ($1, $2, $3) RETURNING *`,
      [name.trim(), description || '', req.user.id]
    );
    const project = projectResult.rows[0];

    await client.query(
      `INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [project.id, req.user.id]
    );

    await client.query('COMMIT');
    res.status(201).json({ project });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Server error creating project.' });
  } finally {
    client.release();
  }
});

// GET /api/projects/:projectId - project details + members
router.get('/:projectId', requireProjectMember, async (req, res) => {
  try {
    const projectResult = await pool.query('SELECT * FROM projects WHERE id = $1', [req.projectId]);
    if (projectResult.rows.length === 0) return res.status(404).json({ error: 'Project not found.' });

    const membersResult = await pool.query(
      `SELECT u.id, u.name, u.email, u.avatar_color, pm.role
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = $1
       ORDER BY pm.role, u.name`,
      [req.projectId]
    );

    res.json({ project: projectResult.rows[0], members: membersResult.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error fetching project.' });
  }
});

// POST /api/projects/:projectId/members - invite/add a member by email
router.post('/:projectId/members', requireProjectMember, async (req, res) => {
  try {
    if (req.membership.role !== 'owner') {
      return res.status(403).json({ error: 'Only the project owner can add members.' });
    }

    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required.' });

    const userResult = await pool.query('SELECT id, name FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'No user found with that email. They need to register first.' });
    }
    const invitedUser = userResult.rows[0];

    const existing = await pool.query(
      'SELECT id FROM project_members WHERE project_id = $1 AND user_id = $2',
      [req.projectId, invitedUser.id]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'This user is already a member of the project.' });
    }

    await pool.query(
      `INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'member')`,
      [req.projectId, invitedUser.id]
    );

    const projectResult = await pool.query('SELECT name FROM projects WHERE id = $1', [req.projectId]);

    await notifyUser({
      userId: invitedUser.id,
      type: 'added_to_project',
      message: `You were added to project "${projectResult.rows[0].name}"`,
      projectId: req.projectId,
    });

    getIO().to(`project:${req.projectId}`).emit('member:added', { projectId: req.projectId, user: invitedUser });

    res.status(201).json({ message: `${invitedUser.name} added to project.` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error adding member.' });
  }
});

// DELETE /api/projects/:projectId - delete a project (owner only)
router.delete('/:projectId', requireProjectMember, async (req, res) => {
  try {
    if (req.membership.role !== 'owner') {
      return res.status(403).json({ error: 'Only the project owner can delete this project.' });
    }
    await pool.query('DELETE FROM projects WHERE id = $1', [req.projectId]);
    getIO().to(`project:${req.projectId}`).emit('project:deleted', { projectId: req.projectId });
    res.json({ message: 'Project deleted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error deleting project.' });
  }
});

module.exports = router;
