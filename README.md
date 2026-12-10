# Readback for ATC24

Listens to your ATC24 voice channel, writes down what the controller says, and shows what you need to do in plain words.

- **Live ATC:** your instructions as airport signs, what to say back, and a log of every call
- **Ready light:** red means not ready, yellow means working, green means ready to go. It turns green after about a minute, or sooner once it has heard enough
- **Follows your frequency:** it works out every controller on your route, hears when you change channel, and moves with you
- **Callsigns:** type `EZY1581` or `HARD1581`, it knows they are the same flight
- **Flight plan maker:** your route on the official PTFS chart, the controllers you will pass, and a `/createflightplan` command to copy
- **What to do next:** 13 steps from clearance to parking. Each shows what to say and what ATC will answer, and moves on by itself when it hears your instruction. The wording follows the community [ATC24 pilot guide](https://atc24guides.pages.dev/)
- **FlightEye:** one click opens the real [flighteye.org](https://flighteye.org) beside Readback
- **Live map (optional):** a simple map of everyone flying, with ATC on duty

Fan-made. Not run by ATC24, FlightEye, Roblox or Discord. For the game only, never for real flying.

## Try it on your computer

You need [Node](https://nodejs.org) 18 or newer. In this folder, run:

```bash
node server.mjs
```

Open http://localhost:5173 and press **Preview on this computer**. The live map works straight away.

## Put it on GitHub

1. Make a new public repository on GitHub and upload everything in this folder, with `index.html` at the top level.
2. In the repository, open **Settings > Pages**. Choose **Deploy from a branch**, pick `main` and `/ (root)`, then save.
3. After a minute your site is at `https://YOURNAME.github.io/YOURREPO/`.

### Turn on Discord sign-in

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and make a new application.
2. Open **OAuth2**. Under **Redirects** add your site address exactly, with the `/` at the end. To test sign-in on your computer, also add `http://localhost:5173/`.
3. Turn on **Public Client** if you see it.
4. Copy the **Client ID** into `discordClientId` in `config.js`.

Never put the client secret in this project. It is not needed.

### The app

The app shows this same website, so most updates only need the website files. It adds what a website is not allowed to do:

- reads ATC24's live data, so it finds your plane, your stand and the ATIS, and loads the flight plan you file in Discord
- hears the computer's sound, so you can use the normal Discord app
- shows pop-ups over the game with what to do and what to say

Put `Readback-Mac.zip` and `Readback-Windows.zip` in a GitHub release (Releases, Draft a new release). Keep those exact names, or the download buttons stop working. To build them again, see the top of `app/build.mjs`.

The app is not registered with Apple or Microsoft, so both show a warning the first time.

### Optional: live data on the website too

ATC24's live data does not let other websites read it directly. A small free relay can pass it on: put `worker/worker.js` in a free [Cloudflare](https://dash.cloudflare.com) Worker and copy its address into `liveDataUrl` in `config.js`. The app does not need this.

ATC24 can change or limit this data. Check their rules for developers before you share it widely.

## How to use it

In the app: join the voice channel in Discord, type your Roblox username, then press **Start listening**.

On the website:

1. Open `discord.com/app` in a Chrome or Edge tab and join the ATC voice channel there.
2. In Readback press **Start listening**, choose that tab, and turn on **Also share tab audio**.
3. Stay muted until the panel turns green.
4. Do the same for the airport you are going to, for example while cruising. Pick it in the list first, so the time counts for the right airport.

## Good to know

- **Discord sign-in does not let a website hear a voice channel.** Discord has no permission for that. The sound comes from the tab you share.
- **What learning does.** It learns how long this controller pauses, how loud they are, and which runways and taxiways they use. It uses the pauses and loudness to split calls correctly. It does not retrain the speech model. Green needs one minute with at least one voice heard, or four ATC calls with 12 seconds of speech. Learning is kept for 6 hours and starts again if live data shows a new controller.
- **How it follows you.** Discord does not tell websites which channel you are in, so Readback goes by what it hears: who ATC sends you to, and the name people say on the radio. If it picks the wrong one, choose the right one in the list.
- **Privacy.** Sound is turned into text in your browser. It is not saved or uploaded. Other people are in the channel, so check that the server's rules allow live captions.
- **Why FlightEye opens in its own window.** Its owners have blocked other websites from showing it inside a page. If they ever allow your site, it can be moved inside.
- **Stands.** Positions are measured from the official ground charts and are close, not exact. "Around stand 7" means check the number on the ground. Small airports have no stand numbers.
- **It can mishear.** If you are unsure, ask ATC to say again.
- **The sign-in is a front door, not a lock.** On a GitHub site all code is public, so it cannot truly keep someone out.

## Tests

```bash
node --test tests/
```

## Credits

Airport, waypoint and flight plan facts were checked against ATC24's live feed and these community projects: [atc24radar](https://github.com/t-arpin/atc24radar), [24SPY](https://github.com/tiaguinho2009/24SPY), [ATC-24 Flight Plan Generator](https://github.com/DragonFishLIVE/atc24flightplangenerator.github.io). Map positions are approximate. Speech recognition uses [Whisper](https://huggingface.co/onnx-community/whisper-base.en) through [Transformers.js](https://github.com/huggingface/transformers.js).

The stand and taxiway positions in `js/stands.js` are also measured from the PTFS ground charts, and were lined up with the game using [ATC24 Radar](https://atc24-radar-mauve.vercel.app).

## Changing the code
After editing anything in `js/`, `css/`, `config.js` or `map.webp`, run `node version.mjs` before uploading. It gives the files a new version number, so nobody's browser mixes old and new files.

## Map licence
The PTFS Charts are available at https://github.com/Treelon/ptfs-charts, and are licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `map.webp` is their enroute chart, cropped and coloured in. `js/stands.js` is measured from their ground charts. Both are shared under the same licence. The chart is not to scale. Waypoints that ATC24 uses but the chart does not print are placed approximately.
