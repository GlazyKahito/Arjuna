import type { StyleSpecification } from "maplibre-gl";

/** Greys chosen by hand for the default style, so that streets read clearly. Any other layer just loses its colour. */
const INK: Record<string, Record<string, string>> = {
  background: { "background-color": "#1a1a1a" },
  landuse_residential: { "fill-color": "#1d1d1d" },
  park: { "fill-color": "#202020" },
  landcover_wood: { "fill-color": "#222222" },
  water: { "fill-color": "#0e0f11" },
  waterway: { "line-color": "#0e0f11" },
  building: { "fill-color": "#252525", "fill-outline-color": "#2f2f2f" },
  highway_minor: { "line-color": "#2c2c2c" },
  highway_major_casing: { "line-color": "#3a3a3a" },
  highway_major_inner: { "line-color": "#333333" },
  highway_major_subtle: { "line-color": "#2a2a2a" },
  highway_motorway_casing: { "line-color": "#4a4a4a" },
  highway_motorway_inner: { "line-color": "#3d3d3d" },
  highway_motorway_subtle: { "line-color": "#333333" },
  highway_motorway_bridge_casing: { "line-color": "#4a4a4a" },
  highway_motorway_bridge_inner: { "line-color": "#3d3d3d" },
  railway: { "line-color": "#4a4a4a" },
  railway_dashline: { "line-color": "#1a1a1a" },
};

const mix = (r: number, g: number, b: number) => Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);

/** One colour as the grey of the same brightness. Anything that is not a colour is handed back as it was. */
export function greyOf(value: string): string {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
    const v = mix(parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4), 16));
    return `rgb(${v},${v},${v})`;
  }
  const [, rgb, numbers] = value.match(/^(rgb)a?\(([^)]+)\)$/i) ?? [];
  if (rgb) {
    const [r, g, b, a = "1"] = numbers.split(/[,\s/]+/).filter(Boolean);
    const v = mix(+r, +g, +b);
    return `rgba(${v},${v},${v},${a})`;
  }
  // Saturation is the second number.
  return value.replace(/^(hsla?\(\s*[\d.]+(?:deg)?[,\s]+)[\d.]+%/i, "$10%");
}

/** A grey turned round for the dark page: white becomes near black, black a mid grey. */
export function nightOf(value: string): string {
  const dark = (v: number) => Math.round(26 + (255 - v) * 0.3);
  const grey = greyOf(value);
  const rgb = grey.match(/^rgb(a?)\((\d+),(\d+),(\d+)(,[^)]*)?\)$/);
  if (rgb) { const v = dark(+rgb[2]); return `rgb${rgb[1]}(${v},${v},${v}${rgb[5] ?? ""})`; }
  return grey.replace(/^(hsla?\(\s*[\d.]+(?:deg)?[,\s]+0%[,\s]+)([\d.]+)%/i, (_, head: string, l: string) => `${head}${Math.round((dark((+l * 255) / 100) / 255) * 100)}%`);
}

const drain = (value: unknown): unknown =>
  typeof value === "string" ? nightOf(value) : Array.isArray(value) ? value.map(drain)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, drain(v)])) : value;

/** The base map in black and white, so that colour on the map only ever means crime. */
export function blackAndWhite(style: StyleSpecification): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const label = layer.type === "symbol" ? { "text-color": "#a8a8a8", "text-halo-color": "#121212", "text-halo-width": 1.4 } : {};
      return { ...layer, paint: { ...(drain(layer.paint ?? {}) as object), ...label, ...INK[layer.id] } } as typeof layer;
    }),
  };
}
