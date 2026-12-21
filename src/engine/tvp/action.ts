/** Native Window and Layer receive the same ordered pointer arguments.
 * Touch is a Web extension and keeps its existing optional fields. */
export const pointerActions = [
  ['onClick', 'x,y'],
  ['onDoubleClick', 'x,y'],
  ['onMouseDown', 'x,y,button,shift'],
  ['onMouseUp', 'x,y,button,shift'],
  ['onMouseMove', 'x,y,shift'],
  ['onMouseEnter', ''],
  ['onMouseLeave', ''],
  ['onMouseWheel', 'shift,delta,x,y'],
  ['onTouchDown', 'x,y,cx,cy,id'],
  ['onTouchMove', 'x,y,cx,cy,id'],
  ['onTouchUp', 'x,y,cx,cy,id'],
] as const

/** Mirror TVP_ACTION_INVOKE_BEGIN. An omitted argument is different from
 * a supplied void. Validate the receiver first, then the count, before
 * resolving an action getter or starting any default input processing. */
export function actionMethod(kind: 'Window' | 'Layer' | 'Video', name: string, fields: string, after?: string) {
  const keys = fields ? fields.split(',') : []
  const minimum = name === 'onFocus' ? 1 : name.startsWith('onTouch') ? 0 : keys.length
  const operation = kind === 'Video' ? 'Video.window' : kind + '.state'
  const lookup = minimum && kind !== 'Video'
    ? `args.count<${minimum}?"${kind}.missingArguments":"${operation}"`
    : JSON.stringify(operation)
  const receiver = kind === 'Window' ? `global.__host(${lookup},this);`
    : kind === 'Layer' ? `var owner=global.__host(${lookup},this).actionOwner;`
    : `var owner=global.__host(${lookup},this);
       if(owner===null)return;
       if(args.count<${minimum})global.__host("Video.missingArguments");`
  // 2.32 checks for one onFocus argument but reads two fields. Leave the
  // optional direction void on a manual single-argument call.
  // Old kernels still enter through a script argument array. Suppress
  // getter dispatch when copying a property object into an event field.
  const declarations = minimum ? 'var ' + keys.map((key, index) =>
    key + '=' + (index < minimum ? `&args[${index}]` : `args.count>${index}?(&args[${index}]):void`)).join(',') + ';' : ''
  const members = keys.map(key => ',' + JSON.stringify(key) + ',' + key).join('')
  const action = `global.__host("${kind === 'Layer' ? 'Layer' : 'Window'}.action",${kind === 'Window' ? 'this' : 'owner'},
    global.__host("TVP.record","type","${name}","target",this${members}))`
  // Preserve the original Layer across user code. Its action may move
  // focus, rebind a method or invalidate the Layer before returning.
  const dispatch = after ? `var id=global.__host("Layer.identity",this);
    var answer=${action};
    if(isvalid this){${after}}
    return answer;` : `return ${action};`
  return `function ${name}(${minimum ? 'args*' : fields}){${receiver}${declarations}${dispatch}}`
}
