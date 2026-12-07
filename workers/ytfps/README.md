# vltl-ytfps: YouTube FPS for VLTL

A tiny Cloudflare Worker. VLTL calls it when you load a YouTube link and gets back
`{"fps": 60}`. It asks YouTube's own player API through
[YouTube.js](https://github.com/LuanRT/YouTube.js) (MIT), the same way yt-dlp does.
It logs nothing; answers are cached at Cloudflare for a day per video.

Cost: free. The Workers free plan allows 100,000 requests a day, and this needs no
paid features. No credit card is needed.

## Setup (about 10 minutes, once)

1. **Cloudflare account.** Sign up at <https://dash.cloudflare.com/sign-up> (free).
2. **Create the Worker from GitHub.** In the dashboard open *Compute (Workers) >
   Workers & Pages > Create > Import a repository*. Connect GitHub when asked and
   pick `ZeroTasteGuy/zerotasteguy.github.io`.
3. **Settings on the next screen:**
   - Project name: `vltl-ytfps`
   - Production branch: `main`
   - Root directory (under *Advanced*): `workers/ytfps`
   - Build command: leave empty
   - Deploy command: `npx wrangler deploy`

   Click *Deploy*. (Until this PR is merged into `main`, pick its branch
   `claude/project-thread-mvsppj` as the branch to build, or merge first.)
4. **Test it (this is the proof of concept).** When the build is done, the dashboard
   shows the Worker's address, like `https://vltl-ytfps.<your-name>.workers.dev`.
   Open these in your browser:
   - `…workers.dev/?v=LXb3EKWsInQ` should show `{"fps":60}`
   - a 50 FPS video of yours, e.g. `…workers.dev/?v=<id>`, should show `{"fps":50}`

   If you see `{"fps":0,"error":...}` instead, YouTube is blocking Cloudflare's
   servers. Send me the error text; VLTL then simply keeps the manual FPS buttons.
5. **Switch it on in VLTL.** In `static/vltl/index.html` set
   `const YTFPS_URL='https://vltl-ytfps.<your-name>.workers.dev/'` (or just send me
   the address and I'll do it).

## Upkeep

Dependabot opens a PR when YouTube.js has an update (weekly at most). Merging it
redeploys the Worker automatically. If YouTube changes something and the Worker
fails, VLTL falls back to the manual FPS buttons until that update is merged.

Only `https://maxd.ax` (and `http://localhost:3000` for `npm start`) may call it
from a browser; edit `ORIGINS` in `src/index.js` to change that.

## Local test

```
npm install
npm run poc -- LXb3EKWsInQ   # Node, prints the FPS
npm run dev                   # local Worker on http://localhost:8787/?v=LXb3EKWsInQ
```
