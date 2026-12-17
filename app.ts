import express from "express";
import { readFileSync } from "node:fs";
import { openGames } from "./games.js";

const app = express();
const games = openGames(process.env.TICTACTOE_DB ?? "tic-tac-toe.sqlite");

// A running server must not serve frontend changes that need routes from a later build.
for (const file of ["index.html", "style.css", "game.js"]) {
  const content = readFileSync(new URL(`../public/${file}`, import.meta.url));
  app.get(file === "index.html" ? ["/", "/index.html"] : `/${file}`, (_req, res) => {
    res.set("Cache-Control", "no-cache").type(file).send(content);
  });
}
app.use("/api/game", express.json({ limit: "1kb" }), (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.get("/api/game", (req, res) => {
  const game = games.get(req.get("X-Game-ID") ?? "");
  if (!game) {
    res.status(404).json({ error: "Saved game not found." });
    return;
  }
  res.json(game);
});

app.get("/api/game/history", (req, res) => {
  res.json(games.history(req.get("X-Game-ID") ?? ""));
});

app.post("/api/game", (req, res) => {
  res.status(201).json(games.create(req.get("X-Game-ID")));
});

app.post("/api/game/move", (req, res) => {
  const { cell, turn } = req.body ?? {};
  if (!Number.isInteger(cell) || cell < 0 || cell > 8 ||
      !Number.isInteger(turn) || turn < 0 || turn > 8) {
    res.status(400).json({ error: "Invalid move." });
    return;
  }
  const id = req.get("X-Game-ID") ?? "";
  if (!games.get(id)) {
    res.status(404).json({ error: "Saved game not found." });
    return;
  }
  const game = games.move(id, cell, turn);
  if (!game) {
    res.status(409).json({ error: "That move is no longer available." });
    return;
  }
  res.json(game);
});

app.get("/log", (req, res) => {
  const randomValue = Math.floor(Math.random() * 1000);
  console.log("🎲 Random value:", randomValue);

  res.send("Generated random log");

  console.log("✅ Response sent for /log");
});

app.get("/user-vault/health", (req, res) => {
  res.json({
    success: true,
    env: "preview",
  });
});

const port = Number(process.env.PORT ?? 8080);
app.listen(port, "0.0.0.0", () => {
  console.log(`Server running on port ${port}`);
});
