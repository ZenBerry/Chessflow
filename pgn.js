const Pgn = (() => {
  const roster = new Map([
    ["Event", "?"], ["Site", "?"], ["Date", "????.??.??"], ["Round", "?"],
    ["White", "?"], ["Black", "?"], ["Result", "*"]
  ]);
  const results = new Set(["1-0", "0-1", "1/2-1/2", "*"]);
  const suffixNag = new Map([["!", 1], ["?", 2], ["!!", 3], ["??", 4], ["!?", 5], ["?!", 6]]);

  function* tokenize(text) {
    const pattern = /\[\s*(\w+)\s+"((?:\\["\\]|[^"\\\n])*)"\s*\]|\{[^}]*\}|;[^\n]*|(^%[^\n]*)|\d+\s*\.+|\.+|\$\d+|[^{}\s;()[\]$*]+|\S/gm;
    for (const [token, tag, value, escapeLine] of text.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").matchAll(pattern)) {
      if (escapeLine) continue;
      if (tag) yield { tag, value: value.replace(/\\(["\\])/g, "$1") };
      else yield token;
    }
  }

  function read(text) {
    const tokens = tokenize(text);
    const tags = new Map();
    let token = tokens.next().value;
    const comments = [];
    while (token?.tag || isComment(token)) {
      if (token.tag) tags.set(token.tag, token.value);
      else comments.push(token);
      token = tokens.next().value;
    }
    if (!tags.size && token === undefined) throw new Error("Paste PGN or choose a PGN file.");
    if (tags.get("SetUp") === "1" && !tags.has("FEN")) throw new Error("The PGN is missing its FEN starting position.");
    const fen = tags.get("FEN");
    const tree = new MoveTree(fen === undefined ? undefined : Chess.fromFEN(fen));
    const notes = new Map();
    let result;
    const variations = [];
    const parsedParents = new Set();
    let prefix = [];

    function annotate(node, kind, value) {
      if (!notes.has(node)) notes.set(node, { before: [], after: [] });
      notes.get(node)[kind].push(value);
    }

    for (const comment of comments) annotate(tree.root, "after", comment);
    for (; token !== undefined; token = tokens.next().value) {
      const variation = variations.at(-1);
      if (isComment(token)) {
        if (variation?.start === tree.current) prefix.push(token);
        else annotate(tree.current, "after", token);
        continue;
      }
      if (result !== undefined || token.tag) throw new Error("Import one PGN game at a time.");
      if (results.has(token) && !variation) {
        result = token;
      } else if (token === "(") {
        if (!tree.current.parent || variation?.start === tree.current) {
          throw new Error("A PGN variation must follow a move.");
        }
        variations.push({ resume: tree.current, start: tree.current.parent });
        tree.back();
      } else if (token === ")") {
        if (!variation || variation.start === tree.current) throw new Error("The PGN has an invalid variation.");
        tree.current = variations.pop().resume;
      } else if (/^(?:\d+\s*)?\.+$/.test(token) || token === "e.p.") {
        continue;
      } else if (/^\$\d+$/.test(token) && tree.current.parent && variation?.start !== tree.current) {
        annotate(tree.current, "after", token);
      } else {
        const { position, available } = tree.current;
        const san = token.replace(/[!?]+$/, "").replace(/[+#]+$/, "").replace(/^0-0(?:-0)?$/, match => match.replace(/0/g, "O"));
        const move = available.find(candidate => Chess.notation(position, candidate, available) === san);
        if (!move) {
          const number = position.number + (position.turn === "w" ? "." : "...");
          throw new Error("Could not read " + number + " " + token + " as a legal move.");
        }
        parsedParents.add(tree.current);
        tree.play(move);
        for (const comment of prefix) annotate(tree.current, "before", comment);
        prefix = [];
        const nag = suffixNag.get(token.match(/[!?]+$/)?.[0]);
        if (nag) annotate(tree.current, "after", "$" + nag);
      }
    }
    if (variations.length) throw new Error("The PGN has an unclosed variation.");
    if (tags.has("Result") && !results.has(tags.get("Result"))) throw new Error("The PGN has an invalid Result tag.");
    if (result && tags.has("Result") && tags.get("Result") !== result) {
      throw new Error("The PGN result and Result tag disagree.");
    }
    const end = tree.current;
    for (const parent of parsedParents) parent.preferred = parent.children.values().next().value;
    tree.current = tree.root;
    return { tree, tags, notes, end, result: result ?? tags.get("Result") };
  }

  function isComment(token) {
    return typeof token === "string" && (/^\{[^}]*\}$/.test(token) || token.startsWith(";"));
  }

  function write(tree, { tags = new Map(), notes = new Map(), end, result } = {}) {
    const activeLine = new Map(tree.line().map(node => [node.parent, node]));
    const mainChild = node => activeLine.get(node) ?? node.children.values().next().value;
    let mainEnd = tree.root;
    while (mainChild(mainEnd)) mainEnd = mainChild(mainEnd);
    const termination = mainEnd === end && result !== undefined ? result : resultFor(mainEnd);

    const headers = new Map([...roster, ...tags]);
    headers.set("Result", termination);
    if (headers.has("FEN")) headers.set("SetUp", "1");
    if (headers.has("PlyCount")) headers.set("PlyCount", String(mainEnd.depth));
    const header = [...headers].map(([key, value]) => {
      const escaped = value.replace(/["\\]/g, "\\$&");
      return "[" + key + ' "' + escaped + '"]';
    }).join("\n");

    const tokens = [...(notes.get(tree.root)?.after ?? [])];
    function writeLine(node, includeSiblings) {
      let printNumber = true;
      while (node) {
        const { number, turn } = node.parent.position;
        const note = notes.get(node);
        tokens.push(...(note?.before ?? []));
        if (turn === "w" || printNumber || note?.before.length) {
          tokens.push(number + (turn === "w" ? "." : "..."));
        }
        tokens.push(node.san, ...(note?.after ?? []));
        printNumber = Boolean(note?.after.length);
        if (includeSiblings) {
          for (const sibling of node.parent.children.values()) {
            if (sibling === node) continue;
            tokens.push("(");
            writeLine(sibling, false);
            tokens.push(")");
            printNumber = true;
          }
        }
        node = mainChild(node);
        includeSiblings = true;
      }
    }
    writeLine(mainChild(tree.root), true);
    tokens.push(termination);
    return header + "\n\n" + wrap(tokens) + "\n";
  }

  function resultFor({ available, position }) {
    if (available.length) return "*";
    if (!Chess.inCheck(position)) return "1/2-1/2";
    return position.turn === "w" ? "0-1" : "1-0";
  }

  function wrap(tokens) {
    const lines = [];
    let line = "";
    for (const token of tokens) {
      const space = line && !line.endsWith("(") && token !== ")" ? " " : "";
      if (line && line.length + space.length + token.length > 79) {
        lines.push(line);
        line = token;
      } else {
        line += space + token;
      }
      if (token.startsWith(";")) {
        lines.push(line);
        line = "";
      }
    }
    if (line) lines.push(line);
    return lines.join("\n");
  }

  return { read, write };
})();
