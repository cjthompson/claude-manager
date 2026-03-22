# Changelog

## 2026-03-22

### Tasks
- Build pipeline and Go embed for dashboard (#dashboard, #phase7, #build)
- Keyboard shortcuts and final polish (#dashboard, #phase8, #polish)
- Agent Output widget with streaming text and auto-scroll (#dashboard, #phase4, #widget)
- Wire layout persistence: load on connect, save on editor exit (#dashboard, #phase6)
- Agent List widget with status indicators and context gauges (#dashboard, #phase4, #widget)
- Status Bar widget with connection status and keybindings (#dashboard, #phase4, #widget)
- Activity Feed widget with timestamped event stream (#dashboard, #phase4, #widget)
- Costs widget with per-agent spend bars and token breakdown (#dashboard, #phase4, #widget)
- Q&A widget filtering conversation from agent event stream (#dashboard, #phase4, #widget)
- Layout editor mode with drag/resize, widget picker, and Ctrl+E toggle (#dashboard, #phase5)

## 2026-03-21

### Tasks
- Dashboard shell component with panels, tabs, grid, and connection wiring (#dashboard, #phase3)
- Zustand layout store with tab/widget management and editor mode (#dashboard, #phase2)
- Zustand widget state store with per-widget reducer dispatch (#dashboard, #phase2)
- Zustand agent store with event-driven state (#dashboard, #phase2)
- Widget registry: type-safe registration and lookup (#dashboard, #phase2)
- WebSocket connection manager with reconnect and message routing (#dashboard, #phase1)
- Theme CSS (Gruvbox Hard) and global styles (#dashboard, #phase1, #design)
- Go daemon: save_layout and load_layout WebSocket commands (#dashboard, #phase1, #backend)
- Scaffold React + Vite + TypeScript dashboard project (#dashboard, #phase1)
- TypeScript types from Go daemon protocol (#dashboard, #phase1)
- Read docs/investigations/permission-prompt-tool-investigation.md and report back
