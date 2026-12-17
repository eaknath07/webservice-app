import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openGames } from "../build/games.js";

function play(games, id, cells) {
  return cells.map((cell, turn) => {
    const game = games.move(id, cell, turn);
    assert.ok(game);
    return game;
  }).at(-1);
}

test("alternates turns, highlights a winner, and rejects moves after a win", (t) => {
  const games = openGames(":memory:");
  t.after(() => games.close());
  const { id, next } = games.create();
  assert.equal(next, "X");
  const game = play(games, id, [0, 3, 1, 4, 2]);
  assert.deepEqual(game.board, ["X", "X", "X", "O", "O", null, null, null, null]);
  assert.equal(game.winner, "X");
  assert.deepEqual(game.line, [0, 1, 2]);
  assert.equal(games.move(id, 5, 5), null);
});

test("detects a draw when the board fills without a winner", (t) => {
  const games = openGames(":memory:");
  t.after(() => games.close());
  const { id } = games.create();
  const game = play(games, id, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.equal(game.draw, true);
  assert.equal(game.winner, null);
});

test("rejects stale turns, occupied cells, and nonexistent games", (t) => {
  const games = openGames(":memory:");
  t.after(() => games.close());
  const { id } = games.create();
  const played = games.move(id, 4, 0);
  assert.equal(played.next, "O");
  assert.equal(games.move(id, 0, 0), null);
  assert.equal(games.move(id, 4, 1), null);
  assert.equal(games.move(id, -1, 1), null);
  assert.equal(games.move("missing", 0, 0), null);
  assert.deepEqual(games.get(id), played);
});

test("reopens a saved game and keeps a new round separate", () => {
  const directory = mkdtempSync(join(tmpdir(), "tic-tac-toe-"));
  const path = join(directory, "games.sqlite");
  try {
    const original = openGames(path);
    let saved;
    try {
      saved = play(original, original.create().id, [0, 4]);
    } finally {
      original.close();
    }

    const reopened = openGames(path);
    try {
      assert.deepEqual(reopened.get(saved.id), saved);
      const newGame = reopened.create();
      assert.notEqual(newGame.id, saved.id);
      assert.deepEqual(newGame.board, Array(9).fill(null));
      assert.deepEqual(reopened.get(saved.id), saved);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("history shows only completed rounds in the same series, newest first", (t) => {
  const games = openGames(":memory:");
  t.after(() => games.close());
  const first = games.create();
  play(games, first.id, [0, 3, 1, 4, 2]);
  const second = games.create(first.id);
  play(games, second.id, [0, 3, 1, 4, 8, 5]);
  const third = games.create(second.id);
  play(games, third.id, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  const current = games.create(third.id);
  const unrelated = games.create("missing");
  play(games, unrelated.id, [0, 3, 1, 4, 2]);

  assert.deepEqual(games.history(current.id), ["draw", "O", "X"]);
  assert.deepEqual(games.history(first.id), ["draw", "O", "X"]);
  assert.deepEqual(games.history(unrelated.id), ["X"]);
  assert.deepEqual(games.history("missing"), []);
});

test("a game saved before history was added can become the first round", () => {
  const directory = mkdtempSync(join(tmpdir(), "tic-tac-toe-history-"));
  const path = join(directory, "games.sqlite");
  try {
    const legacy = new DatabaseSync(path);
    try {
      legacy.exec(`
        CREATE TABLE games (
          id TEXT PRIMARY KEY NOT NULL,
          board TEXT NOT NULL CHECK (length(board) = 9 AND board NOT GLOB '*[^.XO]*')
        ) STRICT;
        INSERT INTO games VALUES ('saved', 'XXXOO....'), ('unlinked', 'XXXOO....');
      `);
    } finally {
      legacy.close();
    }

    const updated = openGames(path);
    let nextId;
    try {
      assert.deepEqual(updated.history("saved"), ["X"]);
      nextId = updated.create("saved").id;
    } finally {
      updated.close();
    }

    const reopened = openGames(path);
    try {
      assert.deepEqual(reopened.history(nextId), ["X"]);
      assert.equal(reopened.get("unlinked").winner, "X");
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true });
  }
});
