# Loom walkthrough outline (7 to 8 minutes)

1. **Problem (0:30).** Route choice by weather, load and time. Show the finished screen.
2. **Rules and tests (1:30).** Open `risk.py` and the threshold table. Show the boundary tests (25 mph, 1.00 rain, 3.0 snow) and the load rules. Mention the mutation checks.
3. **Demo, calm trip (1:30).** Chicago to Denver, 42,000 lb. Three routes, the recommended badge and the reason, ribbons, checkpoint popup with ETA.
4. **Demo, storm (1:30).** Open `/?demo=storm` and say it is a simulated storm on real routes. Route A runs into No Travel, Severe and High stretches, and the longer southern route is recommended with the reason shown. Click a purple checkpoint to show the wind figures and the load rule in the popup. Then explain that the 42,000 lb load turns 46 mph wind from Severe into No Travel.
5. **Heatmap (1:00).** In the storm demo, press Play and watch the storm cross the Plains. Drag the slider by hand. Point out that no network calls are made while scrubbing, and show the Network tab if you like.
6. **Code tour (1:00).** `risk.py` and its tests, the ranking in `recommend.py`, weather batching in `weather_client.py`, and the three map hooks in `frontend/src/map/`. Mention `docs/decisions.md` and `docs/api.md`.
7. **Tradeoffs and limits (0:30).** Unknown weather is never Low, no rest breaks, about 7 s analysis, browser time zone.
