# Podcasts, a plugin for Wanderful

Puts what is known about an episode in its box, as text that agents can read: the show, the date, the length, the show notes and the chapters.
It reads links to one episode in Pocket Casts (pca.st and pocketcasts.com) and Apple Podcasts. Links to a whole show are left alone.

What is said in the episode is not here. If Pocket Casts has made a transcript, the text gives its address.

What it needs, each allowed by itself:

- Pocket Casts: three addresses of its web service, for the episode behind a link, its date and length, and its chapters. Pocket Casts makes the
  chapters itself from the sound, and not for every episode. A short link such as pca.st/abcd gives no chapters.
- Show notes of an episode in Pocket Casts: Apple's search, which gets the names of the episode and the show. Sometimes Apple has only the first
  part of the notes, or does not know the show. The text says when nothing was found.
- Apple Podcasts: the program `yt-dlp`, which you install yourself. Without it, the page is read as without this plugin.

`src/episode.ts` holds the data and its text, and `src/read.ts` asks for it. `bun build.ts` makes `dist/`, and `bun test` checks both.
