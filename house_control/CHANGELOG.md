# Changelog

## 0.4.0

- **Sensors and other devices to watch**: door and window contacts, motion sensors, thermometers,
  a robot vacuum, a TV or a speaker, a washing machine or another appliance, a 3D printer and an
  energy meter. Add one in the editor (**Sensor**), put it where it really is and link it to its Home
  Assistant entity: the kind is matched for you. Each shows in the 3D model with a status light (a
  door open, motion, the washer running) and as a tile among its room's devices.
- A robot vacuum can be sent out and called home from its tile, a TV or a speaker switched on and off.
- **Daylight**: the 3D view is lit by day and dark at night, following Home Assistant's sun (and how
  cloudy it is), or the clock without it. A home without smart lamps is no longer dark in daytime.
  Editor → Home → **Daylight** can keep it always day or always night instead.

## 0.3.1

- On a phone, the editor's **Home** section now has **Import…** and **Export…** for the plan file.
  Until now they were only in the computer layout.

## 0.3.0

- Photo walk (menu → **Photo walk…**, best on a phone): numbered pins in the 3D model show where to
  stand in each room and which way to point the camera, plus one spot in front of every radiator and
  AC. Take the photo, and the walk moves on to the next spot. Skip, retake or add more as you go.
- Photos are scaled down on the phone and kept in the add-on's own storage (`/data/photos`), with the
  spot's position and direction. They are in Home Assistant backups and nowhere else.
- Editor → Home: **Download photos** gives one zip with the photos, where each was taken, and the
  plan, ready for an AI assistant to correct the plan from.

## 0.2.1

- Fix: the add-on did not see that it runs in Home Assistant (the base image's init hides the
  Supervisor token from the app). It showed no real devices, and the floor plan was saved inside
  the image, so an update lost it. The token is now read from the container environment and the
  plan is kept in `/data`, which survives updates and is in backups. A plan saved with 0.2.0 or
  earlier is gone: import it again (**Edit home… → Import…**).

## 0.2.0

- Radiators. A heat-only `climate.*` entity (a radiator valve or a heater) becomes a radiator: a
  panel radiator low on its wall in the 3D model that glows while it heats, and a sheet with the
  target in half degrees, Comfort and Eco one tap away, how far the valve is open and whether it
  saw an open window. Linking such an entity in the editor makes the device a radiator by itself;
  the editor's **Type** field switches any device between AC and radiator.
- Tuya valves (Moes HY368 and its twins) are switched on in `auto`, the only mode in which they
  regulate to their target.
- A target or power change sent to a radiator is kept on screen for 25 seconds, so a valve that
  reports back late does not make the panel jump back.
- A home without lights no longer says "No lights on" or shows **All on** / **All off**.

## 0.1.1

- Fix the install: the image now builds from Home Assistant's multi-platform base image instead of
  an empty `BUILD_FROM`.

## 0.1.0

- First version: the 3D panel and the floor plan editor in the Home Assistant sidebar, linked to
  Home Assistant's lights, switches, climate entities and temperature sensors.
