const pool = require('../config/db');
const { getIO } = require('./socket');

/**
 * Creates a notification row for a user and emits it in real time
 * to that user's personal socket room, if they're connected.
 *
 * @param {Object} opts
 * @param {number} opts.userId - recipient
 * @param {string} opts.type - 'task_assigned' | 'comment_added' | 'added_to_project' | 'task_updated'
 * @param {string} opts.message
 * @param {number} [opts.projectId]
 * @param {number} [opts.taskId]
 */
async function notifyUser({ userId, type, message, projectId = null, taskId = null }) {
  const result = await pool.query(
    `INSERT INTO notifications (user_id, type, message, project_id, task_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, type, message, projectId, taskId]
  );

  const notification = result.rows[0];

  try {
    getIO().to(`user:${userId}`).emit('notification:new', notification);
  } catch (err) {
    // Socket.io may not be initialized in some contexts (e.g. tests) - fail silently
    console.warn('Could not emit socket notification:', err.message);
  }

  return notification;
}

module.exports = { notifyUser };
