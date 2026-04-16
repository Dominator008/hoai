import '@testing-library/jest-dom'
import { vi } from 'vitest'

// Mock ResizeObserver which is not available in jsdom
globalThis.ResizeObserver = vi.fn().mockImplementation(() => ({
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
}))
