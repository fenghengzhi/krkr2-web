import type { FontSpec } from '../ports/graphics.ts'
import type { ScriptRecord } from '../script/runtime.ts'
/** Japanese Windows default from 2.32stable TVPConstructDefaultFont.
 * The initial negative height is public; later Font.height writes use abs. */
export const DEFAULT_LAYER_FONT_FACE = 'ＭＳ Ｐゴシック'
export const DEFAULT_LAYER_FONT_HEIGHT = -12
/** Only the single-character monochrome pass can use a scaled height.
 * Public text and ordinary antialiased glyphs retain the 256 px limit. */
export function rasterHeightLimit(text: string, spec?: FontSpec, antialiased?: boolean): number {
  const scale = spec?.rasterScale
  return text.length === 1 && antialiased === false && (scale === 4 || scale === 8)
    ? 256 * scale : 256
}

/** Include the public signed height; a real setter can normalize -12 to 12. */
export function fontSignature(data: ScriptRecord): string {
  const value = data.entries
  return JSON.stringify([typeof value.face === 'string' ? value.face : DEFAULT_LAYER_FONT_FACE, Number(value.height), Number(value.angle), !!value.bold,
    !!value.italic, !!value.underline, !!value.strikeout, !!value.faceIsFileName])
}
/** Preserve the reference's operation order before converting to pixel integers. */
export function fontGeometry(angle: number, ascent: number) {
  const radians = angle * (Math.PI / 1800),
    perpendicular = radians + Math.PI / 2,
    cos = Math.cos(radians),
    sin = Math.sin(radians)
  return {
    ascentX: Math.trunc(-Math.cos(perpendicular) * ascent) || 0,
    ascentY: Math.trunc(Math.sin(perpendicular) * ascent) || 0,
    advance(width: number) {
      return {
        x: angle === 2700 ? 0 : Math.trunc(cos * width) || 0,
        y: angle === 0 ? 0 : angle === 2700 ? width : Math.trunc(-sin * width) || 0,
      }
    },
  }
}
/** LayerBitmapImpl returns real-valued projections of the measured integer
 * text size. Draw positions have separate pixel rounding and axis shortcuts. */
export function fontEscapement(method: string, angle: number, width: number, height: number): number {
  const radians = angle * (Math.PI / 1800)
  switch (method) {
    case 'getEscWidthX': return Math.cos(radians) * width
    case 'getEscWidthY': return Math.sin(radians) * (width === 0 ? 0 : -width)
    case 'getEscHeightX': return Math.sin(radians) * height
    case 'getEscHeightY': return Math.cos(radians) * height
    default: throw new Error('Unknown Font projection')
  }
}
export function fontSpec(data: ScriptRecord): FontSpec {
  const value = data.entries,
    height = Number(value.height),
    angle = Number(value.angle)
  if (
    !Number.isFinite(height) ||
    Math.abs(height) < 1 ||
    Math.abs(height) > 256 ||
    !Number.isFinite(angle) ||
    typeof value.face !== 'string'
  )
    throw new Error('Invalid font description')
  return {
    height: Math.abs(height),
    mappingHeight: height,
    angle: ((angle % 3600) + 3600) % 3600,
    face: value.face,
    bold: !!value.bold,
    italic: !!value.italic,
    underline: !!value.underline,
    strikeout: !!value.strikeout,
    faceIsFileName: !!value.faceIsFileName,
  }
}
