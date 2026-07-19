const pool = require('../config/db');

/**
 * Ensures the authenticated user is a member (or owner) of the project
 * referenced by req.params.projectId (or resolved from a task).
 * Attaches req.membership = { role } if found.
 */
async function requireProjectMember(req, res, next) {
  try {
    const projectId = req.params.projectId || req.body.project_id;

    if (!projectId) {
      return res.status(400).json({ error: 'project_id is required.' });
    }

    const result = await pool.query(
      'SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(403).json({ error: 'You are not a member of this project.' });
    }

    req.membership = result.rows[0];
    req.projectId = projectId;
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error checking project access.' });
  }
}

module.exports = requireProjectMember;
