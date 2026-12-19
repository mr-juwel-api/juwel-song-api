const express = require("express");
const ytSearch = require("yt-search");

const app = express();

const RAPID_HOST = "youtube-info-download-api.p.rapidapi.com";
const VIDEO_FORMATS = ["144", "240", "360", "480", "720"];

function auth(req, res) {
  const keys = (process.env.MY_KEY || "")
    .split(",").map(k => k.trim()).filter(Boolean);
  if (!keys.includes(req.query.key)) {
    res.status(401).json({ error: "ভুল key" });
    return false;
  }
  return true;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// সার্ভার জাগিয়ে রাখার জন্য (কোনো key লাগে না)
app.get("/health", (req, res) => res.send("ok"));

// ডাউনলোড লিংক আনা (গান = mp3, ভিডিও = 360/720...)
async function getLink(id, format) {
  const yt = `https://www.youtube.com/watch?v=${id}`;
  const start = await fetch(
    `https://${RAPID_HOST}/ajax/download.php?format=${format}&url=${encodeURIComponent(yt)}`,
    {
      headers: {
        "x-rapidapi-host": RAPID_HOST,
        "x-rapidapi-key": process.env.RAPIDAPI_KEY
      }
    }
  );
  const job = await start.json();
  console.log("job:", format, JSON.stringify(job).slice(0, 300));

  if (!start.ok || job.success === false || job.success === 0)
    throw Object.assign(new Error("job failed"), { status: start.ok ? 502 : start.status, data: job });
  if (!job.progress_url)
    throw Object.assign(new Error("no progress_url"), { status: 502, data: job });

  // প্রতি ১ সেকেন্ডে দেখবে, সর্বোচ্চ ~২ মিনিট
  for (let i = 0; i < 120; i++) {
    await sleep(1000);
    const p = await (await fetch(job.progress_url)).json();
    if (Number(p.progress) >= 1000) {
      if ((p.success === 1 || p.success === true) && p.download_url)
        return { title: job.title || null, download_url: p.download_url };
      throw Object.assign(new Error("convert failed"), { status: 502, data: p });
    }
  }
  throw Object.assign(new Error("timeout"), { status: 504, data: "অনেক সময় লাগছে, আবার চেষ্টা করুন" });
}

function handler(getFormat) {
  return async (req, res) => {
    if (!auth(req, res)) return;
    const id = req.query.id || "";
    if (!/^[\w-]{11}$/.test(id))
      return res.status(400).json({ error: "ভুল ভিডিও id" });
    if (!process.env.RAPIDAPI_KEY)
      return res.status(500).json({ error: "RAPIDAPI_KEY সেট করা নেই" });

    try {
      const out = await getLink(id, getFormat(req));
      res.json({ author: "MR JUWEL", ...out });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.data || e.message });
    }
  };
}

// সার্চ: /api/search?key=...&q=নাম
app.get("/api/search", async (req, res) => {
  if (!auth(req, res)) return;
  const q = (req.query.q || "").trim();
  if (!q) return res.status(400).json({ error: "q দিন" });

  try {
    const r = await ytSearch(q);
    const list = r.videos.slice(0, 6).map(v => ({
      id: v.videoId,
      title: v.title,
      duration: v.timestamp,
      channel: v.author && v.author.name,
      views: v.views,
      thumbnail: v.thumbnail
    }));
    res.json({ author: "MR JUWEL", results: list });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// গান (MP3): /api/song?key=...&id=VIDEO_ID
app.get("/api/song", handler(() => "mp3"));

// ভিডিও (MP4): /api/video?key=...&id=VIDEO_ID&format=360
app.get("/api/video", handler(req =>
  VIDEO_FORMATS.includes(req.query.format) ? req.query.format : "360"
));

app.listen(process.env.PORT || 3000);
