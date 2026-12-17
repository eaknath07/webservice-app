import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const winningLines = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
] as const;

type Mark = "X" | "O";

function readGame(id: string, board: string) {
  const line = winningLines.find(([a, b, c]) =>
    board[a] !== "." && board[a] === board[b] && board[a] === board[c]);
  const turn = board.replaceAll(".", "").length;
  return {
    id,
    board: [...board].map((mark) => mark === "." ? null : mark as Mark),
    turn,
    next: turn % 2 === 0 ? "X" : "O",
    winner: line ? board[line[0]] as Mark : null,
    line: line ?? null,
    draw: !line && turn === 9,
  };
}

export function openGames(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY NOT NULL,
      board TEXT NOT NULL CHECK (length(board) = 9 AND board NOT GLOB '*[^.XO]*')
    ) STRICT;
    CREATE TABLE IF NOT EXISTS game_series (
      game_id TEXT PRIMARY KEY NOT NULL REFERENCES games (id),
      root_id TEXT NOT NULL REFERENCES games (id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS game_series_root_idx ON game_series (root_id);
  `);
  const insert = db.prepare("INSERT INTO games (id, board) VALUES (?, ?)");
  const select = db.prepare("SELECT board FROM games WHERE id = ?");
  const update = db.prepare("UPDATE games SET board = ? WHERE id = ? AND board = ?");
  const findRoot = db.prepare(`
    SELECT COALESCE(game_series.root_id, games.id) AS root_id
    FROM games LEFT JOIN game_series ON game_series.game_id = games.id
    WHERE games.id = ?
  `);
  const link = db.prepare("INSERT INTO game_series (game_id, root_id) VALUES (?, ?)");
  const selectHistory = db.prepare(`
    SELECT games.id, games.board FROM games
    JOIN (
      SELECT ? AS id UNION ALL
      SELECT game_id FROM game_series WHERE root_id = ?
    ) AS history ON history.id = games.id
    ORDER BY games.rowid DESC
  `);

  function rootFor(id: string) {
    return findRoot.get(id)?.root_id as string | undefined;
  }

  return {
    get(id: string) {
      const row = select.get(id);
      return row ? readGame(id, row.board as string) : null;
    },
    create(previousId = "") {
      const id = randomUUID();
      const board = ".........";
      const root = rootFor(previousId);
      if (!root) {
        insert.run(id, board);
      } else {
        db.exec("BEGIN");
        try {
          insert.run(id, board);
          link.run(id, root);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }
      return readGame(id, board);
    },
    history(id: string) {
      const root = rootFor(id);
      if (!root) return [];
      return selectHistory.all(root, root).flatMap((row) => {
        const { winner, draw } = readGame(row.id as string, row.board as string);
        return winner ? [winner] : draw ? ["draw" as const] : [];
      });
    },
    move(id: string, cell: number, turn: number) {
      const row = select.get(id);
      if (!row) return null;
      const board = row.board as string;
      const game = readGame(id, board);
      if (game.turn !== turn || board[cell] !== "." || game.winner || game.draw) return null;

      const nextBoard = board.slice(0, cell) + game.next + board.slice(cell + 1);
      return update.run(nextBoard, id, board).changes === 1 ? readGame(id, nextBoard) : null;
    },
    close() {
      db.close();
    },
  };
}
