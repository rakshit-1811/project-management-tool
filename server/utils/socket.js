const jwt = require('jsonwebtoken');

let io = null;

/**
 * Initializes Socket.io on top of the given HTTP server.
 * Clients authenticate by sending their JWT in the connection query/auth,
 * then join a personal room (user:<id>) and rooms for each project they open.
 */
function initSocket(server, corsOrigin) {
  io = require('socket.io')(server, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST'],
    },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication token missing'));

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = decoded;
      next();
    } catch (err) {
      next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`Socket connected: user ${socket.user.id} (${socket.id})`);

    // Every user has a personal room for direct notifications
    socket.join(`user:${socket.user.id}`);

    // Client asks to join a project board room to receive live updates
    socket.on('join_project', (projectId) => {
      socket.join(`project:${projectId}`);
    });

    socket.on('leave_project', (projectId) => {
      socket.leave(`project:${projectId}`);
    });

    socket.on('disconnect', () => {
      console.log(`Socket disconnected: user ${socket.user.id}`);
    });
  });

  return io;
}

function getIO() {
  if (!io) throw new Error('Socket.io not initialized yet');
  return io;
}

module.exports = { initSocket, getIO };
