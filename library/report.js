// Shared by the game details and creator profiles. Anyone can report a public
// game. The report carries no account, and the server stores none.
const reasons = [['broken', 'It doesn’t work'], ['harmful', 'Harmful or misleading'], ['rights', 'It uses my work without permission'],
  ['other', 'Something else']]
const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

export function reportForm({ id, title }) {
  const reason = make('select', { required: true })
  reason.add(new Option('Choose a reason', ''))
  for (const [value, label] of reasons) reason.add(new Option(label, value))
  const details = make('textarea', { rows: 3, maxLength: 1000 })
  const send = make('button', { className: 'pill glass primary', textContent: 'Send report' })
  const status = make('p', { className: 'fine' })
  status.setAttribute('role', 'status')
  const form = make('form', { className: 'report' }, make('label', { textContent: 'What’s wrong with ' + title + '?' }, reason),
    make('label', { textContent: 'Details (optional)' }, details),
    make('p', { className: 'fine', textContent: 'OpenVR reads this. Leave out personal information. No account is needed.' }), send)
  form.onsubmit = async event => {
    event.preventDefault()
    if (send.disabled) return
    send.disabled = true
    status.textContent = 'Sending…'
    try {
      const response = await fetch('/api/report', { method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: id, reason: reason.value, details: details.value }) })
      const result = await response.json().catch(() => null)
      if (!response.ok) throw Error(result?.error || 'Your report could not be sent. Try again later.')
      form.replaceChildren(status)
      status.textContent = 'Report sent. Thank you.'
    } catch (error) {
      status.textContent = error instanceof TypeError ? 'Could not reach OpenVR. Check your connection and try again.' : error.message
      send.disabled = false
    }
  }
  form.append(status)
  return form
}
