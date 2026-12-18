import {test} from 'node:test'
import assert from 'node:assert/strict'
import {matchesLaunch} from '../plugin/session-gate.cjs'
const owner = {pid: 202, session: 'a'.repeat(48)}
const real = {worker: 203, owner: 202, session: owner.session}
test('a running worker and a ticket from this exact desktop permit activation', () => {
  assert.equal(matchesLaunch(real, owner, owner.pid, pid => pid === 203), true)
})
test('previous session, another profile, missing ticket or dead worker cannot turn on the sidebar', () => {
  for (const t of [undefined, {...real, session:'b'.repeat(48)}, {...real, owner:27}, {...real, worker:0}])
    assert.equal(matchesLaunch(t, owner, owner.pid, () => true), false)
  assert.equal(matchesLaunch(real, owner, 204, () => true), false)
  assert.equal(matchesLaunch(real, owner, owner.pid, () => false), false)
  assert.equal(matchesLaunch(real, owner, owner.pid, () => {throw Error('gone')}), false)
})
