# GitHub, a plugin for Wanderful

Puts an issue, a pull request or a discussion on github.com in its box, as text that agents can read. The front page of a
repository gets a card with its description, stars, language, licence and last change, and its README as text. All other links to GitHub,
such as a file, are read as without this plugin. Each of the two types has a switch of its own.

What it needs, each allowed by itself:

- Public ones: two addresses of GitHub's web service, without any key. GitHub answers about 60 such questions an hour. An issue takes two, a
  pull request about five.
- Public repositories: two more addresses of the same service, one question for the facts and one for the README. They count to the same 60.
- Private ones: GitHub's own program `gh`, which you install and sign in to yourself. It runs only `gh issue view` and `gh pr view`, with the link
  that you added. It is asked only when the web service does not give the page. Private discussions and the front
  pages of private repositories cannot be read.

The text begins with the facts: state, who, when, labels, how many comments, and where the link leads. Then come the question itself, the
names of changed files with counts, and each comment and review under its own heading. Words of other people stand as quotes.

Left out, and the text says so: the changed lines themselves, comments by programs, the middle of more than 500 comments, and the end of very
long ones. `gh` does not give notes on single lines of code. Pictures are only named, and hidden notes in templates are gone.

`src/github.ts` knows the two forms in which GitHub answers, `src/words.ts` cleans what people wrote, `src/text.ts` makes the text, `src/repo.ts` is all about repositories, and
`src/read.ts` asks. `bun build.ts` makes `dist/`, and `bun test` checks all of it.
