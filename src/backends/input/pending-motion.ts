import type { InputPacket } from '../../engine/ports/input.ts'

/** Only the browser queue knows that a mouse move follows the same primary
 * finger's touchMove. The Worker still receives two ordinary events. */
export interface PendingMotion {
  readonly surface?: object
  readonly packet?: InputPacket
  readonly pairedTouch?: number
  readonly settled?: (admitted: boolean) => void
}

/** Replace only unsent motion. A press, release, key, other Window or file
 * drop separates runs. Within a multi-touch run, keep the last sample for
 * each contact in observation order. Never remove the mouse half of a
 * sample whose touch half has already left the queue. */
export function supersedeMotion(queue: PendingMotion[], next: PendingMotion): void {
  const packet = next.packet
  if (!packet || next.pairedTouch !== undefined || next.settled) return
  if (packet.type === 'move' || packet.type === 'mouseKeyTick') {
    const last = queue.at(-1)
    if (last && last.surface === next.surface && last.packet?.type === packet.type &&
        last.pairedTouch === undefined && !last.settled) queue.pop()
    return
  }
  if (packet.type !== 'touchMove') return
  for (let i = queue.length - 1; i >= 0; i--) {
    const end = queue[i]!
    if (end.surface !== next.surface || end.settled) return
    const pair = end.pairedTouch !== undefined
    const start = pair ? queue[--i] : end
    if (!start || start.surface !== next.surface || start.settled || start.packet?.type !== 'touchMove' ||
        (pair && start.packet.id !== end.pairedTouch)) return
    if (start.packet.id === packet.id) {
      queue.splice(i, pair ? 2 : 1)
      return
    }
  }
}
