# House Control

Your home as a live 3D model in the Home Assistant sidebar, on your phone and on any computer.
Lights, plugs (`switch.*`), air conditioners (`climate.*`) and temperature sensors come from this
Home Assistant: the add-on talks to it through the Supervisor, so there is no token to create.

## First steps

1. Open **House** in the sidebar. It starts with a single room.
2. Open the menu (top right) → **Edit home…**. Draw your rooms, or press **Import…** to load a
   floor plan file (the format is in `docs/floor-plan.md` of the repository).
3. Select a lamp or an AC on the plan and pick its entity under **Real device**. Anything not
   linked stays simulated. Add a radiator with the **AC** tool and link it to the radiator's
   `climate.*` entity: it turns into a radiator by itself.
4. Press **Save & apply**. The plan is kept in the add-on's own storage and included in backups.

## Photo walk

To make the model look like your home, take a photo walk: open the menu (top right) →
**Photo walk…** on your phone. Each numbered pin is a spot to stand on, and its arrow shows which way
to point the camera. After each photo the walk moves to the next spot. When you are done, open
**Edit home…** and press **Download photos** under Home. You get one zip with the photos, the spot
each one was taken from, and the plan. Give it to an AI assistant to correct the plan, then import
the result.

The photos stay in the add-on's storage on this Home Assistant (and in its backups).

## On the iPhone

Open Home Assistant in the Companion app and tap **House** in the sidebar: the iPhone gets the
touch layout. In Safari, open it the same way and use **Share → Add to Home Screen**.

## What it can do

| Home Assistant | In House Control |
| --- | --- |
| `light.*` | A lamp: on/off, brightness, white temperature and colour as its colour modes allow |
| `switch.*` | A lamp on a plug: on/off |
| `climate.*` | An air conditioner: power, target, modes, fan speeds, swing, `eco` and `sleep` presets |
| `climate.*` that can only heat | A radiator: power, target in half degrees, Comfort and Eco temperatures, valve position and open-window state from its device's sensors |
| `sensor.*` with `device_class: temperature` | A thermometer for an AC's room, or a sensor of its own |
| `binary_sensor.*` (door, window, opening, motion, occupancy, presence) | A sensor that lights up while open or while it sees someone |
| `vacuum.*` | A robot vacuum: its state and battery; start it and send it home |
| `media_player.*` | A TV or a speaker: what it is playing; switch it on and off |
| `sensor.*` of a washer, dryer, dishwasher or 3D printer | An appliance: running, paused, done, or its progress |
| `sensor.*` in W or kWh | An energy meter: its reading |
| `sun.sun`, `weather.*` | How light the 3D view is (Editor → Home → **Daylight**) |

Changes made elsewhere (a wall switch, an automation) show up within a second.

## Security

The add-on is only reachable through Home Assistant's Ingress, so only people signed in to Home
Assistant can use it, and it can only call the light, switch, climate, vacuum (start, pause, return to base, locate) and media player (on, off) services listed above.
