# Video transcripts, a plugin for Wanderful

Puts what is said in a video in its box, as text that agents can read: from YouTube, and the subtitles of Yle Areena,
TED, Vimeo and Dailymotion.
Without this plugin, a video is shown as it is, with its name and its picture.

It needs a program for each site, which you install and allow yourself:

- YouTube: `yt-dlp`. YouTube gives captions to an ordinary web request only empty, so there is no way without a program.
- Yle Areena: `yle-dl`, which also needs `ffmpeg`. Subtitles there are often only for what is said in another language.
- TED, Vimeo and Dailymotion: `yt-dlp` too, allowed on its own for Vimeo. Many videos on Vimeo and Dailymotion have no captions. Links to
  Vimeo with a second, secret part are left alone.

If one is not installed or not allowed, links to that site are read as without the plugin. The programs run with your own rights, and the site
learns which video it is, as if you opened it. They may also keep something of their own on the disk, such as a cache.

For a video, you get the written captions in the language that is spoken, or those that YouTube made from the sound. Never a translation
by a machine. A link to a series in Areena gives its latest episode. Channels and playlists are left alone.
A talk from TED, Vimeo or Dailymotion without chapters gets a heading for every five minutes.

`src/transcript.ts` holds the data and `src/read.ts` asks for it. `bun build.ts` makes `dist/`, and `bun test` checks both.
