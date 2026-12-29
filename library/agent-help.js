// "Or let your agent do it". One prompt, filled in for the page it is on.
// Only fixed text, the creator's handle and the game's ID are ever copied.
import { publishPrompt } from './agent-guide.js'

const words = {
  new: ['Build a game with your agent', 'It makes the game with you, tests it, publishes it here and gives you the link.'],
  existing: ['Or let your agent do it', 'It tests the game on your computer, publishes it here and gives you the link.'],
  update: ['Or let your agent do it', 'It tests your new version, publishes it at the same link and tells you when it’s live.'],
}
export function agentHelp({ goal = 'existing', handle, project, heading, button } = {}) {
  const el = (tag, text, className = '') => Object.assign(document.createElement(tag), { textContent: text, className })
  const [title, promise] = words[goal]
  const prompt = publishPrompt({ goal, handle, project })
  const copy = el('button', button || (goal === 'update' ? 'Copy prompt to update this game' : goal === 'new' ? 'Copy prompt to build a game' : 'Copy prompt to publish a game'), 'primary')
  copy.type = 'button'
  const status = el('p', '', 'fine')
  status.setAttribute('role', 'status')
  const more = el('details'), text = el('textarea')
  Object.assign(text, { readOnly: true, rows: 8, value: prompt })
  text.setAttribute('aria-label', 'Prompt for your agent')
  more.append(el('summary', 'Read the prompt'), text)
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      status.textContent = 'Copied. Paste it into your agent. When it shows you a sign-in link and code, check the code and choose Allow access.'
    } catch {
      more.open = true
      text.focus()
      text.select()
      status.textContent = 'Copying is blocked here. Copy the selected text instead.'
    }
  }
  const panel = el('section', '', 'panel agent-help')
  panel.append(el('h3', heading || title), el('p', promise),
    el('p', 'Works with Claude Code, Codex, Cursor and other agents that can use your computer.', 'fine'), copy, status, more)
  return panel
}
