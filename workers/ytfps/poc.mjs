// Proof of concept: run with Node to check YouTube answers from this machine.
import { Innertube } from 'youtubei.js';
import { videoFps } from './src/fps.js';
const yt = await Innertube.create({ retrieve_player: false, generate_session_locally: true });
for (const id of process.argv.slice(2)) console.log(id, JSON.stringify(await videoFps(yt, id)));
