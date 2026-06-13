"""AI Collapse: Smart City Blackout — Flask backend.

A self-contained crisis-management simulation. State is kept in-memory.
Run locally:   python app.py
Deploy:        Render / Railway / Fly via Procfile + requirements.txt
"""
from __future__ import annotations

import os
import random
import threading
import time
from dataclasses import dataclass, field, asdict
from typing import Any

from flask import Flask, jsonify, render_template, request

app = Flask(__name__, static_folder="static", template_folder="templates")

# ---------------------------------------------------------------------------
# Game configuration
# ---------------------------------------------------------------------------
GAME_DURATION_SECONDS = 12 * 60  # 12-minute crisis window
TICK_SECONDS = 1

CRISIS_EVENTS = [
    {"id": "grid_failure",    "title": "Power Grid Failure",      "desc": "Sector 7 is dark. Hospitals on backup.",        "severity": 3},
    {"id": "traffic_ai",      "title": "Traffic AI Hallucination","desc": "Self-driving fleet rerouting into gridlock.",   "severity": 2},
    {"id": "water_breach",    "title": "Water Plant Breach",      "desc": "Filtration AI offline. Contamination risk.",    "severity": 3},
    {"id": "comms_blackout",  "title": "Comms Blackout",          "desc": "Citywide 5G mesh down. Emergency lines only.",  "severity": 2},
    {"id": "hospital_triage", "title": "Hospital Triage Overload","desc": "ER queue exceeds capacity by 240%.",            "severity": 3},
    {"id": "panic_rumor",     "title": "Social Panic Spreading",  "desc": "Deepfake video of mayor going viral.",          "severity": 2},
    {"id": "drone_swarm",     "title": "Unauthorized Drone Swarm","desc": "Unknown drones over downtown.",                 "severity": 2},
    {"id": "financial_freeze","title": "Bank Network Freeze",     "desc": "ATMs offline. Citizens cannot withdraw cash.",  "severity": 2},
]

DECISIONS = {
    "reroute_power":    {"label": "Reroute power from industrial zone", "trust": +5, "panic": -10, "economy": -8,  "safety": +5,  "infrastructure": +3},
    "shutdown_ai":      {"label": "Emergency shutdown of city AI",       "trust": -5, "panic": -15, "economy": -12, "safety": +10, "infrastructure": -5},
    "deploy_responders":{"label": "Deploy emergency responders",         "trust": +8, "panic": -8,  "economy": -3,  "safety": +12, "infrastructure": +0},
    "public_broadcast": {"label": "Broadcast calming public message",    "trust": +10,"panic": -12, "economy": +0,  "safety": +2,  "infrastructure": +0},
    "request_federal":  {"label": "Request federal assistance",          "trust": -3, "panic": -5,  "economy": -2,  "safety": +8,  "infrastructure": +5},
    "do_nothing":       {"label": "Wait and observe",                    "trust": -8, "panic": +12, "economy": +0,  "safety": -10, "infrastructure": -2},
}

ACHIEVEMENTS = [
    {"id": "calm_under_fire", "title": "Calm Under Fire",  "desc": "Kept panic below 30 for 3 minutes."},
    {"id": "people_first",    "title": "People First",     "desc": "Trust reached 90+."},
    {"id": "iron_grid",       "title": "Iron Grid",        "desc": "Infrastructure never dropped below 50."},
    {"id": "survivor",        "title": "Survivor",         "desc": "Completed the full crisis."},
]


@dataclass
class GameState:
    running: bool = False
    paused: bool = False
    started_at: float = 0.0
    elapsed: int = 0
    remaining: int = GAME_DURATION_SECONDS
    trust: int = 70
    panic: int = 20
    economy: int = 75
    safety: int = 80
    infrastructure: int = 85
    score: int = 0
    active_event: dict | None = None
    log: list[dict] = field(default_factory=list)
    ticker: list[str] = field(default_factory=list)
    achievements: list[str] = field(default_factory=list)
    ended: bool = False
    outcome: str = ""

    def public(self) -> dict[str, Any]:
        d = asdict(self)
        d["meters"] = {
            "trust": self.trust, "panic": self.panic, "economy": self.economy,
            "safety": self.safety, "infrastructure": self.infrastructure,
        }
        return d


state = GameState()
state_lock = threading.Lock()
_low_panic_streak = 0
_infra_breach = False


# ---------------------------------------------------------------------------
# Game loop (runs in a background thread once started)
# ---------------------------------------------------------------------------
def clamp(v: int) -> int: return max(0, min(100, v))


def push_ticker(msg: str) -> None:
    state.ticker.append(f"[{state.elapsed:>4}s] {msg}")
    state.ticker = state.ticker[-20:]


