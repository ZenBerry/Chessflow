const saveKey = "chessflow.game.v1";
let { tree, importedPgn } = loadGame() ?? { tree: new MoveTree() };
const byId = id => document.getElementById(id);
const board = byId("board");
const squares = byId("squares");
const pieces = byId("pieces");
const promotion = byId("promotion");
const back = byId("back");
const forward = byId("forward");
const currentPosition = byId("current-position");
const variationList = byId("variation-list");
const emptyVariations = byId("empty-variations");
const continuationMenu = byId("continuation-menu");
const toggleStar = byId("toggle-star");
const moveList = byId("move-list");
const pgnDialog = byId("pgn-dialog");
const pgnSource = byId("pgn-source");
const pgnFile = byId("pgn-file");
const pgnError = byId("pgn-error");
const pgnSubmit = byId("submit-pgn");
const glyphs = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const clayTypes = "kqbnrp";
const names = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const colorName = color => color === "w" ? "White" : "Black";
const pieceElements = new Map();
const squareButtons = [];
let selected = null;
let drag = null;
let suppressClick = false;
let starTarget = null;

for (let square = 0; square < 64; square++) {
  const x = square % 8;
  const y = Math.floor(square / 8);
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.square = square;
  button.className = "square " + ((x + y) % 2 ? "dark" : "light");
  if (x === 0) button.append(coordinate(8 - y, "rank"));
  if (y === 7) button.append(coordinate("abcdefgh"[x], "file"));
  squares.append(button);
  squareButtons.push(button);
}

function coordinate(label, kind) {
  const element = document.createElement("span");
  element.className = "coordinate " + kind;
  element.textContent = label;
  element.setAttribute("aria-hidden", "true");
  return element;
}

function pieceTransform(square, dx = 0, dy = 0) {
  const x = (square % 8) * 100;
  const y = Math.floor(square / 8) * 100;
  return `translate(calc(${x}% + ${dx}px), calc(${y}% + ${dy}px))`;
}

function setPieceIcon(element, { type, color }) {
  const index = clayTypes.indexOf(type);
  const column = index % 3;
  const row = Math.floor(index / 3) + (color === "b" ? 2 : 0);
  element.textContent = glyphs[type];
  element.style.setProperty("--clay-x", `${column * 50}%`);
  element.style.setProperty("--clay-y", `${row * 100 / 3}%`);
}

function renderPieces(position, previous) {
  const live = new Set();
  position.board.forEach((piece, square) => {
    if (!piece) return;
    live.add(piece.id);
    let view = pieceElements.get(piece.id);
    if (!view) {
      view = { element: document.createElement("span"), removal: null };
      view.element.className = "piece" + (piece.color === "w" ? " white" : "");
      view.element.style.transform = pieceTransform(square);
      pieceElements.set(piece.id, view);
      pieces.append(view.element);
    }
    clearTimeout(view.removal);
    view.removal = null;
    view.element.classList.remove("departing", "dragging");
    setPieceIcon(view.element, piece);
    view.element.style.zIndex = previous && previous.board[square]?.id !== piece.id ? "2" : "1";
    view.element.style.transform = pieceTransform(square);
  });

  for (const [id, view] of pieceElements) {
    if (live.has(id) || view.removal !== null) continue;
    view.element.classList.remove("dragging");
    view.element.classList.add("departing");
    view.element.style.zIndex = "0";
    view.removal = setTimeout(() => {
      view.element.remove();
      pieceElements.delete(id);
    }, 170);
  }
}

function renderSquares() {
  const { position, move, available } = tree.current;
  const checked = Chess.inCheck(position);
  const targets = new Set(available.filter(move => move.from === selected).map(move => move.to));
  position.board.forEach((piece, square) => {
    const button = squareButtons[square];
    const isTarget = targets.has(square);
    const isSelected = selected === square;
    button.classList.toggle("last", move?.from === square || move?.to === square);
    button.classList.toggle("selected", isSelected);
    button.classList.toggle("target", isTarget);
    button.classList.toggle("capture", isTarget && Boolean(piece));
    button.classList.toggle("check", checked && piece?.type === "k" && piece.color === position.turn);
    const label = piece ? `${Chess.name(square)}, ${colorName(piece.color)} ${names[piece.type]}` : Chess.name(square);
    button.setAttribute("aria-label", isTarget ? label + ", legal destination" : label);
    button.setAttribute("aria-pressed", isSelected);
  });
}

