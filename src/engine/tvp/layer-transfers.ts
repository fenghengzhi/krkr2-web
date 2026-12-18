// LayerIntf.cpp validates the target, count and source before converting
// coordinates. Keep argument conversion and logging on the calling TJS stack.
function transfer(method: string, count: number, source: number, body: string) {
  return `
  function ${method}(args*) {
    var dest=global.__host(args.count<${count}?"Layer.missingArguments":"Layer.identity",this);
    var src=global.__host("Layer.source",args[${source}]);
    ${body}
  }`
}
function deprecated(method: string, position: number) {
  return `if(args.count>=${position} && args[${position - 1}]!==void)
      global.__host("Layer.deprecatedAlpha","Layer.${method}","${position}");`
}

function rect(method: 'copyRect' | 'piledCopy' | 'pileRect' | 'blendRect' | 'operateRect') {
  const operation = method === 'operateRect'
  const action = method === 'copyRect' ? 'Layer.copy' : method === 'piledCopy' ? 'Layer.piledCopy' : 'Layer.operate'
  const mode = operation ? 'int(args[7]===void?128:args[7])' : method === 'pileRect' ? 2 : 1
  const opacity = operation ? 8 : 7
  return transfer(method, 7, 2, `var sx=int(args[3]),sy=int(args[4]),sw=int(args[5]),sh=int(args[6]);
    ${action === 'Layer.operate' ? `var mode=${mode};
    ${deprecated(method, opacity + 2)}
    global.__host("Layer.operate",dest,int(args[0]),int(args[1]),src,sx,sy,sw,sh,
      mode,int(args[${opacity}]===void?255:args[${opacity}]),${operation ? 0 : 1});` :
    `global.__host("${action}",dest,int(args[0]),int(args[1]),src,sx,sy,sw,sh);`}`)
}

function stretch(method: 'stretchCopy' | 'stretchPile' | 'stretchBlend' | 'operateStretch') {
  const copy = method === 'stretchCopy', operation = method === 'operateStretch'
  const mode = operation ? 'int(args[9]===void?128:args[9])' : method === 'stretchPile' ? 2 : 1
  const opacity = operation ? 10 : 9, filter = copy ? 9 : opacity + 1
  // The optional coefficient on the Web copy/operate methods is independent
  // of the obsolete holdAlpha argument on stretchPile and stretchBlend.
  const option = copy || operation ? `args[${filter + 1}]===void?-1:real(args[${filter + 1}])` : '-1'
  return transfer(method, 9, 4, `var dx=int(args[0]),dy=int(args[1]),dw=int(args[2]),dh=int(args[3]);
    var sx=int(args[5]),sy=int(args[6]),sw=int(args[7]),sh=int(args[8]);
    ${copy ? '' : `var mode=${mode},opacity=int(args[${opacity}]===void?255:args[${opacity}]);`}
    var sampler=int(args[${filter}]===void?0:args[${filter}]);
    ${copy || operation ? '' : deprecated(method, 12)}
    global.__host("${copy ? 'Layer.stretch' : 'Layer.stretchOperate'}",dest,dx,dy,dw,dh,src,sx,sy,sw,sh,
      sampler,${option}${copy ? '' : `,mode,opacity,${operation ? 0 : 1}`});`)
}

function affine(method: 'affineCopy' | 'affinePile' | 'affineBlend' | 'operateAffine') {
  const copy = method === 'affineCopy', operation = method === 'operateAffine'
  const mode = operation ? 'int(args[12]===void?128:args[12])' : method === 'affinePile' ? 2 : 1
  const opacity = operation ? 13 : 12, filter = copy ? 12 : opacity + 1
  return transfer(method, 12, 0, `var sx=int(args[1]),sy=int(args[2]),sw=int(args[3]),sh=int(args[4]);
    ${copy ? '' : `var opacity=int(args[${opacity}]===void?255:args[${opacity}]);`}
    var sampler=int(args[${filter}]===void?0:args[${filter}]);
    ${copy ? 'var clear=int(args[13]===void?0:args[13]);' :
      `${deprecated(method, operation ? 16 : 15)}
    var mode=${mode};`}
    global.__host("${copy ? 'Layer.affineCopy' : 'Layer.affine'}",dest,src,sx,sy,sw,sh,int(!!args[5]),
      real(args[6]),real(args[7]),real(args[8]),real(args[9]),real(args[10]),real(args[11]),
      sampler,${copy ? '0,255,clear,0' : `mode,opacity,0,${operation ? 0 : 1}`});`)
}

export const layerTransfers = [
  transfer('assignImages', 1, 0, 'global.__host("Layer.assignImages",dest,src);'),
  transfer('moveBefore', 1, 0, 'global.__host("Layer.move",dest,src,1);'),
  transfer('moveBehind', 1, 0, 'global.__host("Layer.move",dest,src,0);'),
  rect('copyRect'), rect('piledCopy'), rect('operateRect'), rect('pileRect'), rect('blendRect'),
  stretch('stretchCopy'), stretch('operateStretch'), stretch('stretchPile'), stretch('stretchBlend'),
  affine('affineCopy'), affine('operateAffine'), affine('affinePile'), affine('affineBlend'),
].join('\n')