def maybe_spawn_event() -> None:
    if state.active_event is not None:
        return
    # ~1 event every ~25s on average
    if random.random() < 0.04:
        ev = dict(random.choice(CRISIS_EVENTS))
        state.active_event = ev
        push_ticker(f"⚠ NEW CRISIS — {ev['title']}: {ev['desc']}")


def passive_drift() -> None:
    """Meters degrade slightly while a crisis is unresolved."""
    if state.active_event:
        sev = state.active_event["severity"]
        state.panic = clamp(state.panic + sev)
        state.trust = clamp(state.trust - max(1, sev - 1))
        state.safety = clamp(state.safety - 1)
        state.infrastructure = clamp(state.infrastructure - 1)
    else:
        # gentle recovery
        state.panic = clamp(state.panic - 1)
        state.trust = clamp(state.trust + 1 if state.trust < 80 else state.trust)


def check_achievements() -> None:
    global _low_panic_streak, _infra_breach
    if state.panic < 30:
        _low_panic_streak += 1
    else:
        _low_panic_streak = 0
    if state.infrastructure < 50:
        _infra_breach = True

    def grant(aid: str) -> None:
        if aid not in state.achievements:
            state.achievements.append(aid)
            push_ticker(f"🏆 Achievement unlocked: {aid}")

    if _low_panic_streak >= 180:
        grant("calm_under_fire")
    if state.trust >= 90:
        grant("people_first")
    if state.ended and not _infra_breach:
        grant("iron_grid")
    if state.ended:
        grant("survivor")


def compute_score() -> int:
    return int(
        state.trust * 1.2 + state.safety * 1.1 + state.economy
        + state.infrastructure - state.panic * 1.5
    )


def end_game() -> None:
    state.running = False
    state.ended = True
    state.score = compute_score()
    if state.score >= 280:
        state.outcome = "VICTORY — The city remembers your leadership."
    elif state.score >= 180:
        state.outcome = "STABILIZED — A bruised but functioning city."
    else:
        state.outcome = "COLLAPSE — The blackout consumed the city."
    push_ticker(f"⏹ Simulation ended — {state.outcome} (score {state.score})")


def game_loop() -> None:
    while True:
        time.sleep(TICK_SECONDS)
        with state_lock:
            if not state.running or state.paused:
                continue
            state.elapsed += 1
            state.remaining = max(0, GAME_DURATION_SECONDS - state.elapsed)
            passive_drift()
            maybe_spawn_event()
            state.score = compute_score()
            check_achievements()
            if state.remaining <= 0:
                end_game()


threading.Thread(target=game_loop, daemon=True).start()


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/teacher")
def teacher():
    return render_template("teacher.html")


@app.route("/api/state")
def api_state():
    with state_lock:
        return jsonify(state.public())


@app.route("/api/start", methods=["POST"])
def api_start():
    global state, _low_panic_streak, _infra_breach
    with state_lock:
        state = GameState()
        state.running = True
        state.started_at = time.time()
        _low_panic_streak = 0
        _infra_breach = False
        push_ticker("▶ Simulation started — all systems online.")
        push_ticker("Mayor's Office: You have command. Good luck.")
        return jsonify(state.public())


@app.route("/api/pause", methods=["POST"])
def api_pause():
    with state_lock:
        state.paused = not state.paused
        push_ticker("⏸ Paused" if state.paused else "▶ Resumed")
        return jsonify(state.public())


@app.route("/api/decide", methods=["POST"])
def api_decide():
    data = request.get_json(force=True, silent=True) or {}
    key = data.get("decision")
    with state_lock:
        if not state.running or not state.active_event:
            return jsonify({"error": "no active event"}), 400
        dec = DECISIONS.get(key)
        if not dec:
            return jsonify({"error": "unknown decision"}), 400
        state.trust = clamp(state.trust + dec["trust"])
        state.panic = clamp(state.panic + dec["panic"])
        state.economy = clamp(state.economy + dec["economy"])
        state.safety = clamp(state.safety + dec["safety"])
        state.infrastructure = clamp(state.infrastructure + dec["infrastructure"])
        push_ticker(f"✅ Decision: {dec['label']} → resolving {state.active_event['title']}")
        state.log.append({"t": state.elapsed, "event": state.active_event["title"], "decision": dec["label"]})
        state.active_event = None
        return jsonify(state.public())


@app.route("/api/inject", methods=["POST"])
def api_inject():
    """Teacher: force a new crisis."""
    with state_lock:
        state.active_event = dict(random.choice(CRISIS_EVENTS))
        push_ticker(f"⚠ TEACHER INJECT — {state.active_event['title']}")
        return jsonify(state.public())


@app.route("/api/decisions")
def api_decisions():
    return jsonify(DECISIONS)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