function renderPanel() {
  closeContinuationMenu();
  const { position, parent, preferred, children, available } = tree.current;
  const isGamePosition = tree.current === tree.gamePosition;
  const color = colorName(position.turn);
  const check = Chess.inCheck(position);
  byId("turn-stone").classList.toggle("black", position.turn === "b");
  byId("position-title").textContent = available.length
    ? color + " to move"
    : check ? colorName(position.turn === "w" ? "b" : "w") + " wins" : "Stalemate";
  const detail = byId("position-detail");
  detail.textContent = !parent
    ? importedPgn?.tags.has("FEN") ? "PGN starting position" : "Starting position"
    : !available.length && check ? "Checkmate"
    : `Move ${position.number}${check ? " · Check" : ""}`;
  if (!parent) markGamePosition(detail, tree.current);
  currentPosition.setAttribute("aria-pressed", isGamePosition);
  back.disabled = !parent;
  forward.disabled = !preferred;

  emptyVariations.hidden = children.size > 0;
  variationList.replaceChildren(emptyVariations);
  let shortcut = 0;
  for (const node of children.values()) {
    shortcut++;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "variation" + (node === preferred ? " preferred" : "");
    button.textContent = shortcut <= 9 ? `${shortcut}. ${node.san}` : node.san;
    markGamePosition(button, node);
    const star = document.createElement("span");
    star.className = "continuation-star";
    star.setAttribute("role", "img");
    star.setAttribute("aria-label", "Starred");
    star.textContent = "★";
    star.hidden = !node.starred;
    button.append(star);
    if (node === preferred) button.title = "Forward follows this move";
    bindContinuation(button, node, star, shortcut);
    variationList.append(button);
  }

  const path = tree.line();
  byId("empty-line").hidden = path.length > 0;
  moveList.replaceChildren();
  let row;
  for (const node of path) {
    const { turn, number } = node.parent.position;
    if (!row || turn === "w") {
      row = document.createElement("li");
      const moveNumber = document.createElement("span");
      moveNumber.className = "move-number";
      moveNumber.textContent = number + ".";
      row.append(moveNumber);
      moveList.append(row);
    }
    const label = document.createElement("span");
    label.className = "move " + (turn === "w" ? "white-move" : "black-move");
    if (node === tree.current) {
      label.classList.add("current");
      label.setAttribute("aria-current", "step");
    }
    label.textContent = node.san;
    markGamePosition(label, node);
    row.append(label);
  }
  moveList.scrollTop = moveList.scrollHeight;
}

function bindContinuation(button, node, star, shortcut) {
  const keys = shortcut <= 9 ? [shortcut] : [];
  if (continuationMenu.showPopover) keys.push("Shift+F10");
  if (keys.length) button.setAttribute("aria-keyshortcuts", keys.join(" "));

  let press = null;
  let held = false;
  button.addEventListener("click", event => {
    if (held && event.detail > 0) {
      event.preventDefault();
      if (starTarget?.button === button) toggleStar.focus({ preventScroll: true });
      return;
    }
    changePosition(() => tree.visitChild(node));
  });
  if (!continuationMenu.showPopover) return;

  function cancelPress(event) {
    if (!press || (event && event.pointerId !== press.id)) return;
    clearTimeout(press.timer);
    press = null;
  }

  function openAtButton() {
    const { left, bottom } = button.getBoundingClientRect();
    openContinuationMenu(node, button, star, left, bottom + 4);
  }

  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary) return;
    held = false;
    cancelPress();
    if (event.button !== 0) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    const timer = setTimeout(() => {
      press = null;
      if (!button.isConnected || pgnDialog.open || promotion.open) return;
      held = true;
      openAtButton();
    }, 500);
    press = { id, x, y, timer };
  });
  button.addEventListener("pointermove", event => {
    if (event.pointerId === press?.id && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
      cancelPress(event);
    }
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave", "lostpointercapture"]) {
    button.addEventListener(type, cancelPress);
  }
  button.addEventListener("contextmenu", event => {
    event.preventDefault();
    if (held) return;
    if (press || event.pointerType === "touch") held = true;
    cancelPress();
    if (event.clientX || event.clientY) {
      openContinuationMenu(node, button, star, event.clientX, event.clientY);
    } else {
      openAtButton();
    }
  });
  button.addEventListener("keydown", event => {
    if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
    event.preventDefault();
    if (!event.repeat) openAtButton();
  });
}

