import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  fallbackTitle?: string
}

type State = {
  hasError: boolean
  message: string
}

/**
 * Empty-shell error boundary for P0. Production UI panels come later.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: unknown): State {
    const message = error instanceof Error ? error.message : String(error)
    return { hasError: true, message }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep console visible for local debugging; no remote telemetry in P0.
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, message: '' })
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: '2rem',
            background: 'var(--color-bg-base, #0b0f14)',
            color: 'var(--color-text-primary, #e8eef6)',
            fontFamily: 'var(--font-sans, system-ui, sans-serif)',
          }}
        >
          <div
            style={{
              maxWidth: 480,
              width: '100%',
              padding: '1.5rem',
              borderRadius: 12,
              border: '1px solid var(--color-border, #2a3544)',
              background: 'var(--color-bg-panel, #121820)',
              boxShadow: 'var(--shadow-panel, 0 8px 24px rgba(0,0,0,.35))',
            }}
          >
            <h1 style={{ margin: '0 0 0.75rem', fontSize: '1.25rem' }}>
              {this.props.fallbackTitle ?? 'Application error'}
            </h1>
            <p style={{ margin: '0 0 1rem', color: 'var(--color-text-secondary, #9aabc0)' }}>
              {this.state.message || 'An unexpected error occurred.'}
            </p>
            <button type="button" onClick={this.handleRetry}>
              Retry
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
