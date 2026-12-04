// Time of day, hours 0-24. Single source of truth for the day/night cycle.
// One full day = 2 minutes (120s) => 0.2 hours per real second.
export const time = {
  hour: 7,           // start at 07:00
  playing: true,
  hoursPerSecond: 24 / 120,

  update(dt) {
    if (!this.playing) return;
    this.hour = (this.hour + this.hoursPerSecond * dt) % 24;
  },

  format() {
    const h = Math.floor(this.hour) % 24;
    const m = Math.floor((this.hour % 1) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  },
};
