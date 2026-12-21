import type { ScriptClass, ScriptValue } from '../script/runtime.ts'
import { systemDisplayProperties } from '../system/display.ts'

// The native class owns all method conversions and mutable properties.
export const systemClass = String.raw`
var System=global.__host("System.class");
__host("System.bindCompact",System.doCompact incontextof System);
`

export const systemReadonlyProperties = [
  'exePath',
  'exeName',
  'dataPath',
  'personalPath',
  'appDataPath',
  'versionString',
  'versionInformation',
  'platformName',
  'osName',
  ...systemDisplayProperties,
] as const

export function systemClassValue(args: ScriptValue[]): ScriptClass {
  if (args.length) throw new Error('System does not accept script delegates')
  return {
    type: 'class',
    namespace: 'System',
    id: 0,
    className: 'System',
    properties: systemReadonlyProperties.map((name) => ({
      name,
      writable: false,
      static: true,
      boolean: false,
    })),
  }
}
