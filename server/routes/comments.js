const express = require('express');
const pool = require('../config/db');
const authenticate = require('../middleware/auth');
const { notifyUser } = require('../utils/notify');
const { getIO } = require('../utils/socket');

const router = express.Router();
router.use(authenticate);

// helper: confirm the requester is a member of the project the task belongs to
async function getTaskIfMember(taskId, userId) {
  const taskResult = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
  if (taskResult.rows.length === 0) return { error: 'not_found' };
  const task = taskResult.rows[0];

  const memberResult = await pool.query(
    'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
    [task.project_id, userId]
  );
  if (memberResult.rows.length === 0) return { error: 'forbidden' };

  return { task };
}

// GET /api/comments/task/:taskId - all comments for a task
router.get('/task/:taskId', async (req, res) => {
  try {
    const { task, error } = await getTaskIfMember(req.params.taskId, req.user.id);
    if (error === 'not_found') return res.status(404).json({ error: 'Task not found.' });
    if (error === 'forbidden') return res.status(403).json({ error: 'Not a member of this project.' });

    const result = await pool.query(
      `SELECT c.*, u.name AS author_name, u.avatar_color AS author_color
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.task_id = $1 ORDER BY c.created_at ASC`,
      [task.id]
    );
    res.json({ comments: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error fetching comments.' });
  }
});

// POST /api/comments/task/:taskId - add a comment
router.post('/task/:taskId', async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Comment cannot be empty.' });

    const { task, error } = await getTaskIfMember(req.params.taskId, req.user.id);
    if (error === 'not_found') return res.status(404).json({ error: 'Task not found.' });
    if (error === 'forbidden') return res.status(403).json({ error: 'Not a member of this project.' });

    const result = await pool.query(
      `INSERT INTO comments (task_id, user_id, content) VALUES ($1, $2, $3) RETURNING *`,
      [task.id, req.user.id, content.trim()]
    );
    const commentRow = result.rows[0];

    const fullComment = {
      ...commentRow,
      author_name: req.user.name,
    };

    // Notify the assignee (if it's someone other than the commenter)
    if (task.assignee_id && task.assignee_id !== req.user.id) {
      await notifyUser({
        userId: task.assignee_id,
        type: 'comment_added',
        message: `${req.user.name} commented on "${task.title}"`,
        projectId: task.project_id,
        taskId: task.id,
      });
    }
    // Notify the task creator too, if different from commenter and assignee
    if (task.created_by !== req.user.id && task.created_by !== task.assignee_id) {
      await notifyUser({
        userId: task.created_by,
        type: 'comment_added',
        message: `${req.user.name} commented on "${task.title}"`,
        projectId: task.project_id,
        taskId: task.id,
      });
    }

    getIO().to(`project:${task.project_id}`).emit('comment:added', { taskId: task.id, comment: fullComment });

    res.status(201).json({ comment: fullComment });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error adding comment.' });
  }
});

// DELETE /api/comments/:commentId - delete own comment
router.delete('/:commentId', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM comments WHERE id = $1', [req.params.commentId]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Comment not found.' });
    const comment = result.rows[0];

    if (comment.user_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete your own comments.' });
    }

    const taskResult = await pool.query('SELECT project_id FROM tasks WHERE id = $1', [comment.task_id]);
    await pool.query('DELETE FROM comments WHERE id = $1', [req.params.commentId]);

    if (taskResult.rows.length > 0) {
      getIO().to(`project:${taskResult.rows[0].project_id}`).emit('comment:deleted', {
        taskId: comment.task_id,
        commentId: comment.id,
      });
    }

    res.json({ message: 'Comment deleted.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error deleting comment.' });
  }
});

module.exports = router;
