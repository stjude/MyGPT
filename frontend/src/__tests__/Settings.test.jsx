import { vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Settings from '../components/Settings'
import { DeveloperAPISettings } from '../components/DeveloperAPISettings'
import Footer from '../components/Footer'
import defaultSettings from '../utils/DefaultState'
import { applyRuntimeConfig, getRuntimeConfig } from '../utils/runtimeConfig'

vi.mock('../components/LLMSettings', () => ({
  default: () => <div data-testid='llm-settings'>LLM Settings</div>
}))
vi.mock('../components/EmbeddingSettings', () => ({
  default: () => <div data-testid='embedding-settings'>Embedding Settings</div>
}))
vi.mock('../components/RelevanceScoresSettings', () => ({
  default: () => <div data-testid='relevance-settings'>Relevance Settings</div>
}))
vi.mock('../components/MCPClient', () => ({
  default: () => <div data-testid='mcp-client'>MCP Client</div>
}))

describe('Settings', () => {
  const baseProps = {
    closeSettings: vi.fn(),
    defaultSettings,
    currentSettings: defaultSettings,
    settingsCallback: vi.fn(),
    djangoLogin: false,
    user: { user_email: 'abc@xyz.com', otherRoles: [] }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})

    global.fetch = vi.fn((url) => {
      const urlStr = typeof url === 'string' ? url : (url && url.url ? url.url : String(url))

      if (urlStr.includes('get_datasets')) {
        return Promise.resolve({
          json: () => Promise.resolve([])
        })
      }

      if (urlStr.includes('api/get_ollama_models/')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ provider: 'ollama', models: [] })
        })
      }

      if (urlStr.includes('add_ollama_models')) {
        return Promise.resolve({
          json: () => Promise.resolve({ added: true })
        })
      }

      return Promise.resolve({ json: () => Promise.resolve({}) })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders Settings header', () => {
    render(<Settings {...baseProps} />)
    expect(screen.getByText('Settings')).toBeInTheDocument()
  })

  it('keeps the OpenAI default when no Ollama models are installed', async () => {
    const settingsCallback = vi.fn()
    render(<Settings {...baseProps} currentSettings={{ ...defaultSettings, llm_provider: 'openai-responses', llms: ['gpt-6-luna'], selectedLlm: 'gpt-6-luna' }} settingsCallback={settingsCallback} />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/tags'))).toBe(false)
  })

  it.each([
    ['openai', 'openai'], ['vllm', 'openai'], ['openai', 'local'], ['vllm', 'local'],
  ])('replaces stale IDs using %s discovery with %s embeddings', async (provider, embeddingProvider) => {
    const fetch = global.fetch.getMockImplementation()
    global.fetch.mockImplementation((url) => String(url).includes('api/get_ollama_models/')
      ? Promise.resolve({ok: true, json: async () => ({
          provider,
          models: [{name: 'openai/gpt-oss-20b', quantization_level: 'unknown'}],
        })})
      : fetch(url))
    const settingsCallback = vi.fn()
    render(<Settings {...baseProps} currentSettings={{
      ...defaultSettings, embedding_provider: embeddingProvider, llm_provider: provider,
      llms: ['gpt-oss:20b'], selectedLlm: 'gpt-oss:20b',
    }} settingsCallback={settingsCallback} />)

    await waitFor(() => expect(settingsCallback).toHaveBeenCalledWith(expect.objectContaining({
      llms: ['openai/gpt-oss-20b'], selectedLlm: 'openai/gpt-oss-20b',
    })))
    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/get_ollama_models/'), {method: 'POST'})
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/tags'))).toBe(false)
  })

  it('does not offer stale or invented model IDs when discovery fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetch = global.fetch.getMockImplementation()
    global.fetch.mockImplementation((url) => String(url).includes('api/get_ollama_models/')
      ? Promise.resolve({ok: false})
      : fetch(url))
    const settingsCallback = vi.fn()
    render(<Settings {...baseProps} settingsCallback={settingsCallback} />)
    await waitFor(() => expect(settingsCallback).toHaveBeenCalledWith(expect.objectContaining({
      llms: [], selectedLlm: '',
    })))
  })

  it('renders expected panel tabs', () => {
    const { container } = render(<Settings {...baseProps} />)

    const datasetsPanels = container.querySelectorAll('div[data-panel="datasets"]')
    const chatSettingsPanels = container.querySelectorAll('div[data-panel="chatsettings"]')
    const llmsPanels = container.querySelectorAll('div[data-panel="llms"]')

    expect(datasetsPanels.length).toBeGreaterThan(0)
    expect(chatSettingsPanels.length).toBeGreaterThan(0)
    expect(llmsPanels.length).toBeGreaterThan(0)
    expect(screen.queryByText('Prompt and LLM parameters')).not.toBeInTheDocument()
    expect(screen.queryByText('Embedding Models')).not.toBeInTheDocument()
    expect(screen.queryByText('Relevance score parameters')).not.toBeInTheDocument()
  })

  it.each([true, false])('checks vLLM without falling back to Ollama (available=%s)', async available => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    global.fetch.mockImplementation(url => Promise.resolve(String(url).includes('frontend_settings')
      ? {ok: true, json: async () => ({settings: {llm_provider: 'vllm', embedding_provider: 'local'}})}
      : {ok: available, json: async () => ({models: [{name: 'openai/gpt-oss-20b'}]})}))
    render(<Footer frontendSettings={{}} onDisclaimerClick={vi.fn()} onFAQClick={vi.fn()} />)
    await screen.findByText(available ? 'vLLM: Online' : 'vLLM: Offline')
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/tags'))).toBe(false)
    warn.mockRestore()
  })

  it('uses the hosted status endpoint for resolved OpenAI Responses mode', async () => {
    global.fetch.mockImplementation(url => Promise.resolve(String(url).includes('frontend_settings')
      ? {ok: true, json: async () => ({settings: {llm_provider: 'openai-responses', embedding_provider: 'local'}})}
      : {ok: true}))
    render(<Footer frontendSettings={{}} onDisclaimerClick={vi.fn()} onFAQClick={vi.fn()} />)
    await screen.findByText('OpenAI: Online')
    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/openai_status/'), {method: 'GET'})
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('get_ollama_models'))).toBe(false)
  })

  it('shows Add New Library button when openUpload is provided', () => {
    render(<Settings {...baseProps} openUpload={vi.fn()} />)
    expect(screen.getAllByRole('button', { name: /Add New Library/i }).length).toBeGreaterThan(0)
  })

  it('shows the API-provided reranker in the visible dataset details', async () => {
    global.fetch.mockResolvedValue({
      json: () => Promise.resolve([{
        dataset_name: 'Test_library',
        embedding_model: 'nomic-embed-text:latest',
        use_bm25: true,
        reranker: 'gte-multilingual-reranker',
      }])
    })
    render(
      <Settings
        {...baseProps}
        currentSettings={{ ...defaultSettings, selectedPanel: 'datasets', llm_provider: 'openai-responses' }}
      />
    )

    const library = await screen.findByRole('listitem')
    fireEvent.click(within(library).getAllByRole('button')[0])
    expect(within(library).getByText('Reranker:').parentElement)
      .toHaveTextContent('Reranker: gte-multilingual-reranker')
  })

  it('triggers close and upload open on Add New Library click', () => {
    const closeSettings = vi.fn()
    const openUpload = vi.fn()

    render(
      <Settings
        {...baseProps}
        closeSettings={closeSettings}
        openUpload={openUpload}
      />
    )

    const addButtons = screen.getAllByRole('button', { name: /Add New Library/i })
    const visibleButton = addButtons.find((button) => !button.closest('div[style="display: none;"]')) || addButtons[0]
    fireEvent.click(visibleButton)

    expect(closeSettings).toHaveBeenCalledTimes(1)
    expect(openUpload).toHaveBeenCalledTimes(1)
  })

  it('links to HTTP(S) backend docs but never renders non-HTTP links', () => {
    const original = getRuntimeConfig()
    try {
      applyRuntimeConfig({ ...original, backendUrl: 'https://example.org/backend' })
      const { unmount } = render(<DeveloperAPISettings currentSettings={defaultSettings} settingsCallback={vi.fn()} />)
      expect(screen.getByRole('link', { name: /Swagger UI/i })).toHaveAttribute('href', 'https://example.org/backend/api/docs/')
      expect(screen.getByRole('link', { name: /OpenAPI JSON/i })).toHaveAttribute('href', 'https://example.org/backend/api/schema/')
      unmount()

      applyRuntimeConfig({ ...original, backendUrl: 'javascript:alert(1)' })
      render(<DeveloperAPISettings currentSettings={defaultSettings} settingsCallback={vi.fn()} />)
      expect(screen.queryByRole('link', { name: /Swagger UI/i })).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /OpenAPI JSON/i })).not.toBeInTheDocument()
    } finally {
      applyRuntimeConfig(original)
    }
  })
})