function openContinuationMenu(node, button, star, x, y) {
  closeContinuationMenu();
  starTarget = { node, button, star };
  toggleStar.textContent = node.starred ? "Remove star" : "Star";
  continuationMenu.showPopover();
  const { clientWidth, clientHeight } = document.documentElement;
  const { offsetWidth, offsetHeight } = continuationMenu;
  continuationMenu.style.left = `${Math.max(4, Math.min(x, clientWidth - offsetWidth - 4))}px`;
  continuationMenu.style.top = `${Math.max(4, Math.min(y, clientHeight - offsetHeight - 4))}px`;
}

function closeContinuationMenu(restoreFocus = false) {
  if (!starTarget) return;
  const { button } = starTarget;
  starTarget = null;
  continuationMenu.hidePopover();
  if (restoreFocus) button.focus({ preventScroll: true });
}

toggleStar.addEventListener("click", () => {
  if (!starTarget) return;
  const { node, star } = starTarget;
  node.starred = !node.starred;
  star.hidden = !node.starred;
  saveGame();
  closeContinuationMenu(true);
});

document.addEventListener("pointerdown", event => {
  if (!continuationMenu.contains(event.target)) closeContinuationMenu();
});

function markGamePosition(element, node) {
  if (node !== tree.gamePosition) return;
  const marker = document.createElement("span");
  marker.className = "position-marker";
  marker.setAttribute("role", "img");
  marker.setAttribute("aria-label", "Current game position");
  marker.title = "Current game position";
  element.append(marker);
}

function render(previous) {
  renderPieces(tree.current.position, previous);
  renderSquares();
  renderPanel();
}

function saveGame() {
  try {
    const nodes = [tree.root];
    for (const node of nodes) {
      for (const child of node.children.values()) nodes.push(child);
    }
    const ids = new Map(nodes.map((node, id) => [node, id]));
    const pgn = importedPgn && {
      tags: [...importedPgn.tags],
      notes: [...importedPgn.notes].map(([node, note]) => [ids.get(node), note]),
      end: ids.get(importedPgn.end),
      result: importedPgn.result
    };
    localStorage.setItem(saveKey, JSON.stringify({
      moves: nodes.map(node => [
        ids.get(node.parent) ?? null,
        node.move ? Chess.key(node.move) : null,
        ids.get(node.preferred) ?? null
      ]),
      current: ids.get(tree.current),
      gamePosition: ids.get(tree.gamePosition) ?? null,
      stars: nodes.filter(node => node.starred).map(node => ids.get(node)),
      pgn
    }));
  } catch {
    // The game remains playable when browser storage is unavailable or full.
  }
}

