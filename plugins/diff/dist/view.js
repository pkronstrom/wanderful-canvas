(() => {
  // src/diff.ts
  function nameIn(text) {
    const name = text.split("\t")[0].trim().replace(/^"(.*)"$/, "$1");
    return name === "/dev/null" ? undefined : name.replace(/^[ab]\//, "");
  }
  function readDiff(text) {
    const rows = text.replaceAll(`\r
`, `
`).split(`
`);
    const found = [];
    let now;
    const open = (start, name = "") => {
      close(start);
      now = { name, kind: "changed", hunks: [], added: 0, removed: 0, raw: "", start };
    };
    const close = (end) => {
      if (!now)
        return;
      const { start, ...change } = now;
      if (change.name)
        found.push({ ...change, raw: rows.slice(start, end).join(`
`).trimEnd() });
      now = undefined;
    };
    for (let at = 0;at < rows.length; at++) {
      const row = rows[at];
      if (row.startsWith("diff --git "))
        open(at, / b\/(.+?)"?$/.exec(row)?.[1]);
      else if (row.startsWith("--- ") && rows[at + 1]?.startsWith("+++ ")) {
        if (!now || now.hunks.length)
          open(at);
        const [before, after] = [nameIn(row.slice(4)), nameIn(rows[++at].slice(4))];
        now.name = after ?? before ?? now.name;
        if (!before)
          now.kind = "new";
        if (!after)
          now.kind = "deleted";
      } else if (!now)
        continue;
      else if (row.startsWith("new file"))
        now.kind = "new";
      else if (row.startsWith("deleted file"))
        now.kind = "deleted";
      else if (row.startsWith("rename from ")) {
        now.kind = "renamed";
        now.from = row.slice(12);
      } else if (/^(Binary files |GIT binary patch)/.test(row))
        now.kind = "binary";
      else if (row.startsWith("@@ "))
        at = readHunk(rows, at, now);
    }
    close(rows.length);
    return found;
  }
  function readHunk(rows, start, change) {
    const [, from, most = 1, to, more = 1, about = ""] = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(rows[start]) ?? [];
    if (from === undefined)
      return start;
    let [before, after, left, right] = [Number(from), Number(to), Number(most), Number(more)];
    const lines = [];
    let at = start;
    while ((left > 0 || right > 0) && at + 1 < rows.length) {
      const row = rows[at + 1];
      const sign = row[0] ?? " ";
      if (sign === "\\") {
        at++;
        continue;
      }
      if (sign !== " " && sign !== "+" && sign !== "-")
        break;
      const line = { sign, text: row.slice(1) };
      if (sign !== "+") {
        line.before = before++;
        left--;
      }
      if (sign !== "-") {
        line.after = after++;
        right--;
      }
      if (sign === "+")
        change.added++;
      if (sign === "-")
        change.removed++;
      lines.push(line);
      at++;
    }
    change.hunks.push({ about, lines });
    return at;
  }
  function firstLines(hunks, most) {
    const first = [];
    let left = most;
    for (const [at, one] of hunks.entries()) {
      if (one.lines.length > left) {
        const cut = left ? [{ ...one, lines: one.lines.slice(0, left) }] : [];
        return { first: [...first, ...cut], rest: [{ ...one, lines: one.lines.slice(left) }, ...hunks.slice(at + 1)] };
      }
      first.push(one);
      left -= one.lines.length;
    }
    return { first, rest: [] };
  }
  var linesIn = (hunks) => hunks.reduce((sum, one) => sum + one.lines.length, 0);
  var files = (count) => count === 1 ? "1 file" : `${count.toLocaleString("en")} files`;
  var sumOf = (changes) => `${files(changes.length)}, ${changes.reduce((sum, one) => sum + one.added, 0).toLocaleString("en")} added, ${changes.reduce((sum, one) => sum + one.removed, 0).toLocaleString("en")} removed`;
  function wordsFor(chosen, most = 19000) {
    if (!chosen.length)
      return { label: "", text: "" };
    const text = chosen.map((one) => one.raw).join(`
`);
    const label = chosen.length === 1 ? `changes in ${chosen[0].name}` : `changes in ${files(chosen.length)}`;
    if (text.length <= most)
      return { label, text };
    return { label: `the first part of the ${label}`, text: `${text.slice(0, Math.max(text.lastIndexOf(`
`, most), 0) || most)}
(cut here)` };
  }

  // src/main.ts
  var LINES = 3000;
  var FILES = 1000;
  var FILES_IN_BOX = 100;
  function el(name, className = "", ...inside) {
    const made = document.createElement(name);
    made.className = className;
    made.append(...inside);
    return made;
  }
  var port;
  addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.type !== "init" || port)
      return;
    port = event.ports[0];
    const init = event.data;
    dress(init);
    show(init.text, init.large);
    port.onmessage = ({ data }) => {
      if (data.type === "data")
        show(data.text, init.large);
    };
  });
  parent.postMessage("ready", "*");
  function dress({ look, large }) {
    const { style } = document.documentElement;
    for (const [name, colour] of Object.entries(look.colours))
      style.setProperty(`--${name}`, colour);
    Object.assign(style, { fontFamily: look.font, fontSize: `${13 * look.text}px`, colorScheme: look.dark ? "dark" : "light" });
    document.body.classList.toggle("large", large);
  }
  function show(text, large) {
    const changes = readDiff(text);
    const chosen = new Set;
    const choose = (one, on) => {
      on ? chosen.add(one) : chosen.delete(one);
      port.postMessage({ type: "selection", ...wordsFor(changes.filter((one2) => chosen.has(one2))) });
    };
    if (large)
      port.postMessage({ type: "selection", label: "", text: "" });
    if (!changes.length)
      return document.body.replaceChildren(el("p", "sum", text.trim() ? "No changes were found in this file. Its text is:" : "This file is empty."), el("pre", "", text.slice(0, 1e5)));
    const sum = el("p", "sum", sumOf(changes), ...large ? [el("span", "", "Tick files to ask only about them")] : []);
    document.body.replaceChildren(sum);
    if (!large)
      return document.body.append(...changes.slice(0, FILES_IN_BOX).map(title));
    let left = LINES;
    const some = (from) => {
      for (const one of changes.slice(from, from + FILES)) {
        const open = changes.length === 1 || one.added + one.removed <= 60 && linesIn(one.hunks) <= left;
        if (open)
          left -= linesIn(one.hunks);
        document.body.append(whole(one, open, choose));
      }
      const more = changes.length - from - FILES;
      if (more > 0)
        document.body.append(moreButton(more, "file", () => some(from + FILES)));
    };
    some(0);
  }
  function moreButton(count, what, run) {
    const button = el("button", "more", `Show more. ${count.toLocaleString("en")} ${what}${count === 1 ? "" : "s"} left`);
    button.onclick = () => {
      button.remove();
      run();
    };
    return button;
  }
  function title(one) {
    const name = el("b", "", one.from ? `${one.from} → ${one.name}` : one.name);
    return el("div", "file", name, el("span", "kind", one.kind === "changed" ? "" : one.kind), el("ins", "", `+${one.added}`), el("del", "", `−${one.removed}`));
  }
  function whole(one, open, choose) {
    const tick = el("input");
    Object.assign(tick, { type: "checkbox", ariaLabel: `Ask about ${one.name}`, onchange: () => choose(one, tick.checked) });
    const box = el("details", "", el("summary", "", title(one)));
    const fill = () => {
      if (box.open && box.childElementCount === 1)
        box.append(one.hunks.length ? code(one.hunks) : el("p", "", one.kind === "binary" ? "Not text, so there is nothing to show." : "No lines are different."));
    };
    box.ontoggle = fill;
    box.open = open;
    return el("section", "", tick, box);
  }
  function code(hunks) {
    const box = el("div", "code");
    const add = (hunks2) => {
      const { first, rest } = firstLines(hunks2, LINES);
      box.append(...first.map(part));
      if (rest.length)
        box.append(moreButton(linesIn(rest), "line", () => add(rest)));
    };
    add(hunks);
    return box;
  }
  function part({ about, lines }) {
    const rows = lines.map(({ sign, text, before, after }) => el("tr", sign === "+" ? "in" : sign === "-" ? "out" : "", el("td", "at", String(before ?? "")), el("td", "at", String(after ?? "")), el("td", "sign", sign === "-" ? "−" : sign), el("td", "", text)));
    const from = lines[0];
    const table = el("table", "", el("caption", "", `Line ${from?.after ?? from?.before ?? 0}${about ? `, ${about}` : ""}`), el("tbody", "", ...rows));
    return table;
  }
})();
