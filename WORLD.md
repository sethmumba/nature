# World Simulation

## Goal
One 3D valley with river, swamp, forest, hills and birds. Changing time,
weather and seasons, with sound. Stylised realism.
Vite + vanilla JS + Three.js 0.163.0.


## Steps
1a. Terrain with a river valley, one DirectionalLight, hemisphere light, orbit camera
1b. Sky addon, ACES tone mapping, exposure 0.5
1c. Moving sun and moon, day/night, time slider
2. World state (single source of truth), clock, debug sliders
3. River and swamp water
4. Trees, grass, wind
5. Clouds, rain, thunder
6. Seasons, snow, ice, melt
7. Birds
8. Sound, polish, performance

## World logic
- Rain needs clouds. It raises soil moisture, then the river, after a delay.
- Below 0°C: snow and ice build up. Above 0°C: melting raises the river.
- Dry heat lowers water.
- Wind moves trees, grass, rain, snow and clouds the same way.
- Birds shelter in storms and are quiet at night.
- Weather changes gradually, starting on a spring morning.