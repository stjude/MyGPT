import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import App from '../App'
import GPTHome from '../components/GPTHome'
import RelevanceScoreSettings from '../components/RelevanceScoresSettings'
import defaultSettings, { openAIEmbeddingModels } from '../utils/DefaultState'

vi.mock('@azure/msal-browser', () => ({ PublicClientApplication: class {} }))
vi.mock('../components/GPTHome', () => ({ default: vi.fn(() => null) }))
vi.mock('../components/TopNav', () => ({ default: () => null }))
vi.mock('../components/Settings', () => ({ default: () => null }))
vi.mock('../components/UploadMenu', () => ({ default: () => null }))
vi.mock('../components/ChatHistory', () => ({ default: () => null }))
vi.mock('../components/Disclaimer', () => ({ default: () => null }))
vi.mock('../components/FAQ', () => ({ default: () => null }))
vi.mock('../components/Footer', () => ({ default: () => null }))
vi.mock('better-react-mathjax', () => ({
  MathJaxContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  MathJax: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const latestProps = () => vi.mocked(GPTHome).mock.calls.at(-1)![0]

describe('App settings callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const renderApp = async (llmProvider: string, embeddingModel = '', embeddingProvider = 'local') => {
    const resolvedEmbeddingProvider = embeddingModel ? 'openai-compatible' : embeddingProvider
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url.includes('frontend_settings')
        ? { settings: {
          embedding_provider: resolvedEmbeddingProvider, restriction_without_login: true,
          embedding_model: embeddingModel, llm_provider: llmProvider,
        } }
        : url.includes('get_embedding_model_details')
          ? { embedding_model: {
            best_distance_q: 0.2, worst_distance_q: 1.7,
            best_distance_ac: 0.12, worst_distance_ac: 1.42,
          } }
          : [],
    })))
    render(<App />)
    await waitFor(() => expect(latestProps().currentSettings.embedding_provider).toBe(resolvedEmbeddingProvider))
    await waitFor(() => expect(latestProps().currentSettings.llm_provider).toBe(llmProvider))
    await waitFor(() => expect(latestProps().currentSettings.fetchDatasets).toBe(false))
  }

  it.each([
    ['vllm', 'openai', ''],
    ['openai', 'openai', ''],
    ['vllm', 'local', ''],
    ['openai', 'local', 'nomic-ai/nomic-embed-text-v1'],
  ])('uses %s generation independently of %s embedding configuration', async (llmProvider, embeddingProvider, embeddingModel) => {
    await renderApp(llmProvider, embeddingModel, embeddingProvider)
    const embeddings = latestProps().currentSettings.embedding_models
    const selectedEmbedding = latestProps().currentSettings.selectedEmbeddingModel
    expect(embeddings).toEqual(embeddingModel ? [embeddingModel] : embeddingProvider === 'openai' ? openAIEmbeddingModels : defaultSettings.embedding_models)
    expect(selectedEmbedding).toBe(embeddingModel || (embeddingProvider === 'openai' ? 'text-embedding-3-small' : defaultSettings.selectedEmbeddingModel))
    const models = ['gpt-6-luna', 'openai:gpt-custom', 'openai/gpt-oss-20b']
    act(() => latestProps().settingsCallback({
      ...latestProps().currentSettings,
      llm_provider: '',
      embedding_provider: 'local',
      llms: models,
      selectedLlm: 'openai:gpt-custom',
    }))
    expect(latestProps().currentSettings).toMatchObject({
      llm_provider: llmProvider, LLM_server_API_specs: llmProvider,
      llms: models, selectedLlm: 'openai:gpt-custom',
      embedding_models: embeddings, selectedEmbeddingModel: selectedEmbedding,
      embedding_provider: embeddingModel ? 'openai-compatible' : embeddingProvider,
    })
  })

  it('keeps TEI authoritative when child components submit stale embedding settings', async () => {
    const model = 'nomic-ai/nomic-embed-text-v1'
    await renderApp('ollama', model)
    expect(latestProps().currentSettings).toMatchObject({
      configuredEmbeddingModel: model, selectedEmbeddingModel: model, embedding_models: [model],
    })
    act(() => latestProps().settingsCallback({
      ...latestProps().currentSettings,
      configuredEmbeddingModel: '',
      embedding_models: ['nomic-embed-text:latest'],
      selectedEmbeddingModel: 'nomic-embed-text:latest',
    }))
    expect(latestProps().currentSettings).toMatchObject({
      configuredEmbeddingModel: model, selectedEmbeddingModel: model, embedding_models: [model],
    })
  })

  it.each(['ollama', 'openai', 'vllm'])('keeps a failed catalog refresh empty through App until %s discovery recovers', async provider => {
    await renderApp(provider)
    const model = 'Qwen/Test-Model'
    act(() => latestProps().settingsCallback({
      ...latestProps().currentSettings, llms: [model], selectedLlm: model,
    }))
    expect(latestProps().currentSettings.selectedLlm).toBe(model)

    act(() => latestProps().settingsCallback({
      ...latestProps().currentSettings, llms: [], selectedLlm: '',
    }))
    expect(latestProps().currentSettings).toMatchObject({
      llm_provider: provider, llms: [], selectedLlm: '', defaultLlm: '',
    })
    act(() => latestProps().settingsCallback(settings => ({ ...settings, temperature: 0.7 })))
    expect(latestProps().currentSettings).toMatchObject({ llms: [], selectedLlm: '', defaultLlm: '' })

    act(() => latestProps().settingsCallback({
      ...latestProps().currentSettings, llms: [model], selectedLlm: model,
    }))
    expect(latestProps().currentSettings).toMatchObject({
      llm_provider: provider, llms: [model], selectedLlm: model,
    })
  })

  it.each(['ollama', 'openai-responses'])('resolves batched functional updates against current state in %s mode', async provider => {
    await renderApp(provider)
    const { settingsCallback, currentSettings } = latestProps()
    const increment = (settings: typeof defaultSettings) => ({
      ...settings,
      maximum_chunks_count: settings.maximum_chunks_count + 1,
      restriction_without_login: false,
      selectedLlm: provider === 'openai-responses' ? 'llama3:latest' : 'gpt-6-luna',
    })

    act(() => {
      settingsCallback(increment)
      settingsCallback(increment)
    })

    expect(latestProps().currentSettings).toMatchObject({
      maximum_chunks_count: currentSettings.maximum_chunks_count + 2,
      restriction_without_login: true,
      selectedLlm: currentSettings.defaultLlm,
      llm_provider: provider,
    })

    const replacement = { ...latestProps().currentSettings, restriction_without_login: false }
    act(() => settingsCallback(replacement))
    expect(latestProps().currentSettings.restriction_without_login).toBe(true)
    expect(replacement.restriction_without_login).toBe(false)
  })

  describe.each(['ollama', 'openai-responses'])('%s relevance resets', provider => {
    it.each([
      [0, 'use_default_qrs'],
      [1, 'use_default_ars'],
      [2, 'use_default_hi'],
    ] as const)('handles Reset button %i', async (index, flag) => {
      await renderApp(provider)
      act(() => latestProps().settingsCallback({
        ...latestProps().currentSettings,
        [flag]: false,
      }))
      const { currentSettings, settingsCallback } = latestProps()
      render(<RelevanceScoreSettings
        currentSettings={currentSettings}
        settingsCallback={settingsCallback}
        selectedDataset="None"
      />)
      await waitFor(() => expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('get_embedding_model_details'), expect.any(Object),
      ))

      fireEvent.click(screen.getAllByRole('button', { name: 'Reset' })[index])

      expect(latestProps().currentSettings[flag]).toBe(true)
      expect(latestProps().currentSettings.llm_provider).toBe(provider)
      expect(latestProps().currentSettings.restriction_without_login).toBe(true)
    })
  })
})
