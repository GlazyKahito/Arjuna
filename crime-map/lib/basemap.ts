import type { StyleSpecification } from "maplibre-gl";

/** Greys chosen by hand for the default style, so that streets read clearly. Any other layer just loses its colour. */
const INK: Record<string, Record<string, string>> = {
  background: { "background-color": "#f0f0f0" },
  landuse_residential: { "fill-color": "#ebebeb" },
  park: { "fill-color": "#e2e2e2" },
  landcover_wood: { "fill-color": "#dedede" },
  water: { "fill-color": "#c9c9c9" },
  waterway: { "line-color": "#c9c9c9" },
  building: { "fill-color": "#e4e4e4", "fill-outline-color": "#d6d6d6" },
  highway_minor: { "line-color": "#ffffff" },
  highway_major_casing: { "line-color": "#b4b4b4" },
  highway_major_inner: { "line-color": "#ffffff" },
  highway_major_subtle: { "line-color": "#cfcfcf" },
  highway_motorway_casing: { "line-color": "#8c8c8c" },
  highway_motorway_inner: { "line-color": "#ffffff" },
  highway_motorway_subtle: { "line-color": "#bdbdbd" },
  highway_motorway_bridge_casing: { "line-color": "#8c8c8c" },
  highway_motorway_bridge_inner: { "line-color": "#ffffff" },
  railway: { "line-color": "#a3a3a3" },
  railway_dashline: { "line-color": "#f5f5f5" },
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

const drain = (value: unknown): unknown =>
  typeof value === "string" ? greyOf(value) : Array.isArray(value) ? value.map(drain)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, drain(v)])) : value;

/** The base map in black and white, so that colour on the map only ever means crime. */
export function blackAndWhite(style: StyleSpecification): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const label = layer.type === "symbol" ? { "text-color": "#3d3d3d", "text-halo-color": "#ffffff", "text-halo-width": 1.4 } : {};
      return { ...layer, paint: { ...(drain(layer.paint ?? {}) as object), ...label, ...INK[layer.id] } } as typeof layer;
    }),
  };
}
