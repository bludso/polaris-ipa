const { app } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')
const assert = require('assert')

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-account-smoke-'))

app.whenReady().then(() => {
  try {
    app.setPath('userData', temp)
    const accounts = require('./src/main/accounts')
    const settings = require('./src/main/settings')
    const library = require('./src/main/library')

    assert.equal(accounts.status().hasAccounts, false)
    const created = accounts.register('Test Listener', 'first-pass')
    assert.equal(created.name, 'Test Listener')
    assert.equal(created.handle, '@testlistener')
    assert.equal(accounts.current().id, created.id)
    assert.equal(settings.get().profile.name, 'Test Listener')

    library.set({ liked: [{ id: 'account-only' }], playlists: [], history: [], recentSearches: [] })
    accounts.logout()
    assert.equal(accounts.current(), null)
    assert.equal(library.get().liked.length, 0)
    assert.throws(() => accounts.login('Test Listener', 'wrong-pass'), /Wrong password/)
    assert.equal(accounts.login('Test Listener', 'first-pass').id, created.id)
    assert.equal(library.get().liked[0].id, 'account-only')

    const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const updated = accounts.update({ name: 'Renamed Listener', handle: '@renamed', avatar: pixel, banner: pixel })
    assert.equal(updated.name, 'Renamed Listener')
    assert.equal(updated.avatar, pixel)
    assert.equal(settings.get().profile.handle, '@renamed')
    assert.throws(() => accounts.update({ avatar: 'https://example.com/image.png' }), /Avatar must/)

    assert.throws(() => accounts.changePassword('wrong', 'second-pass'), /Current password/)
    accounts.changePassword('first-pass', 'second-pass')
    accounts.logout()
    assert.throws(() => accounts.login('Renamed Listener', 'first-pass'), /Wrong password/)
    assert.equal(accounts.login('Renamed Listener', 'second-pass').name, 'Renamed Listener')

    const stored = fs.readFileSync(path.join(temp, 'polaris-accounts.json'), 'utf8')
    assert.equal(stored.includes('first-pass'), false)
    assert.equal(stored.includes('second-pass'), false)
    assert.equal(stored.includes('scrypt'), false)
    console.log('ACCOUNT SMOKE PASS: hash, login, isolation, profile images, password change')
    app.exit(0)
  } catch (err) {
    console.error('ACCOUNT SMOKE FAIL:', err.stack)
    app.exit(1)
  } finally {
    setTimeout(() => fs.rmSync(temp, { recursive: true, force: true }), 100)
  }
})
