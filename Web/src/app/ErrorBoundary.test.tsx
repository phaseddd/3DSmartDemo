import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new Error('p0-shell-boom')
}

async function flush(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0))
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders children when no error', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    root.render(
      createElement(ErrorBoundary, null, createElement('span', { 'data-testid': 'ok' }, 'ok')),
    )
    await flush()
    expect(host.textContent).toContain('ok')
    root.unmount()
    await flush()
  })

  it('catches child render errors and shows message', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    root.render(createElement(ErrorBoundary, null, createElement(Boom)))
    await flush()
    expect(host.textContent).toContain('p0-shell-boom')
    expect(host.textContent).toMatch(/Application error|error/i)
    spy.mockRestore()
    root.unmount()
    await flush()
  })
})
