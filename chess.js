const Chess = (() => {
  const opposite = color => color === "w" ? "b" : "w";
  const file = square => square % 8;
  const rank = square => Math.floor(square / 8);
  const index = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8 ? y * 8 + x : -1;
  const name = square => "abcdefgh"[file(square)] + (8 - rank(square));
  const types = ["q", "r", "b", "n"];
  const diagonal = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const straight = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const adjacent = [...diagonal, ...straight];
  const knight = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

  function initial() {
    const board = Array(64).fill(null);
    const back = "rnbqkbnr";
    for (let x = 0; x < 8; x++) {
      for (const [y, color, type] of [[0, "b", back[x]], [1, "b", "p"], [6, "w", "p"], [7, "w", back[x]]]) {
        const square = index(x, y);
        board[square] = { id: square, color, type };
      }
    }
    return { board, turn: "w", rights: { wK: true, wQ: true, bK: true, bQ: true }, enPassant: -1, number: 1 };
  }

  function fromFEN(fen) {
    const [placement, turn, castling, target, halfmove, fullmove, ...extra] = fen.trim().split(/\s+/);
    const ranks = placement.split("/");
    const number = Number(fullmove);
    const invalid = () => { throw new Error("The PGN contains an invalid FEN starting position."); };
    if (ranks.length !== 8 || !/^[wb]$/.test(turn) || !/^(?:-|K?Q?k?q?)$/.test(castling) ||
        !/^\d+$/.test(halfmove) || !/^[1-9]\d*$/.test(fullmove) || !Number.isSafeInteger(number) || extra.length) invalid();

    const board = [];
    for (const row of ranks) {
      const start = board.length;
      if (!/^[prnbqkPRNBQK1-8]+$/.test(row)) invalid();
      for (const symbol of row) {
        if (/\d/.test(symbol)) {
          board.push(...Array(Number(symbol)).fill(null));
        } else {
          const type = symbol.toLowerCase();
          board.push({ id: board.length, color: type === symbol ? "b" : "w", type });
        }
      }
      if (board.length - start !== 8) invalid();
    }
    if (["w", "b"].some(color => board.filter(piece => piece?.color === color && piece.type === "k").length !== 1) ||
        board.some((piece, square) => piece?.type === "p" && (rank(square) === 0 || rank(square) === 7))) invalid();

    const rights = { wK: castling.includes("K"), wQ: castling.includes("Q"), bK: castling.includes("k"), bQ: castling.includes("q") };
    let enPassant = -1;
    if (target !== "-") {
      const targetRank = turn === "w" ? "6" : "3";
      if (!/^[a-h][36]$/.test(target) || target[1] !== targetRank) invalid();
      enPassant = index("abcdefgh".indexOf(target[0]), 8 - Number(targetRank));
      const pawn = board[enPassant + (turn === "w" ? 8 : -8)];
      if (board[enPassant] || pawn?.type !== "p" || pawn.color === turn) invalid();
    }
    const position = { board, turn, rights, enPassant, number };
    if (inCheck(position, opposite(turn))) invalid();
    return position;
  }

  function attacked(board, square, by) {
    const x = file(square);
    const y = rank(square);
    const is = (dx, dy, type) => {
      const piece = board[index(x + dx, y + dy)];
      return piece?.color === by && piece.type === type;
    };
    const pawnOffset = by === "w" ? 1 : -1;
    if (is(-1, pawnOffset, "p") || is(1, pawnOffset, "p")) return true;
    if (knight.some(([dx, dy]) => is(dx, dy, "n"))) return true;
    if (adjacent.some(([dx, dy]) => is(dx, dy, "k"))) return true;

    for (const [dx, dy] of adjacent) {
      for (let step = 1; step < 8; step++) {
        const target = index(x + dx * step, y + dy * step);
        if (target < 0) break;
        const piece = board[target];
        if (!piece) continue;
        const slider = dx && dy ? "b" : "r";
        if (piece.color === by && (piece.type === slider || piece.type === "q")) return true;
        break;
      }
    }
    return false;
  }

  function inCheck(position, color = position.turn) {
    const king = position.board.findIndex(piece => piece?.color === color && piece.type === "k");
    return attacked(position.board, king, opposite(color));
  }

  function candidates(position, from) {
    const { board, turn, rights, enPassant } = position;
    const piece = board[from];
    if (piece?.color !== turn) return [];
    const moves = [];
    const x = file(from);
    const y = rank(from);
    const add = (to, extra = {}) => moves.push({ from, to, ...extra });

    if (piece.type === "p") {
      const dy = turn === "w" ? -1 : 1;
      const home = turn === "w" ? 6 : 1;
      const addPawn = (to, extra) => {
        if (rank(to) === 0 || rank(to) === 7) {
          for (const promotion of types) add(to, { promotion });
        } else {
          add(to, extra);
        }
      };
      const next = index(x, y + dy);
      if (next >= 0 && !board[next]) {
        addPawn(next);
        const double = index(x, y + 2 * dy);
        if (y === home && !board[double]) add(double, { enPassant: next });
      }
      for (const dx of [-1, 1]) {
        const to = index(x + dx, y + dy);
        if (to < 0) continue;
        const target = board[to];
        if (target && target.color !== turn) addPawn(to);
        if (to === enPassant) add(to, { capture: index(x + dx, y) });
      }
      return moves;
    }

    const directions = { n: knight, k: adjacent, q: adjacent, b: diagonal, r: straight };
    const distance = piece.type === "n" || piece.type === "k" ? 1 : 7;
    for (const [dx, dy] of directions[piece.type]) {
      for (let step = 1; step <= distance; step++) {
        const to = index(x + dx * step, y + dy * step);
        if (to < 0 || board[to]?.color === turn) break;
        add(to);
        if (board[to]) break;
      }
    }

    if (piece.type === "k" && from === (turn === "w" ? 60 : 4) && !inCheck(position)) {
      for (const [side, step, rookOffset, gap] of [["K", 1, 3, 2], ["Q", -1, -4, 3]]) {
        if (!rights[turn + side]) continue;
        const rook = board[from + rookOffset];
        if (rook?.color !== turn || rook.type !== "r") continue;
        const empty = Array.from({ length: gap }, (_, i) => from + step * (i + 1));
        if (empty.some(square => board[square])) continue;
        const through = apply(position, { from, to: from + step });
        if (!inCheck(through, turn)) {
          add(from + step * 2, { castle: side, rookFrom: from + rookOffset, rookTo: from + step });
        }
      }
    }
    return moves;
  }

  function apply(position, move) {
    const { from, to, promotion, capture, rookFrom, rookTo, enPassant = -1 } = move;
    const board = position.board.slice();
    const rights = { ...position.rights };
    const piece = board[from];
    if (piece.type === "k") {
      rights[piece.color + "K"] = false;
      rights[piece.color + "Q"] = false;
    }
    const rookRights = { 0: "bQ", 7: "bK", 56: "wQ", 63: "wK" };
    if (rookRights[from]) rights[rookRights[from]] = false;
    if (rookRights[to]) rights[rookRights[to]] = false;

    board[from] = null;
    board[to] = promotion ? { ...piece, type: promotion } : piece;
    if (capture !== undefined) board[capture] = null;
    if (rookFrom !== undefined) {
      board[rookTo] = board[rookFrom];
      board[rookFrom] = null;
    }
    return {
      board, rights, enPassant, turn: opposite(position.turn),
      number: position.number + (position.turn === "b" ? 1 : 0)
    };
  }

  function legal(position, from) {
    return candidates(position, from).filter(move => !inCheck(apply(position, move), position.turn));
  }

  function all(position) {
    return position.board.flatMap((_, square) => legal(position, square));
  }

  function notation(position, move, available, next, replies) {
    const { from, to, promotion, castle, capture } = move;
    const piece = position.board[from];
    const isCapture = position.board[to] || capture !== undefined;
    let san = "";
    if (castle) {
      san = castle === "K" ? "O-O" : "O-O-O";
    } else {
      if (piece.type === "p") {
        if (isCapture) san = name(from)[0];
      } else {
        san = piece.type.toUpperCase();
        const alternatives = available.filter(other =>
          other.to === to && other.from !== from && position.board[other.from].type === piece.type
        );
        if (alternatives.length) {
          const sameFile = alternatives.some(other => file(other.from) === file(from));
          const sameRank = alternatives.some(other => rank(other.from) === rank(from));
          san += !sameFile ? name(from)[0] : sameRank ? name(from) : name(from)[1];
        }
      }
      san += (isCapture ? "x" : "") + name(to);
      if (promotion) san += "=" + promotion.toUpperCase();
    }
    if (next && inCheck(next)) san += replies.length ? "+" : "#";
    return san;
  }

  const key = move => name(move.from) + name(move.to) + (move.promotion ?? "");
  return { initial, fromFEN, apply, all, inCheck, name, notation, key };
})();

class MoveTree {
  constructor(position = Chess.initial()) {
    this.gamePosition = null;
    this.root = this.current = {
      position, available: Chess.all(position), parent: null, children: new Map(),
      preferred: null, move: null, san: "", depth: 0
    };
  }

  play(move) {
    const parent = this.current;
    const key = Chess.key(move);
    let node = parent.children.get(key);
    if (!node) {
      const position = Chess.apply(parent.position, move);
      const available = Chess.all(position);
      node = {
        position, available, parent, children: new Map(), preferred: null,
        move, san: Chess.notation(parent.position, move, parent.available, position, available),
        depth: parent.depth + 1
      };
      parent.children.set(key, node);
    }
    return this.visitChild(node);
  }

  visitChild(node) {
    if (!node || node.parent !== this.current) return false;
    this.current.preferred = node;
    this.current = node;
    return true;
  }

  forward() {
    return this.visitChild(this.current.preferred);
  }

  back() {
    if (!this.current.parent) return false;
    this.current = this.current.parent;
    return true;
  }

  line() {
    const path = [];
    for (let node = this.current; node.parent; node = node.parent) path.push(node);
    return path.reverse();
  }
}
