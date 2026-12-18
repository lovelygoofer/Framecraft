# FrameCraft

FrameCraft is a browser-based practice space for learning video-editing workflows. It brings together an editing simulator, shortcut practice, visual demonstrations, editing challenges, and progress tracking in one interface.

The project is designed for hands-on practice with concepts and workflows used in **DaVinci Resolve**, **Adobe After Effects**, and **CapCut**.

## Features

- **Editing simulator** — practice editing concepts in an interactive timeline-style workspace.
- **Shortcut Lab** — learn and drill keyboard shortcuts, with support for Windows and macOS mappings.
- **Visual demonstrations** — explore guided demonstrations and practise them in the simulator.
- **Editing challenges** — work through practical tasks and record your results.
- **Progress tracking** — review completed challenges, demonstrations, and shortcut-practice statistics.
- **Local progress saving** — practice progress and custom shortcut mappings are stored in your browser's local storage.

> FrameCraft is a learning/practice environment, not a replacement for the actual video-editing applications.

## Getting started

### Requirements

- Node.js (version 22 or later recommended)
- npm

### Install dependencies

```bash
npm install
```

### Start the development server

```bash
npm run dev
```

Vite starts the local development server at [http://localhost:3000](http://localhost:3000).

### Build for production

```bash
npm run build
```

The production-ready files are generated in the `dist/` directory.

### Preview the production build

```bash
npm run preview
```

### Type-check the project

```bash
npm run lint
```

## Tech stack

- React 19
- TypeScript
- Vite
- Tailwind CSS 4
- Lucide React

## Deployment

The project is configured for **GitHub Pages** deployment through GitHub Actions.

1. Open the repository's **Settings → Pages**.
2. Set the build and deployment source to **GitHub Actions**.
3. Push changes to `main` to trigger the deployment workflow, or run the workflow manually from the **Actions** tab.

Vite is configured with the `/Framecraft/` base path for the repository's GitHub Pages project URL.

## Project scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server on port 3000 |
| `npm run build` | Build the production app |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run the TypeScript compiler without emitting files |
| `npm run clean` | Remove generated build output and `server.js` |

## Progress data

FrameCraft saves practice progress in the current browser using local storage. This means progress is browser- and device-specific; it is not automatically synced between browsers or devices. Clearing the browser's site data can remove saved progress.

## Contributing

For changes, create a feature or fix branch and open a pull request against `main`. Keep pull requests focused and include a short summary of the changes and any relevant testing performed.
