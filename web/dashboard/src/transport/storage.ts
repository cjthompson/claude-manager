import type { Connection } from './connection'
import type { DashboardLayout } from '../store/layout'

/**
 * StorageAdapter abstracts layout persistence so the v0 daemon WebSocket
 * implementation and a future v1 Wails Go binding can be swapped in without
 * touching the rest of the UI.
 */
export interface StorageAdapter {
  saveLayout(layout: DashboardLayout): Promise<void>
  loadLayout(): Promise<DashboardLayout | null>
  saveWidgetState?(states: Record<string, unknown>): Promise<void>
  loadWidgetState?(): Promise<Record<string, unknown> | null>
}

/**
 * DaemonStorageAdapter implements StorageAdapter over an existing Connection.
 *
 * - saveLayout: fire-and-forget send of save_layout command.
 * - loadLayout: sends load_layout and resolves when the layout_result response
 *   arrives. The caller must register the returned onResponse handler so that
 *   the adapter can receive daemon responses.
 */
export class DaemonStorageAdapter implements StorageAdapter {
  private readonly conn: Connection
  private pendingLoad: ((layout: DashboardLayout | null) => void) | null = null

  constructor(conn: Connection) {
    this.conn = conn
  }

  /**
   * Call this from the connection's onResponse handler to forward layout_result
   * messages into the adapter.
   */
  handleResponse(response: { type: string; layout?: unknown }): void {
    if (response.type === 'layout_result' && this.pendingLoad) {
      const resolve = this.pendingLoad
      this.pendingLoad = null
      resolve(response.layout != null ? (response.layout as DashboardLayout) : null)
    }
  }

  saveLayout(layout: DashboardLayout): Promise<void> {
    this.conn.send({ type: 'save_layout', layout })
    return Promise.resolve()
  }

  loadLayout(): Promise<DashboardLayout | null> {
    return new Promise<DashboardLayout | null>((resolve) => {
      this.pendingLoad = resolve
      this.conn.send({ type: 'load_layout' })
    })
  }
}
