// SPDX-License-Identifier: MIT
// Draw from the next power of two and discard unused indices. Three-way
// listening trials give each alternative exactly the same chance to lead.
export function trialOrder(choices, random = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
  const order = [...choices]
  for (let i = order.length - 1; i > 0; i--) {
    const mask = 0xffffffff >>> Math.clz32(i)
    let other
    do other = (random() & mask) >>> 0
    while (other > i)
    ;[order[i], order[other]] = [order[other], order[i]]
  }
  return order
}

export function listening($, player, edit) {
  const box = $('trial'),
    players = $('players'),
    votes = $('votes'),
    table = $('trialTable')
  function clear() {
    box.hidden = true
    for (const node of [players, votes, table]) node.replaceChildren()
  }
  function button(parent, label, action) {
    const item = document.createElement('button')
    item.textContent = label
    item.onclick = () => action(item)
    parent.append(item)
  }
  function show({ choices, sampleRate, original }) {
    player.stop()
    clear()
    box.hidden = false
    const order = trialOrder(choices)
    const label = (i) => String.fromCharCode(65 + i)
    const listen = (text, audio) =>
      button(players, text, (node) => {
        if (node.getAttribute('aria-pressed') === 'true') player.stop()
        else player.preview(audio, sampleRate, node)
      })
    if (original) listen('Reference', original)
    for (const [i, item] of order.entries()) listen('Play ' + label(i), item.audio)
    $('trialNote').textContent = original ? 'Which sounds closest to the reference?' : 'Which do you prefer?'
    function reveal(chosen) {
      votes.replaceChildren()
      $('trialNote').textContent = chosen < 0 ? 'No preference.' : 'You chose ' + label(chosen) + '.'
      for (const [i, item] of order.entries()) {
        const row = document.createElement('div'),
          text = document.createElement('span')
        const labelText = label(i) + ' · ' + item.label
        text.textContent =
          labelText +
          (item.patch ? ' · ' + (item.bytes / 1024).toFixed(1) + ' KiB · ' + item.error.toFixed(3) : '')
        row.append(text)
        if (item.patch && edit) button(row, 'Edit ' + label(i), () => edit(item.patch))
        table.append(row)
      }
      if (order[0].patch) {
        const p = document.createElement('p')
        p.textContent =
          'The last number measures spectral distance to the input. Lower means closer on that measure. Use your ears to choose.'
        table.append(p)
      }
      button(votes, 'Shuffle again', () => show({ choices, sampleRate, original }))
    }
    for (const i of order.keys()) button(votes, label(i), () => reveal(i))
    button(votes, 'Tie', () => reveal(-1))
    box.scrollIntoView({ block: 'nearest' })
  }
  return { clear, show }
}
