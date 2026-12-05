# Koi motion follows the owner's switch, not the OS reduced-motion setting

The swimming koi are part of the dashboard's identity, and the owner wants them to swim on every device unless they turn them off. So the Settings switch "Swimming koi" (`web/src/preferences.ts`, stored per browser, applied live) is the only thing that stops them; the OS `prefers-reduced-motion` setting is deliberately not consulted for the koi. This is a deliberate deviation from the usual accessibility default, chosen by the owner for a single-person app where the owner controls the switch.

Interface transitions are separate: `web/src/style.css` turns the panel transitions off under `prefers-reduced-motion: reduce`. The design explorations' note that "interface transitions always play" no longer holds.

## Evidence

Stage 78 (owner decisions, 2026-10-21), `design/explorations/HANDOFF.md` (Settings), and the comment audit (stages 298 and 299).
