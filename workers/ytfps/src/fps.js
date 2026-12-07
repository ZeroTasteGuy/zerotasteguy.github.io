// Reads a YouTube video's frame rate the way yt-dlp does: by asking YouTube's
// own player API for the video's formats. YouTube.js keeps up with YouTube's
// changes, so updating that package (Dependabot does it) is all the upkeep.
const CLIENTS = ['WEB', 'IOS', 'TV', 'ANDROID', 'MWEB'];

export async function videoFps(yt, id) {
  let reason = 'no formats';
  for (const client of CLIENTS) {
    try {
      const info = await yt.getBasicInfo(id, { client });
      const sd = info.streaming_data;
      const formats = [...(sd?.adaptive_formats || []), ...(sd?.formats || [])];
      const fps = Math.max(0, ...formats.filter(f => f.has_video !== false && f.fps > 0).map(f => f.fps));
      if (fps > 0) return { fps, client };
      reason = info.playability_status?.status || reason;
    } catch (e) {
      reason = String(e?.message || e).slice(0, 120);
    }
  }
  return { fps: 0, reason };
}
