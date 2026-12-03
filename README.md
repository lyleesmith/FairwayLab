# FairwayLab — Golf Carry, Green Dispersion & Driving Range Studio

A modern, zero-dependency web app for tracking your golf carry distances, inspecting each club's front-to-back dispersion on its own target green, and visualizing your entire bag together on an interactive driving range to spot gapping overlaps.

## Features

- **Driving Range & Overlaps View**:
  - **Gapping Lanes + Overlap Rail**: All clubs aligned on a shared yardage scale with automatic amber/red overlap ribbons wherever a shorter club's max carry exceeds a longer club's min carry, plus a yard-by-yard coverage & overlap heatmap underneath.
  - **Top-Down Driving Range**: Classic tee-box-to-downrange fan view with curved yardage arcs, flight trajectories, landing ovals, and overlap connectors.
  - Toggle individual clubs or use quick presets (`All Clubs`, `Woods`, `Long Irons`, `Mid Irons`, `Wedges`, `Overlapping Only`).
- **All Greens View**: Every club in your bag plotted separately on its own target green card with live Green Depth (`20–40 yds`) and Pin Position (`Front / Middle / Back`) controls.
- **Green Inspector & Bag Manager**: Full-size interactive green view with Green-Hit %, Core 50% IQR window, Playing Min–Max window, outlier toggle, club reordering/editing, and instant shot entry.
- **Google Sheets & CSV Import / Export**:
  - Copy & paste cells directly from Google Sheets (`Cmd+C` → `Cmd+V`), or drag-and-drop a `.csv` / `.tsv` / `.json` file.
  - Automatically detects Google Sheets columns (`1 club per column`), rows (`1 club per row`), or TrackMan CSV exports (`Club` & `Carry` columns).
  - Export back to Google Sheets CSV, Shot Log CSV, or full JSON backup.

## Running Locally

```bash
python3 serve.py 8765 --open
```

Then open `http://127.0.0.1:8765` in your browser. All data saves automatically in your browser's `localStorage`.

## Deploying Online

Because FairwayLab uses zero build tools, you can deploy this folder directly to **Netlify Drop**, **GitHub Pages**, **Cloudflare Pages**, or **Vercel** as a static site.
