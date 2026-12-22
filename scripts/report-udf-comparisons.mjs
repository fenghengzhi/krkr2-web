// Read only the seven comparisons authored in this job. Keep the
// test exit and the original images, commands and reports as separate evidence.
import { readFile } from 'node:fs/promises'

const env = process.env
if (env.GITHUB_ACTIONS !== 'true' || env.RUNNER_ENVIRONMENT !== 'github-hosted')
  throw new Error('Independent UDF comparison reports require a GitHub-hosted runner')

const images = ['session-201', 'vat-150', 'vat-150-external', 'vat-150-512', 'vat-201', 'strategy-4096-worm', 'strategy-4096-dvd']
for (const image of images) {
  const readers = image === 'session-201' ? ['udfinfo', 'linux', 'CCD', 'ETN2'] : ['udfinfo', 'linux', 'web', 'sheetless']
  if (image.startsWith('vat-')) readers.push('padded')
  let complete = false, observation
  try {
    const record = JSON.parse(await readFile('out/verification/udf-vat-reference/' + image + '/comparison.json', 'utf8'))
    if (record.commit !== env.GITHUB_SHA || record.run !== env.GITHUB_RUN_ID || record.attempt !== env.GITHUB_RUN_ATTEMPT)
      throw new Error('UDF report belongs to a different execution')
    const checks = Object.fromEntries(readers.map(key => [key, record[key + 'Complete'] === true]))
    complete = record.complete === true && record.errors.length === 0 && Object.values(checks).every(Boolean)
    observation = { checks, errors: record.errors.slice(0, 4).map(message => message.slice(0, 360)) }
  } catch (error) {
    complete = false
    observation = { unavailable: String(error).slice(0, 200) }
  }
  const line = JSON.stringify({ image, complete, ...observation }).replaceAll('%', '%25')
  console.log('::' + (complete ? 'notice' : 'error') + ' title=UDF ' + image + '::' + line)
  if (!complete) process.exitCode = 1
}
