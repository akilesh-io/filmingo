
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

- `api.ruscello/`: Express API (port 5000). It serves the movie catalogue at `/api/v1`, proxying and caching the content providers, and hosts a Socket.IO server kept for a future watch party.
- `app.ruscello/`: Vite + React frontend (port 3000)

🌀 Spin up the local development servers:

```bash
# server, at localhost:5000
$ cd api.ruscello && pnpm install && pnpm dev

# frontend, at localhost:3000 (in another terminal)
$ cd app.ruscello && pnpm install && pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.


## 🌳 Environment Variables

| Package | Variable | Default | Purpose |
|---|---|---|---|
| `app.ruscello` | `VITE_API_URL` | `http://localhost:5000` | api.ruscello URL (the `/api/v1` content API). It is baked in at build time, so set it before `pnpm build`. See `.env.example`. |
| `api.ruscello` | `PORT` | `5000` | Port the server listens on |
| `api.ruscello` | `PRIMARY_CATALOG` | `yts` | Provider whose rows and search make up the home screen |
| `api.ruscello` | `YTS_API_URL` | `https://movies-api.accel.li/api/v2` | YTS API base URL. The frontend never calls it: data, images and `.torrent` files go through `/api/v1` |
| `api.ruscello` | `YTS_SEARCH_INDEX` | on | `off` stops the local YTS catalogue copy (about 130 MB in the database, crawled in the background: about 8 minutes on first start, then weekly, plus hourly new additions) that lets search filter YTS by language and year |
| `api.ruscello` | `THE_MOVIE_DB_API_KEY` | (none) | TMDB key (the API Read Access Token, or the older API Key) for the TMDB catalogue under API streaming. Keep it in `api.ruscello/.env` (git-ignored, loaded at start); without it TMDB is off. See `api.ruscello/.env.example`. |
| `api.ruscello` | `CORS_ORIGINS` | localhost:3000 and the production site | Sites allowed to call the API from a browser (comma-separated, or `*`) |
| `api.ruscello` | `CACHE_DIR` | `data/cache` | Where proxied images are cached, and torrents download while streaming (deleted when idle) |
| `api.ruscello` | `DB_PATH` | `data/filmingo.db` | SQLite database file, created on first start. Migrations in `db/migrations/` run automatically. |


## 👣 Steps

1. Browse or search movies 🔎
2. Press Play 🎬
3. Chill 🍿

## ✨ Features

✅  Streaming-style catalogue 🔮  
✅  TV remote navigation 📺  
✅  Torrent streaming in a [Shaka Player](https://github.com/shaka-project/shaka-player) player ▶️  
✅  My list, Continue watching, recommendations 📌  
✅  Magnet links and `.torrent` downloads 🧲  
🔳  Watch party (sync playback with friends) 🔄  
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

SDK:
Samsung tv  - https://developer.samsung.com/smarttv/develop/extension-libraries.html
WebOS       - https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine#web-engine
Android     - 
### Existing
https://avatv.xyz/#top
### API: 
https://www.vidy.st/#overview

## TODO:  

* Back SVG on top left on a playing video 
- on hover enlarge that hovered movie thumbnail and play the video or better show some pic clips of that movie playing youtuve video is slow for a preview
- no need multipe pages just one home and on click on movie no need to take to new route /movie show it in same home page but on bottom drawer with the existing details if clicked on play then take it to video player screen
* After a series episode over show next episode to play at end (on end of a season ep play next ep with a thumbnail like play next ep with some timer like netflix)
* TV friendly UI make it less conjusted
* Add ublock to my backend api
* Scrap API for ip tv, OTT content, youtube
* Watch Youtube Movie Vdo
- QR code link with mobile and select ur movies
- advance search http://localhost:3000/search?language=ta language filter not giving me any results


- Pre Load - If I feel like watching some movie Ill add to my list so that added movie alone can be predownloaded from torrent or any other service into my server media dir and stream it directly so that the content/streaming will be faster, suggest other way to make streaming faster without buffer
  * Download Torrent in server and stream media alone `store the content in /media/ dir and let backend check for content in that dir`
- fix security issues https://github.com/akilesh-io/filmingo/security
* Multiple free cloud storage option to store media content
* CI for android tv using capacitor/webos/android
* Android tv build
* LG tv build

- ~tmdb video preview~
- ~adblock in subtitle~
~Shaka player:~
  - ~accessability TV 1st Spatial Navigation support then mobile and laptop~
  - ~righ top slide (vertical) in mobile increase sound and left vertical brightness~
  - ~Scroll back and forth horizontally should seek just like VLC control~
  - ~sub n audio should sync tool~
  - ~subtitle download option like mx/vlc~
  - ~watching a movie in english suddenly if we change language to tamil it should play in tamil at the instant without loading from 1st at 00:00~
  - ~Smooth video playback~
  - ~4K HDR support~
- ~for api based streaming use https://www.vidy.st/ for now in future it might change or use multiple provider so make the code modular I will handle adding and managing all the url from one config~
- ~Use SQlite~
- ~use octicons for svg~
- ~Like netflix on top I need to have navigation it should contain (logo) on left in center (home - should be common, torrent streaming,  api streaming (vidy), Advanced
  Search (like https://yts.pw/browse-movies, which have search by language, quality, gener, rating, year, order by  etc... but not just fetch from torrent stream from all available source) , settings)~
- ~instead of watch together I am changing this app to single person watch like a private OTT~
- ~Movie Collection / Recomendation~
- ~torrent streaming https://yts.pw/api and https://www.vidy.st/~
- ~video player with https://github.com/shaka-project/shaka-player~
- ~update my application theme by extracting colour code from theme/theme.jpeg and use it~
- ~font use manrop throught the app I have installed teh font zip in my application root move it to its dir and link with app~
- ~replace special characters like emoji and ★ etc with octicons svg~
- ~Top nav use hollow line octicons svg on selecte show it filled instead of text~
- ~Thumbnail be in horizontal format and on hover play its trailer shortclip/trailer etc... when its possible - if horizontal format image is  not available let it be vertical~
* ~Replace yarn with pnpm~
* ~Remove unused/simple package~
- ~delete file upload & playlogic~
- ~Use function based coding instead of class based code~
- ~No need room logic since my app is now like a movie streaming service, we might in future request other user to wacth with us together like a watch party~
