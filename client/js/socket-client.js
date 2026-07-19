// ============================================
// Socket.io client connection (real-time layer)
// ============================================

let socket = null;

function connectSocket() {
  const token = getToken();
  if (!token) return null;

  socket = io('http://localhost:5000', {
    auth: { token },
  });

  socket.on('connect_error', (err) => {
    console.warn('Socket connection error:', err.message);
  });

  return socket;
}

function getSocket() {
  if (!socket) return connectSocket();
  return socket;
}
