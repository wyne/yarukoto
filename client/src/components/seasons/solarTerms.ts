/**
 * The 24 solar terms (二十四節気), which split the year into fortnights by where
 * the sun stands on its path. Each starts on the day the sun's apparent
 * longitude crosses a multiple of 15°, counted from the spring equinox.
 *
 * The days are worked out from the sun rather than kept as a table because
 * they drift by a day between years. They are reckoned in Japan time, where
 * the calendar that names them is kept, so a term begins on the same date for
 * everyone however their clock is set.
 */

export type SeasonScene = 'plum' | 'cherry' | 'leaves' | 'fireflies' | 'clouds' | 'grass' | 'maple' | 'snow';

export interface SolarTerm {
  /** Romanized name. */
  name: string;
  kanji: string;
  /** What the name means, said plainly. */
  meaning: string;
  scene: SeasonScene;
}

/** In order of longitude, from 0° (the spring equinox) in steps of 15°. */
export const SOLAR_TERMS: readonly SolarTerm[] = [
  { name: 'Shunbun', kanji: '春分', meaning: 'Spring equinox', scene: 'cherry' },
  { name: 'Seimei', kanji: '清明', meaning: 'Clear and bright', scene: 'cherry' },
  { name: 'Kokuu', kanji: '穀雨', meaning: 'Grain rain', scene: 'cherry' },
  { name: 'Rikka', kanji: '立夏', meaning: 'Summer begins', scene: 'leaves' },
  { name: 'Shōman', kanji: '小満', meaning: 'Grain fills', scene: 'leaves' },
  { name: 'Bōshu', kanji: '芒種', meaning: 'Grain in ear', scene: 'fireflies' },
  { name: 'Geshi', kanji: '夏至', meaning: 'Summer solstice', scene: 'fireflies' },
  { name: 'Shōsho', kanji: '小暑', meaning: 'Lesser heat', scene: 'clouds' },
  { name: 'Taisho', kanji: '大暑', meaning: 'Greater heat', scene: 'clouds' },
  { name: 'Risshū', kanji: '立秋', meaning: 'Autumn begins', scene: 'clouds' },
  { name: 'Shosho', kanji: '処暑', meaning: 'Heat ends', scene: 'grass' },
  { name: 'Hakuro', kanji: '白露', meaning: 'White dew', scene: 'grass' },
  { name: 'Shūbun', kanji: '秋分', meaning: 'Autumn equinox', scene: 'grass' },
  { name: 'Kanro', kanji: '寒露', meaning: 'Cold dew', scene: 'maple' },
  { name: 'Sōkō', kanji: '霜降', meaning: 'Frost descends', scene: 'maple' },
  { name: 'Rittō', kanji: '立冬', meaning: 'Winter begins', scene: 'maple' },
  { name: 'Shōsetsu', kanji: '小雪', meaning: 'Light snow', scene: 'snow' },
  { name: 'Taisetsu', kanji: '大雪', meaning: 'Heavy snow', scene: 'snow' },
  { name: 'Tōji', kanji: '冬至', meaning: 'Winter solstice', scene: 'snow' },
  { name: 'Shōkan', kanji: '小寒', meaning: 'Lesser cold', scene: 'snow' },
  { name: 'Daikan', kanji: '大寒', meaning: 'Greater cold', scene: 'snow' },
  { name: 'Risshun', kanji: '立春', meaning: 'Spring begins', scene: 'plum' },
  { name: 'Usui', kanji: '雨水', meaning: 'Rain water', scene: 'plum' },
  { name: 'Keichitsu', kanji: '啓蟄', meaning: 'Insects awaken', scene: 'plum' },
];

const DAY_MS = 86_400_000;
const JST_OFFSET_MS = 9 * 3_600_000;
const RAD = Math.PI / 180;

/**
 * The sun's apparent ecliptic longitude in degrees at an instant.
 *
 * The low-precision solar theory, good to about 0.01°, which is a quarter of an
 * hour of the sun's motion: a crossing would have to land within minutes of
 * midnight in Tokyo for the day to come out wrong.
 */
export function sunLongitude(ms: number): number {
  const t = (ms / DAY_MS + 2440587.5 - 2451545) / 36525;
  const l0 = 280.46646 + 36000.76983 * t + 0.0003032 * t * t;
  const m = (357.52911 + 35999.05029 * t - 0.0001537 * t * t) * RAD;
  const c =
    (1.914602 - 0.004817 * t - 0.000014 * t * t) * Math.sin(m) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * m) +
    0.000289 * Math.sin(3 * m);
  const omega = (125.04 - 1934.136 * t) * RAD;
  const apparent = l0 + c - 0.00569 - 0.00478 * Math.sin(omega);
  return ((apparent % 360) + 360) % 360;
}

/** Which term a calendar day falls in: the one under way when the day ends in Japan. */
function termIndexOn(year: number, month: number, day: number): number {
  const endOfDay = Date.UTC(year, month, day + 1) - JST_OFFSET_MS;
  return Math.floor(sunLongitude(endOfDay) / 15) % 24;
}

export interface SolarTermSpan {
  term: SolarTerm;
  /** First and last day, as local dates at midnight. */
  start: Date;
  end: Date;
}

/** The term a local calendar day falls in, with the days it runs. */
export function solarTermFor(date: Date): SolarTermSpan {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  const index = termIndexOn(y, m, d);
  // A term runs 14 to 16 days, so these walks are short.
  let back = 0;
  while (back < 20 && termIndexOn(y, m, d - back - 1) === index) back++;
  let ahead = 0;
  while (ahead < 20 && termIndexOn(y, m, d + ahead + 1) === index) ahead++;
  return {
    term: SOLAR_TERMS[index],
    start: new Date(y, m, d - back),
    end: new Date(y, m, d + ahead),
  };
}
