const status = document.querySelector("#status");
const error = document.querySelector("#error");
const restart = document.querySelector("#new-game");
const retry = document.querySelector("#retry");
const note = document.querySelector("#save-note");
const board = document.querySelector("#board");
const playView = document.querySelector("#play");
const historyView = document.querySelector("#history");
const playLink = document.querySelector('a[href="#play"]');
const historyLink = document.querySelector('a[href="#history"]');
const historyStatus = document.querySelector("#history-status");
const historyList = document.querySelector("#history-list");
const historyActions = document.querySelector("#history-actions");
const storageKey = "tic-tac-toe.game";

let game;
let id;
let busy = true;
let failed = false;
let historyRequest = 0;

try {
  id = localStorage.getItem(storageKey);
} catch {
  note.textContent = "This browser can’t remember your game after a refresh.";
}

const cells = Array.from({ length: 9 }, (_, index) => {
  const cell = document.createElement("button");
  cell.type = "button";
  cell.className = "cell";
  cell.addEventListener("click", () => {
    if (cell.getAttribute("aria-disabled") === "true") return;
    run("Saving move…", () => request("/move", { cell: index, turn: game.turn }),
      "Couldn’t save this move. Reload the game and try again.");
  });
  board.append(cell);
  return cell;
});

function render() {
  const finished = game?.winner || game?.draw;
  cells.forEach((cell, index) => {
    const mark = game?.board[index];
    cell.textContent = mark ?? "";
    cell.dataset.mark = mark ?? "";
    cell.classList.toggle("winning", game?.line?.includes(index) ?? false);
    cell.setAttribute("aria-label", `Row ${Math.floor(index / 3) + 1}, column ${index % 3 + 1}: ${mark ?? "empty"}`);
    cell.setAttribute("aria-disabled", String(Boolean(busy || failed || !game || finished || mark)));
  });
  restart.disabled = busy;
  retry.disabled = busy;
  retry.hidden = !failed;
  if (!busy) {
    status.textContent = game?.winner ? `${game.winner} wins!` : game?.draw ? "It’s a draw!" :
      game ? `${game.next}’s turn` : "Game unavailable";
  }
}

async function request(path = "", data) {
  const headers = {};
  if (id) headers["X-Game-ID"] = id;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`/api/game${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!response.ok) {
    if (response.status === 404 && path === "" && data === undefined) return request("", {});
    throw new Error(`Request failed: ${response.status}`);
  }
  return response.json();
}

async function run(message, action, failureMessage) {
  busy = true;
  error.hidden = true;
  status.textContent = message;
  render();

  try {
    game = await action();
    if (id !== game.id) {
      id = game.id;
      try {
        localStorage.setItem(storageKey, id);
      } catch {
        note.textContent = "This browser can’t remember your game after a refresh.";
      }
    }
    failed = false;
    if (!historyView.hidden) loadHistory();
  } catch {
    failed = true;
    error.textContent = failureMessage;
    error.hidden = false;
  } finally {
    busy = false;
    render();
  }
}

function load() {
  run("Loading game…", () => id ? request() : request("", {}),
    "Couldn’t load the game. Try reloading it.");
}

async function loadHistory() {
  const currentRequest = ++historyRequest;
  historyStatus.textContent = "Loading history…";
  historyList.hidden = true;
  historyActions.hidden = true;

  try {
    const results = await request("/history");
    if (currentRequest !== historyRequest) return;
    historyList.replaceChildren(...results.map((result) => {
      const item = document.createElement("li");
      item.textContent = result === "draw" ? "Draw" : `${result} won`;
      return item;
    }));
    if (results.length) {
      historyStatus.textContent = "Completed games, newest first.";
      historyList.hidden = false;
    } else {
      historyStatus.textContent = "No completed games yet. Finish a game to see its result here.";
    }
  } catch {
    if (currentRequest !== historyRequest) return;
    historyStatus.textContent = "Couldn’t load game history. Try again.";
    historyActions.hidden = false;
  }
}

function showView(moveFocus = false) {
  const showingHistory = location.hash === "#history";
  playView.hidden = showingHistory;
  historyView.hidden = !showingHistory;
  playLink.removeAttribute("aria-current");
  historyLink.removeAttribute("aria-current");
  (showingHistory ? historyLink : playLink).setAttribute("aria-current", "page");
  if (moveFocus) (showingHistory ? historyView : playView.querySelector(".game")).focus();
  if (showingHistory) loadHistory();
}

restart.addEventListener("click", () => run("Starting new game…", () => request("", {}),
  "Couldn’t start a new game. Try again."));
retry.addEventListener("click", load);
document.querySelector("#history-retry").addEventListener("click", loadHistory);
window.addEventListener("hashchange", () => showView(true));
showView();
load();
