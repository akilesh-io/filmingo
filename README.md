
<p align="right">
I abandoned this project but you don't, If you like this project own it
  <br />-Akilesh
</p>

<a href="https://blog.akilesh.in/filmingo/">Developer note</a>

<p align="center">
  <a href="https://filmingo.us/">
    <img src="https://res.cloudinary.com/davkfrmah/image/upload/v1684239381/Filmingo/flamingo_logo.png" alt="Logo" width="100" height="100">
  </a>

  <h3 align="center">Filmingo - Watch Movies Together </h3>

  <p align="center">
    A video player that allows you to watch synchronized content with your friends and family.
    <br />
    <br />
    <a href="https://github.com/akilesh-io/api.ruscello"><img src="https://img.shields.io/badge/API-live-brightgreen.svg" alt="API"></a>
    <a href="https://us.akilesh.in/"><img src="https://img.shields.io/badge/Application-Link-blue.svg" alt="Filmingo"></a>
    <a href="https://filmingo.akilesh.in/"><img src="https://img.shields.io/badge/Landing Page-live-brightgreen.svg" alt="Filmingo"></a>
  </p>

   <br />      
    <a href=""> </a>

</p>

---

![pika-1686124715526-1x](https://github.com/akilesh-io/app.ruscello/assets/53332156/d199e338-5abb-4342-8102-2fa3539bcee7)


## Getting Started

This repo holds both halves of the app:

- `api.ruscello/`: Socket.IO server that relays playback events between people in a room (port 5000)
- `app.ruscello/`: Vite + React frontend (port 3000)

🌀 Spin up the local development servers:

```bash
# server, at localhost:5000
$ cd api.ruscello && pnpm install && pnpm dev

# frontend, at localhost:3000 (in another terminal)
$ cd app.ruscello && pnpm install && pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. To test syncing locally, open the same room in several tabs.


## 🌳 Environment Variables

| Package | Variable | Default | Purpose |
|---|---|---|---|
| `app.ruscello` | `VITE_API_URL` | `http://localhost:5000` | Socket.IO server URL. It is baked in at build time, so set it before `pnpm build`. See `.env.example`. |
| `api.ruscello` | `PORT` | `5000` | Port the server listens on |
| `api.ruscello` | `DB_PATH` | `data/filmingo.db` | SQLite database file, created on first start. Migrations in `db/migrations/` run automatically. |


## 👣 Steps

1. Create a room ➕
2. Invite your friends 🕺
3. Add video 🎬
4. Chill 🍿

## ✨ Features

✅  Minimal UI 🔮  
✅  Floating video 📺  
✅  Stream youtube videos ▶️  
✅  Local media playback 📁  
✅  Sync playback 🔄  
🔳  Stream online videos 🌐  
🔳  Torrent Streaming 🧲   
🔳  Subtitles 📄   
🔳  No refreshes needed ⌛️  


# Reference:

* React Video controler:
https://code.pieces.app/blog/react-player-customized-controls

* Responsive aspect ratio:
https://www.w3schools.com/howto/howto_css_responsive_iframes.asp

* customize MUI theme
https://mui.com/material-ui/customization/how-to-customize/

* Full screen both video and face-time
http://jsfiddle.net/zrxewhgL/
http://jsfiddle.net/j40s2bvd/

* To implement video call feature Refer this code:
https://github.com/Alamir151/zoom-clone

* Torrent streaming:
https://codesandbox.io/s/github/dbrowne24/webtorrent-react/tree/master/?file=/src/App.js
https://github.com/dbrowne24/webtorrent-react/tree/master/
https://github.com/qqdaiyu55/YanQi/blob/ab61d5933dd106fbed33ee4b6681907353c1bbc2/src/client/containers/Video.js#L9

* **[Additional Reference](https://akilesh-io.notion.site/Facetime-for-android-eb22f08b7f8248d3becdaedd438be017?pvs=4) In Notion**
