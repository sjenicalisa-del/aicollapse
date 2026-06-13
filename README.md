# AI Collapse: Smart City Blackout

A 12-minute browser-based crisis-management simulator for students aged 13–18.
You are the AI-augmented mayor of a smart city the moment its central AI fails.

## Run locally
```bash
pip install -r requirements.txt
python app.py
# open http://localhost:5000   (teacher console: /teacher)
```

## Deploy
- **Render**: push to GitHub → New → Blueprint → select repo (uses `render.yaml`).
- **Railway / Fly / Heroku**: `Procfile` is included.

## What's fixed in this build
The `Begin Simulation` button now wires up the **entire** game loop, not just
the siren. On click the client:

1. Plays the siren (WebAudio).
2. Fades the intro overlay.
3. POSTs `/api/start` to boot the server-side 12-min countdown + crisis engine.
4. Starts the client polling loop that drives:
   - the global countdown HUD,
   - dashboard meters (Trust / Panic / Economy / Safety / Infrastructure),
   - the news ticker,
   - random crisis spawns + active-event modal,
   - alert flashes + emergency-state border,
   - the animated canvas city (intensity scales with Panic).
5. Hands control to the decision system.

All systems are started in one coordinated `bootSimulation()` call — see
`static/js/app.js`.

## Files
```
app.py                  Flask server + game state + 1-Hz tick loop
templates/index.html    Player UI
templates/teacher.html  Teacher control panel
static/js/city.js       Canvas animated smart-city background
static/js/audio.js      WebAudio siren / alert / victory engine
static/js/app.js        Client game loop + system bootstrap
static/css/style.css    Command-center theme
```
