import { mount } from './index.js'
export * from './index.js'

const target = document.currentScript?.getAttribute('data-target')
if (target) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mount(target), { once: true })
  } else mount(target)
}
