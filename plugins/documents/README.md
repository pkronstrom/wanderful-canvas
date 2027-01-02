# Documents

Gives you and agents the text of e-books and Office files that lie on the canvas.

| Kind | Files | Sections |
|---|---|---|
| E-books | `.epub`, without copy protection | its chapters |
| Text | `.docx`, `.odt`, `.rtf` | its headings |
| Slides | `.pptx`, `.odp` | one for each slide, with its title |
| Tables | `.xlsx`, `.ods` | one for each sheet |

The box shows the start of the text, and *Read all* shows the rest. An agent that you give a long one gets the names of its sections and opens what it
needs. Search and exports use the text too. When the file changes, it is read again.

- **Nothing leaves this computer.** The plugin asks for no web address and no program, and runs closed off from your files and the web.
- **The file is never changed.**
- **Only words.** Pictures, charts and layout are left out. A Word file whose titles are only bold, and no headings, has no sections.
- Files of up to 20 MB, and the first million characters. Very large tables can take longer than it may, and the box says so.
- Not the older `.doc`, `.xls` and `.ppt`, and no file with a password.

It is made with [officeparser](https://github.com/harshankur/officeParser) (MIT). `THIRD_PARTY_NOTICES` has its licence and those of what it uses.
