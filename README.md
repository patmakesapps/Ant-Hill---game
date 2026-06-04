# Ant Hill Smash

![Ant Hill Smash hero art](public/assets/hero.png)

Ant Hill Smash is a fast local multiplayer browser game where everyone on the same Wi-Fi joins the same room, clicks ants before they reach the hill, and races up the scoreboard.

## Features

- Real-time shared game state with server-sent events
- Lobby flow so players can join before a round starts
- LAN-friendly play from phones, laptops, or tablets on the same network
- Waves that ramp up over time
- Normal ants, elite ants, food bonuses, streak points, squish effects, and hill health
- No build step and no frontend framework

## Run Locally

```bash
npm install
npm start
```

Open `http://localhost:8080` in your browser.

For LAN multiplayer, start the server on one computer, then have other players open:

```text
http://<host-computer-ip>:8080
```

The app also respects `PORT` and `HOST`:

```bash
PORT=3000 HOST=0.0.0.0 npm start
```

## How To Play

1. Enter a name and join the lobby.
2. Share the host computer's LAN address with other players.
3. Start the round.
4. Click ants before they breach the hill.
5. Keep a clean streak for bonus points.

## Tech

- Node.js HTTP server
- Vanilla HTML, CSS, and JavaScript
- Canvas rendering
- Server-sent events for live updates

