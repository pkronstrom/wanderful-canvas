# Wanderful Canvas

**Explore with AI, on a canvas.** Follow every branch, link what belongs together, and build up the whole. Made for associative thinkers.

### [See the video and the tour →](https://pkronstrom.github.io/wanderful-canvas/)

[![A finished canvas about a hike in Lapland: a conversation with its branches, a map with two circled places, links to huts, a packing list and a meal plan](site/demo.jpg)](https://pkronstrom.github.io/wanderful-canvas/)

<sub>From the real app, with scripted answers and a prepared route. Map © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).</sub>

## Keep side thoughts out of the main chat

Questions, ideas and sources easily get lost in a long AI chat. On a canvas, each gets a conversation or note of its own.

<table>
  <tr>
    <td width="50%" valign="top"><b>Branch off anywhere</b><br>Highlight any words in an answer and ask. A new conversation opens beside the first, and it knows what came before.<br><br><img src="site/branch.jpg" alt="Two new conversations branch off from highlighted words in an answer"></td>
    <td width="50%" valign="top"><b>Lists and links stay in sight</b><br>Each has its own box beside the conversation, so it doesn’t scroll away.<br><br><img src="site/keep.jpg" alt="A packing list and a link stand beside two short conversations"></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>Circle it and ask</b><br>Mark a spot on a map or a picture. The agent gets the question and the location.<br><br><img src="site/draw.jpg" alt="A hand with a pencil has circled part of a route on a map"></td>
    <td width="50%" valign="top"><b>Ask about a video and a paper together</b><br>Connect both to one question.<br><br><img src="site/study.jpg" alt="A video and a link to a scientific paper connect to one question"></td>
  </tr>
</table>

## Also in Wanderful

- **Bring your own model.** Sign in with ChatGPT or OpenRouter, use an API key, or connect your own model server.
- **Your files stay yours.** Wanderful runs on your computer and opens a folder there. Your notes are plain Markdown files.
- **Agents that work in the folder.** They can change files, run commands, and sort what they make into groups. You choose for each conversation how much they ask first.
- **Tools from other programs.** Connect servers that speak MCP, on your computer or online, and choose which of their tools agents may use. Each use asks first.
- **PDFs to mark up.** Highlight, comment and draw on the pages, and ask about a passage. The original file is never changed.
- **Ways to keep order.** Frames, columns, colours, lines with labels, `[[links]]` between notes, and canvases inside canvases.
- **A skill for other agents.** With the [Wanderful skill](skills/wanderful/SKILL.md), agents in other programs, such as Claude Code, can start a canvas, read it and add to it.

[The guide](GUIDE.md) has the details.

## Add the plugins you need

They start switched off. Turn them on in Settings, or [write your own](plugins/README.md).

| Plugin | Adds |
|---|---|
| Documents | The text of e-books and Word, PowerPoint and Excel files, for you and agents |
| Map | Places and routes, also GPX files from a watch or a hiking app |
| Diagram | Mermaid flowcharts and sequences, with the source beside them |
| Changes | A patch, file by file |
| GitHub | Lets agents read repositories, issues and pull requests |
| Video transcripts | What is said in a YouTube, TED or Vimeo video, as text |
| Podcasts | Episodes from Apple Podcasts and Pocket Casts, with show notes |
| Link cards | Previews of web pages, books and scientific papers |
| Export | To Markdown, PDF, a web page, a picture, Obsidian or Excalidraw |

## Install

You need [Bun](https://bun.sh). Wanderful is built and tested with 1.3.8, on macOS. For Linux, see [the guide](GUIDE.md#not-on-a-mac). This is an early version that changes fast, made for one person on one computer.

```bash
git clone https://github.com/pkronstrom/wanderful-canvas.git
cd wanderful-canvas
bun install
bun run start
```

This builds the page, starts Wanderful on `127.0.0.1:4747`, or on another port if that one is taken, and opens it in your browser. Then add a way to reach a model under Settings, Providers:

- sign in with ChatGPT or OpenRouter, or as an experiment with a Grok or X subscription,
- paste an API key for OpenAI, Claude, OpenRouter, Groq, Google Gemini or xAI,
- paste the key of a monthly plan that is open to other apps: OpenCode Go, Kimi Code or MiniMax, or
- give the address of a model server on your computer or your own network.

`bun run build` makes one program, `dist/wanderful`. `dist/wanderful ~/some/folder` opens that folder, and `--help` shows the rest.

## Before you let agents work

- What you ask, and what you connect to a question, goes to the provider of the model you chose.
- A command that you allow runs with your own rights and can read everything you can. Use *Ask first* for a project that you do not trust.

Read [what protects you, and what does not](GUIDE.md#what-protects-you-and-what-does-not). `SECURITY.md` says how to report a problem.

## More

- [Guide](GUIDE.md): every feature, where things are kept, running it on a server, and working on the code
- [Writing plugins](plugins/README.md)

## Licence

MIT, see `LICENSE`. Code from others that is built into a plugin keeps its own licence, named in that plugin.
