// Relays playback events between sockets in the same room. The server holds
// no playback state: each event is rebroadcast to everyone else in the room.

const RELAYED_EVENTS = {
  playPause: "updatePlayPause",
  videoSeek: "updateSeek",
  Winds: "updateWinds", // skip back / forward
  syncVideo: "updateVideo",
  "room-video-id": "room-video-id", // shared video URL
};

const registerStreamHandlers = (socket) => {
  socket.on("join", (data) => {
    socket.join(data.room);
    socket.data.room = data.room;
    socket.to(data.room).emit("new", { socketId: data.socketId });
  });

  for (const [incoming, outgoing] of Object.entries(RELAYED_EVENTS)) {
    socket.on(incoming, (payload, data) => {
      socket.to(data.room).emit(outgoing, payload);
    });
  }

  socket.on("disconnect", () => {
    if (socket.data.room) {
      socket.to(socket.data.room).emit("user-disconnected", socket.id);
    }
  });
};

module.exports = registerStreamHandlers;