function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey));
    if (!saved) return;
    const { moves, current, gamePosition, stars, pgn } = saved;
    if (!Array.isArray(moves) || !moves.length) return;
    const tags = pgn && new Map(pgn.tags);
    const fen = tags?.get("FEN");
    const tree = new MoveTree(fen === undefined ? undefined : Chess.fromFEN(fen));
    const nodes = [tree.root];
    const nodeAt = id => Number.isInteger(id) ? nodes[id] : undefined;
    for (const [parentId, key] of moves.slice(1)) {
      const parent = nodeAt(parentId);
      const move = parent?.available.find(move => Chess.key(move) === key);
      if (!move || parent.children.has(key)) return;
      tree.current = parent;
      tree.play(move);
      nodes.push(tree.current);
    }
    for (const [id, [, , preferredId]] of moves.entries()) {
      const preferred = preferredId === null ? null : nodeAt(preferredId);
      if (preferred !== null && preferred?.parent !== nodes[id]) return;
      nodes[id].preferred = preferred;
    }
    if (!nodeAt(current) || (gamePosition !== null && !nodeAt(gamePosition))) return;
    tree.current = nodeAt(current);
    tree.gamePosition = nodeAt(gamePosition) ?? null;
    if (Array.isArray(stars)) {
      for (const id of stars) {
        const node = nodeAt(id);
        if (node?.parent) node.starred = true;
      }
    }

    if (!pgn) return { tree };
    const { end, result } = pgn;
    if (!nodeAt(end) || (result !== undefined && typeof result !== "string")) return;
    if ([...tags.values()].some(value => typeof value !== "string")) return;
    const notes = new Map();
    for (const [id, note] of pgn.notes) {
      if (!nodeAt(id) || ![note.before, note.after].every(parts =>
        Array.isArray(parts) && parts.every(part => typeof part === "string")
      )) return;
      notes.set(nodeAt(id), note);
    }
    return { tree, importedPgn: { tree, tags, notes, end: nodeAt(end), result } };
  } catch {
    // A missing or unreadable save should never prevent startup.
  }
}

function changePosition(change) {
  cancelDrag();
  const previous = tree.current.position;
  if (!change()) return;
  selected = null;
  saveGame();
  render(previous);
}

function moveTo(square) {
  const moves = tree.current.available.filter(move => move.from === selected && move.to === square);
  if (!moves.length) return false;
  if (moves.length === 1) {
    changePosition(() => tree.play(moves[0]));
  } else {
    const color = tree.current.position.turn;
    const choices = byId("promotion-choices");
    choices.replaceChildren();
    for (const move of moves) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "promotion-piece" + (color === "w" ? " white" : "");
      setPieceIcon(button, { type: move.promotion, color });
      button.setAttribute("aria-label", "Promote to " + names[move.promotion]);
      button.addEventListener("click", () => {
        promotion.close();
        changePosition(() => tree.play(move));
      });
      choices.append(button);
    }
    promotion.showModal();
  }
  return true;
}

function selectSquare(square) {
  const { position } = tree.current;
  if (selected !== null && moveTo(square)) return;
  selected = selected !== square && position.board[square]?.color === position.turn ? square : null;
  renderSquares();
}

function squareAtPoint(clientX, clientY) {
  const { left, top, width, height } = squares.getBoundingClientRect();
  const file = Math.floor((clientX - left) * 8 / width);
  const rank = Math.floor((clientY - top) * 8 / height);
  return file >= 0 && file < 8 && rank >= 0 && rank < 8 ? rank * 8 + file : null;
}

function cancelDrag() {
  if (!drag) return;
  const { element, from, pointer } = drag;
  drag = null;
  element.classList.remove("dragging");
  element.style.transform = pieceTransform(from);
  if (board.hasPointerCapture(pointer)) board.releasePointerCapture(pointer);
}

squares.addEventListener("click", event => {
  if (suppressClick && event.detail > 0) return;
  const button = event.target.closest(".square");
  const square = button ? Number(button.dataset.square) : squareAtPoint(event.clientX, event.clientY);
  if (square !== null) selectSquare(square);
});

board.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0) return;
  cancelDrag();
  suppressClick = false;
  const from = squareAtPoint(event.clientX, event.clientY);
  const { position } = tree.current;
  const piece = position.board[from];
  if (piece?.color !== position.turn) return;
  drag = {
    from, pointer: event.pointerId, x: event.clientX, y: event.clientY,
    element: pieceElements.get(piece.id).element, active: false
  };
});

board.addEventListener("pointermove", event => {
  if (event.pointerId !== drag?.pointer) return;
  if (!event.buttons) {
    cancelDrag();
    return;
  }
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.active) {
    if (Math.hypot(dx, dy) < 5) return;
    drag.active = true;
    suppressClick = true;
    board.setPointerCapture(event.pointerId);
    drag.element.classList.add("dragging");
    selected = drag.from;
    renderSquares();
  }
  drag.element.style.transform = pieceTransform(drag.from, dx, dy);
});

