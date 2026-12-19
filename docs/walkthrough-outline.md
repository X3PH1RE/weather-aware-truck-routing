# Loom walkthrough outline (7 to 8 minutes)

1. **Problem (0:30).** Route choice by weather, load and time. Show the finished screen.
2. **Rules and tests (1:30).** Open `risk.py` and the threshold table. Show the boundary tests (25 mph, 1.00 rain, 3.0 snow) and the load rules. Mention the mutation checks.
3. **Demo, calm trip (1:30).** Chicago to Denver, 42,000 lb. Three routes, the recommended badge and the reason, ribbons, checkpoint popup with ETA.
4. **Demo, storm trip (1:30).** A trip with real High or Severe stretches. Compare the ribbons, change the load to 31,000 lb and then 45,000 lb to show the load rules shifting levels.
5. **Heatmap (1:00).** Drag the slider, press Play. Point out that no network calls are made while scrubbing.
6. **Code tour (1:00).** Sampling, ranking order, weather batching and caching, the one-call analysis.
7. **Tradeoffs and limits (0:30).** Unknown weather is never Low, no rest breaks, about 7 s analysis, browser time zone.
