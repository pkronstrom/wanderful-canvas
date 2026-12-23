# Podcasts, a plugin for Wanderful

Puts what is known about an episode in its box, as text that agents can read: the show, the date, the length and the show notes.
It reads links to one episode in Pocket Casts (pca.st and pocketcasts.com) and Apple Podcasts. Links to a whole show are left alone.

The box shows a card with the cover, the show, the date, the length and the first words of the show notes.

What is said in the episode is not here at first. “Transcribe” in the box writes it down from the sound, with the service that you chose under
“Sound to text” in Settings, Providers. Nothing of the sound is fetched before you press that, or
say yes to an agent that asks for it. Pocket Casts makes transcripts and chapters for some
episodes, but only for those who pay for it, so the plugin leaves them alone.

What it needs, each allowed by itself:

- Pocket Casts: two addresses of its web service, for the episode behind a link, and for its date and length.
- Show notes of an episode in Pocket Casts: Apple's search, which gets the names of the episode and the show. Sometimes Apple has only the first
  part of the notes, or does not know the show. The text says when nothing was found.
- The cover of a show in Pocket Casts: a picture from its web service. Episodes in Apple Podcasts have no cover, because Apple keeps those at
  addresses that change.
- The sound of an episode: from where the show keeps it, often by way of companies that count listeners.
- Apple Podcasts: the program `yt-dlp`, which you install yourself. Without it, the page is read as without this plugin.

`src/episode.ts` holds the data and its text, and `src/read.ts` asks for it. `bun build.ts` makes `dist/`, and `bun test` checks both.
