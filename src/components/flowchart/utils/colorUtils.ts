import { colord, extend } from 'colord';
import namesPlugin from 'colord/plugins/names';

extend([namesPlugin]);

/** 10 preset colors */
export const PRESET_COLORS = [
  '#FFFFFF', '#F8BBD0', '#E1BEE7', '#D1C4E9', '#C5CAE9',
  '#BBDEFB', '#B2EBF2', '#B2DFDB', '#C8E6C9', '#F0F4C3',
  '#FFF9C4', '#FFECB3', '#FFE0B2', '#FFCCBC', '#D7CCC8',
  '#CFD8DC', '#E0E0E0', '#B0BEC5',
];

/** Color name map (used for i18n tooltips) */
export const PRESET_COLOR_NAMES: Record<string, string> = {
  '#FFFFFF': 'color.white',
  '#F8BBD0': 'color.lightPink',
  '#E1BEE7': 'color.lightPurple',
  '#D1C4E9': 'color.lavender',
  '#C5CAE9': 'color.periwinkle',
  '#BBDEFB': 'color.lightBlue',
  '#B2EBF2': 'color.lightCyan',
  '#B2DFDB': 'color.lightTeal',
  '#C8E6C9': 'color.lightGreen',
  '#F0F4C3': 'color.lightLime',
  '#FFF9C4': 'color.lightYellow',
  '#FFECB3': 'color.lightAmber',
  '#FFE0B2': 'color.lightOrange',
  '#FFCCBC': 'color.lightRed',
  '#D7CCC8': 'color.lightBrown',
  '#CFD8DC': 'color.lightBlueGrey',
  '#E0E0E0': 'color.lightGrey',
  '#B0BEC5': 'color.blueGrey',
};

/** Default / reset color key */
export const DEFAULT_COLOR = '#FFFFFF';

/** Edge stroke color presets (darker / more saturated, suitable for lines). */
export const EDGE_PRESET_COLORS = [
  '#555555', '#E53935', '#1E88E5', '#43A047', '#FB8C00',
  '#8E24AA', '#00ACC1', '#6D4C41', '#546E7A', '#FFB300',
  '#3949AB', '#C62828', '#2E7D32', '#F4511E', '#5E35B1',
];

/** Edge color name map (used for i18n tooltips) */
export const EDGE_COLOR_NAMES: Record<string, string> = {
  '#555555': 'color.darkGrey',
  '#E53935': 'color.red',
  '#1E88E5': 'color.blue',
  '#43A047': 'color.green',
  '#FB8C00': 'color.orange',
  '#8E24AA': 'color.purple',
  '#00ACC1': 'color.cyan',
  '#6D4C41': 'color.brown',
  '#546E7A': 'color.blueGrey',
  '#FFB300': 'color.amber',
  '#3949AB': 'color.darkBlue',
  '#C62828': 'color.darkRed',
  '#2E7D32': 'color.darkGreen',
  '#F4511E': 'color.darkOrange',
  '#5E35B1': 'color.darkPurple',
};

export const EDGE_DEFAULT_COLOR = '#555555';

/** Decide text color (black or white) based on background luminance. */
export function contrastColor(background: string, backdrop = '#fff'): string {
  const color = colord(background);
  const base = colord(backdrop).toRgb();
  const { r, g, b, a } = color.isValid() ? color.toRgb() : base;
  const linear = (channel: number, under: number) => {
    const c = (channel * a + under * (1 - a)) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(r, base.r) + 0.7152 * linear(g, base.g) + 0.0722 * linear(b, base.b);
  return luminance > 0.179 ? '#000000' : '#FFFFFF';
}
