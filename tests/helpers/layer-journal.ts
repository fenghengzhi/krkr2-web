// Windows 2.32r2 logs these observations to krkr.console.log. Web runs
// both the file version and the synchronous logging-handler controls.
export const layerJournalIds = ['order-dump-tree', 'order-dump-subtree', 'transfer-deprecated']

export function layerObservation(id: string) {
  const method = id.startsWith('order-') ? 'layerOrderRun' : 'layerTransferRun'
  if (!layerJournalIds.includes(id)) return `${method}("${id}")`
  return `(function(){
    Debug.message("begin-layer:${id}");
    var result=${method}("${id}",true);
    Debug.message("end-layer:${id}");
    return result;
  })()`
}

export function layerJournal(bytes: Uint8Array, id: string, status: string) {
  const lines = new TextDecoder('utf-16le').decode(bytes).split(/\r?\n/)
    .map(line => line.replace(/^\d{2}:\d{2}:\d{2} /, ''))
  const start = 'begin-layer:' + id, end = 'end-layer:' + id
  const first = lines.indexOf(start), last = lines.indexOf(end)
  const messages = first >= 0 && last > first ? lines.slice(first + 1, last) : []
  if (!layerJournalIds.includes(id) || !messages.length || first !== lines.lastIndexOf(start) ||
      last !== lines.lastIndexOf(end)) return { messages, status, observed: undefined }
  // Keep all output within the markers. A missing address, an extra line
  // or different indentation must fail the original exact comparison.
  const warnings = id === 'transfer-deprecated'
  const pattern = warnings ? /^old:Layer\./ : / \(object 0x[\da-f]+\) \(native 0x[\da-f]+\)/i
  if (status !== (warnings ? 'done' : '1') || !messages.every(line => pattern.test(line)))
    return { messages, status, observed: undefined }
  const values = messages.map(line => line.replace(pattern, ''))
  return { messages, status, observed: warnings ? values.join(',') : status + '|' + values.join('|') }
}
