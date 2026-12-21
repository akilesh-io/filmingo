const { Server } = require("socket.io");
const registerStreamHandlers = require("./stream");

const io = new Server();

io.on("connection", (socket) => {
  registerStreamHandlers(socket);
});

module.exports = io;
