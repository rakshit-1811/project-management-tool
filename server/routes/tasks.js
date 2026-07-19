const express = require('express');
const pool = require('../config/db');
const authenticate = require('../middleware/auth');
const requireProjectMember = require('../middleware/projectAccess');
const { notifyUser } = require('../utils/notify');
const { getIO } = require('../utils/socket');

const router = express.Router();
router.use(authenticate);

// GET /api/tasks/project/:projectId - all tasks for a project (grouped by status on the client)
router.get('/project/:projectId', requireProjectMember, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, 
              a.name AS assignee_name, a.avatar_color AS assignee_color,
              c.name AS creator_name,
              (SELECT COUNT(*) FROM comments cm WHERE cm.task_id = t.id) AS comment_count
       FROM tasks t
       LEFT JOIN users a ON a.id = t.assignee_id
       LEFT JOIN users c ON c.id = t.created_by
       WHERE t.project_id = $1
       ORDER BY t.status, t.position ASC, t.created_at ASC`,
      [req.projectId]
    );
    res.json({ tasks: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error fetching tasks.' });
  }
});

// POST /api/tasks - create a task
router.post('/', requireProjectMember, async (req, res) => {
  try {
    const { title, description, assignee_id, priority, due_date } = req.body;
    if (!title) return res.status(400).json({ error: 'Task title is required.' });

    const posResult = await pool.query(
      `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM tasks WHERE project_id = $1 AND status = 'todo'`,
      [req.projectId]
    );

    const result = await pool.query(
      `INSERT INTO tasks (project_id, title, description, assignee_id, created_by, priority, due_date, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [req.projectId, title.trim(), description || '', assignee_id || null, req.user.id,
       priority || 'medium', due_date || null, posResult.rows[0].next_pos]
    );
    const task = result.rows[0];

    if (assignee_id && assignee_id != req.user.id) {
      await notifyUser({
        userId: assignee_id,
        type: 'task_assigned',
        message: `${req.user.name} assigned you a task: "${task.title}"`,
        projectId: req.projectId,
        taskId: task.id,
      });
    }

    getIO().to(`project:${req.projectId}`).emit('task:created', task);
    res.status(201).json({ task });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error creating task.' });
  }
});

// PUT /api/tasks/:taskId - update task fields (title, description, priority, due date, assignee)
router.put('/:taskId', async (req, res) => {
  try {
    const { taskId } = req.params;
    const taskCheck = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
    if (taskCheck.rows.length === 0) return res.status(404).json({ error: 'Task not found.' });
    const existingTask = taskCheck.rows[0];

    const memberCheck = await pool.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [existingTask.project_id, req.user.id]
    );
    if (memberCheck.rows.length === 0) return res.status(403).json({ error: 'Not a member of this project.' });

    const { title, description, priority, due_date, assignee_id } = req.body;

    const result = await pool.query(
      `UPDATE tasks SET
         title = COALESCE($1, title),
         description = COALESCE($2, description),
         priority = COALESCE($3, priority),
         due_date = $4,
         assignee_id = $5,
         updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [title, description, priority, due_date ?? existingTask.due_date,
       assignee_id !== undefined ? assignee_id : existingTask.assignee_id, taskId]
    );
    const task = result.rows[0];

    if (assignee_id && assignee_id != existingTask.assignee_id && assignee_id != req.user.id) {
      await notifyUser({
        userId: assignee_id,
        type: 'task_assigned',
        message: `${req.user.name} assigned you a task: "${task.title}"`,
        projectId: task.project_id,
        taskId: task.id,
      });
    }

    getIO().to(`project:${task.project_id}`).emit('task:updated', task);
    res.json({ task });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error updating task.' });
  }
});

// PATCH /api/tasks/:taskId/move - move task to a new status/column (drag-and-drop)
router.patch('/:taskId/move', async (req, res) => {
  try {
    const { taskId } = req.params;
    const { status, position } = req.body;
    const validStatuses = ['todo', 'in_progress', 'done'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const taskCheck = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
    if (taskCheck.rows.length === 0) return res.status(404).json({ error: 'Task not found.' });
    const existingTask = taskCheck.rows[0];

    const memberCheck = await pool.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [existingTask.project_id, req.user.id]
    );
    if (memberCheck.rows.length === 0) return res.status(403).json({ error: 'Not a member of this project.' });

    const result = await pool.query(
      `UPDATE tasks SET status = $1, position = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [status, position ?? 0, taskId]
    );
    const task = result.rows[0];

    getIO().to(`project:${task.project_id}`).emit('task:moved', task);
    res.json({ task });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error moving task.' });
  }
});

// DELETE /api/tasks/:taskId
router.delete('/:taskId', async (req, res) => {
  try {
    const { taskId } = req.params;
    const taskCheck = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
    if (taskCheck.rows.length === 0) return res.status(404).json({ error: 'Task not found.' });
    const existingTask = taskCheck.rows[0];

    const memberCheck = await pool.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [existingTask.project_id, req.user.id]
    );
    if (memberCheck.rows.length === 0) return res.status(403).json({ error: 'Not a member of this project.' });

    await pool.query('DELETE FROM tasks WHERE id = $1', [taskId]);
    getIO().to(`project:${existingTask.project_id}`).emit('task:deleted', { id: Number(taskId), project_id: existingTask.project_id });
    res.json({ message: 'Task deleted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error deleting task.' });
  }
});

module.exports = router;
