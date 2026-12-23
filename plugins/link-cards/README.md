# Link cards, a plugin for Wanderful

Shows links to Wikipedia, books and scientific papers as small cards. Agents get the same facts as text, and more of it. Each type has a switch
of its own, and one that is off stays an ordinary link.

| Type | Links to | From | What agents get |
|---|---|---|---|
| Wikipedia | articles in English and Finnish | Wikipedia's own service | The whole article as text, without tables and sources |
| Books | openlibrary.org, goodreads.com | Open Library | Writer, year, pages, rating, what it is about |
| Scientific papers | arxiv.org (the page with the abstract), doi.org | DataCite, Crossref | Authors, date, journal, citations, abstract. Also whether it was retracted |

What it needs are addresses of these services, each allowed by itself. None takes a key or knows who you are. Pictures and covers are extra.

- **Goodreads is not read.** Its terms do not allow programs to, and it gives out no keys. Open Library knows the Goodreads number of many books.
  For the others the title in the link is looked up there, and the card says so, because it can be another book. The rating is always the one
  of Open Library, which far fewer people have given.
- Some covers are missing: Open Library sends those on to another address, which is not followed.
- A link right to a paper, as a PDF or a page, is read as without this plugin, because all of the paper is worth more than its abstract.
- Recipes are not here. Recipe sites give their facts only inside their pages, and a plugin gets only data and pictures.

The services ask programs to go slowly and to say who they are. There is a pause between two questions, and the name sent along is only
"Wanderful", without an address to write to.

`src/wikipedia.ts`, `src/book.ts` and `src/paper.ts` know the answers of the services, `src/words.ts` makes text and card of the same facts, and
`src/read.ts` asks. `bun build.ts` makes `dist/`, and `bun test` checks all of it.
