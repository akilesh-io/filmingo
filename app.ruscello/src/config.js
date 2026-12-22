// URL of the api.ruscello server (Socket.IO and the movie API). Inlined at build time.
export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