board.addEventListener("pointerup", event => {
  if (event.pointerId !== drag?.pointer) return;
  const { active, element, from } = drag;
  drag = null;
  if (!active) return;
  element.classList.remove("dragging");
  const target = document.elementFromPoint(event.clientX, event.clientY);
  const square = target === squares ? squareAtPoint(event.clientX, event.clientY) : null;
  if (square === null || !moveTo(square) || promotion.open) {
    element.style.transform = pieceTransform(from);
  }
});

board.addEventListener("pointercancel", cancelDrag);
board.addEventListener("lostpointercapture", cancelDrag);
document.addEventListener("dblclick", event => event.preventDefault());
byId("cancel-promotion").addEventListener("click", () => promotion.close());
byId("open-pgn").addEventListener("click", () => {
  pgnSource.value = "";
  pgnFile.value = "";
  pgnError.textContent = "";
  pgnSubmit.disabled = false;
  byId("pgn-replace").hidden = !tree.root.children.size && !importedPgn;
  pgnDialog.showModal();
});
byId("close-pgn").addEventListener("click", () => pgnDialog.close());
pgnFile.addEventListener("change", async () => {
  const file = pgnFile.files[0];
  if (!file) {
    pgnSubmit.disabled = false;
    return;
  }
  pgnError.textContent = "";
  pgnSubmit.disabled = true;
  const readingCurrentFile = () => pgnDialog.open && pgnFile.files[0] === file;
  try {
    const source = await file.text();
    if (readingCurrentFile()) pgnSource.value = source;
  } catch {
    if (readingCurrentFile()) pgnError.textContent = "Could not read that file.";
  } finally {
    if (readingCurrentFile()) pgnSubmit.disabled = false;
  }
});
byId("pgn-form").addEventListener("submit", event => {
  event.preventDefault();
  let game;
  try {
    game = Pgn.read(pgnSource.value);
  } catch (error) {
    pgnError.textContent = error.message;
    return;
  }
  cancelDrag();
  for (const view of pieceElements.values()) clearTimeout(view.removal);
  pieceElements.clear();
  pieces.replaceChildren();
  selected = null;
  importedPgn = game;
  tree = game.tree;
  pgnDialog.close();
  saveGame();
  render();
});
byId("export-pgn").addEventListener("click", () => {
  const blob = new Blob([Pgn.write(tree, importedPgn)], { type: "application/x-chess-pgn" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "chessflow.pgn";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
back.addEventListener("click", () => changePosition(() => tree.back()));
forward.addEventListener("click", () => changePosition(() => tree.forward()));
currentPosition.addEventListener("click", () => {
  tree.gamePosition = tree.current;
  saveGame();
  renderPanel();
});
document.addEventListener("keydown", event => {
  if (starTarget && (event.key === "Escape" || event.key === "Tab")) {
    if (event.key === "Escape") event.preventDefault();
    closeContinuationMenu(true);
    return;
  }
  if (pgnDialog.open || event.ctrlKey) return;
  const arrow = event.key === "ArrowLeft" || event.key === "ArrowRight";
  if (event.metaKey || event.altKey) {
    if (!arrow || event.shiftKey || (event.metaKey && event.altKey)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.metaKey) document.documentElement.classList.toggle("clay-pieces");
    else document.documentElement.classList.toggle("lavender-board");
    return;
  }
  if (promotion.open) return;
  if (arrow) {
    event.preventDefault();
    changePosition(() => event.key === "ArrowLeft" ? tree.back() : tree.forward());
  } else if (!event.repeat && /^[1-9]$/.test(event.key)) {
    const node = [...tree.current.children.values()][Number(event.key) - 1];
    if (!node) return;
    event.preventDefault();
    changePosition(() => tree.visitChild(node));
  }
});

new ResizeObserver(() => {
  moveList.scrollTop = moveList.scrollHeight;
}).observe(moveList);
render();
