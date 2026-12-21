import { vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import GPTHome from '../components/GPTHome'
import defaultSettings from '../utils/DefaultState'
import * as GPTHomeAPI from '../utils/GPTHomeAPI'
import { directChatDataset, translationModel } from '../utils/ModelCatalog'
import { OllamaDirectGenerateStream } from '../utils/OllamaGenerate'
import { OllamaDirectChatStream, OllamaChatStreamWithToolSupport } from '../utils/OllamaChat'
import '../__mocks__/intersectObserverMock'

vi.mock('../utils/GPTHomeAPI', () => ({
  fetchAndRegisterOllamaModels: vi.fn().mockResolvedValue(['llama3:latest']),
  fetchAndRegisterOllamaEmbeddingModels: vi.fn().mockResolvedValue([]),
  fetchDatasetDetails: vi.fn().mockResolvedValue({ documents_language: 'english' }),
  fetchDocuments: vi.fn().mockResolvedValue({ dataset_type: 'papers', documents: [] }),
  fetchSections: vi.fn().mockResolvedValue({ sections: [] }),
  addDemoLibraryRequest: vi.fn().mockResolvedValue({}),
  fetchContext: vi.fn().mockResolvedValue({ relevance_score: 0, context: '', sources: [] }),
  saveAnswer: vi.fn().mockResolvedValue({ relevance_score: 0, hallucination_index_by_ml: 0 }),
}))

vi.mock('../utils/OllamaGenerate', () => ({
  OllamaDirectGenerateStream: vi.fn(),
  OllamaDirectGenerateNoStream: vi.fn(),
}))

vi.mock('../utils/OllamaChat', () => ({
  OllamaDirectChatStream: vi.fn().mockResolvedValue({ content: '', answerReceived: false }),
  OllamaChatStreamWithToolSupport: vi.fn(),
}))

vi.mock('react-pdf', () => ({
  Document: ({ children, onLoadSuccess }) => {
    onLoadSuccess?.({ numPages: 3 })
    return <div data-testid="pdf-document">{children}</div>
  },
  Page: ({ pageNumber }) => <div data-testid="pdf-page">{pageNumber}</div>,
  pdfjs: { GlobalWorkerOptions: {} },
}))

const default_frontend_settings = {
  llm_provider: 'ollama',
  embedding_provider: 'local',
  'show_no_context_switch': true,
  'azure_login': false, 
  'django_login': false,
  'restriction_without_login': false,
  'disable_chat_without_login': false,
}

describe('GPTHome', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    GPTHomeAPI.fetchAndRegisterOllamaModels.mockResolvedValue(['llama3:latest'])
    GPTHomeAPI.fetchAndRegisterOllamaEmbeddingModels.mockResolvedValue([])
    GPTHomeAPI.fetchDatasetDetails.mockResolvedValue({ documents_language: 'english' })
    GPTHomeAPI.fetchDocuments.mockResolvedValue({ dataset_type: 'papers', documents: [] })
    GPTHomeAPI.fetchSections.mockResolvedValue({ sections: [] })
    GPTHomeAPI.addDemoLibraryRequest.mockResolvedValue({})
    GPTHomeAPI.fetchContext.mockResolvedValue({ relevance_score: 0, context: '', sources: [] })
    GPTHomeAPI.saveAnswer.mockResolvedValue({ relevance_score: 0, hallucination_index_by_ml: 0 })
    OllamaDirectChatStream.mockReset().mockResolvedValue({ content: '', answerReceived: false })
    OllamaChatStreamWithToolSupport.mockReset()
    OllamaDirectGenerateStream.mockImplementation(async (_model, question, _prompt, _tools, _response, _temperature, _topK, _topP, setAnswer) => {
      setAnswer(`Answer to ${question}`)
      return true
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const renderGPTHome = (overrides = {}, frontendOverrides = {}, callbacks = {}) => {
    const currentSettings = {
      ...defaultSettings,
      ...overrides,
    }

    const frontendSettings = {
      ...default_frontend_settings,
      ...frontendOverrides,
    }

    return render(
      <GPTHome
        currentSettings={currentSettings}
        settingsCallback={callbacks.settingsCallback || vi.fn()}
        openSettings={callbacks.openSettings || vi.fn()}
        frontendSettings={frontendSettings}
        user={{ user_email: '', otherRoles: [] }}
      />
    )
  }

  it('renders "Ask a Question" section', () => {
    renderGPTHome()
    const element = screen.getByText(/Ask a question about a paper or a topic from your publication library. We will try to answer it using the GPT models./i)
    expect(element).toBeInTheDocument()
  })

  it('refreshes the saved catalog even when the selected served ID is already present', async () => {
    const models = ['gpt-6-luna', 'openai:gpt-custom']
    GPTHomeAPI.fetchAndRegisterOllamaModels.mockResolvedValue(models)
    const settingsCallback = vi.fn()
    const settings = { ...defaultSettings, llm_provider: 'vllm', llms: ['gpt-6-luna'], selectedLlm: 'gpt-6-luna' }
    render(<GPTHome
      currentSettings={settings}
      frontendSettings={{...default_frontend_settings, embedding_provider: 'openai', llm_provider: 'vllm'}}
      settingsCallback={settingsCallback}
      user={{user_email: '', otherRoles: []}}
    />)
    await waitFor(() => expect(settingsCallback).toHaveBeenCalledWith(expect.any(Function)))
    expect(settingsCallback.mock.calls[0][0](settings)).toMatchObject({
      llms: models, selectedLlm: 'gpt-6-luna',
    })
  })

  it.each(['openai', 'vllm'])('routes document answers through the configured %s provider', async (provider) => {
    GPTHomeAPI.fetchContext.mockResolvedValue({context: 'The lighthouse is violet', relevance_score: 90, sources: []})
    renderGPTHome({selectedLlm: 'Qwen/Test-Model', LLM_server_API_specs: provider})
    const input = screen.getByPlaceholderText(/Type your question here/i)
    fireEvent.change(input, {target: {value: 'What color is the lighthouse?'}})
    fireEvent.keyUp(input, {key: 'Enter', keyCode: 13})
    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalled())
    expect(OllamaDirectGenerateStream).toHaveBeenCalledWith(
      'Qwen/Test-Model', 'What color is the lighthouse?', expect.stringContaining('violet'),
      false, '', expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Function), null
    )
  })

  it.each(['openai', 'vllm'])('merges independently discovered embeddings without changing %s generation', async provider => {
    const models = ['Qwen/Test-Model']
    const discoveredModels = [...models, 'Qwen/Other-Model']
    GPTHomeAPI.fetchAndRegisterOllamaModels.mockResolvedValue(discoveredModels)
    GPTHomeAPI.fetchAndRegisterOllamaEmbeddingModels.mockResolvedValue(['nomic-embed-text:latest', 'custom-embedding'])
    const settings = { ...defaultSettings, llm_provider: provider, llms: models, selectedLlm: models[0] }
    const settingsCallback = vi.fn()
    render(<GPTHome
      currentSettings={settings}
      frontendSettings={{ ...default_frontend_settings, llm_provider: provider }}
      settingsCallback={settingsCallback}
      user={null}
    />)
    await waitFor(() => expect(settingsCallback).toHaveBeenCalledTimes(2))
    const updates = settingsCallback.mock.calls.map(([update]) => update)
    for (const order of [updates, [...updates].reverse()]) {
      const updated = order.reduce((current, update) => update(current), { ...settings, temperature: 0.8 })
      expect(updated).toMatchObject({
        llm_provider: provider, llms: discoveredModels, selectedLlm: models[0], temperature: 0.8,
        selectedEmbeddingModel: defaultSettings.selectedEmbeddingModel,
        embedding_models: [...defaultSettings.embedding_models, 'custom-embedding'],
      })
    }
  })

  it('does not clear remote generation models when Ollama embedding discovery fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    GPTHomeAPI.fetchAndRegisterOllamaModels.mockResolvedValue(['Qwen/Test-Model'])
    GPTHomeAPI.fetchAndRegisterOllamaEmbeddingModels.mockRejectedValue(new Error('Ollama unavailable'))
    const settingsCallback = vi.fn()
    render(<GPTHome
      currentSettings={{
        ...defaultSettings, llm_provider: 'vllm', llms: ['Qwen/Test-Model'], selectedLlm: 'Qwen/Test-Model',
      }}
      frontendSettings={{ ...default_frontend_settings, llm_provider: 'vllm' }}
      settingsCallback={settingsCallback}
      user={null}
    />)
    await waitFor(() => expect(warn).toHaveBeenCalledWith('Unable to discover Ollama embedding models:', expect.any(Error)))
    expect(settingsCallback).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send question' })).toBeEnabled()
  })

  it('shows endpoint errors without saving an unsuccessful answer', async () => {
    OllamaDirectGenerateStream.mockRejectedValue(new Error('Model generation failed'))
    renderGPTHome({selectedLlm: 'Qwen/Test-Model', LLM_server_API_specs: 'openai'})
    const input = screen.getByPlaceholderText(/Type your question here/i)
    fireEvent.change(input, {target: {value: 'A question'}})
    fireEvent.keyUp(input, {key: 'Enter', keyCode: 13})
    expect(await screen.findByRole('alert')).toHaveTextContent('Model generation failed')
    expect(GPTHomeAPI.saveAnswer).not.toHaveBeenCalled()
  })

  it.each([
    { priorTurn: false, withTools: false }, { priorTurn: true, withTools: false },
    { priorTurn: false, withTools: true }, { priorTurn: true, withTools: true },
  ])('retries failed partial direct-chat turns without corrupting history (prior=$priorTurn, tools=$withTools)', async ({ priorTurn, withTools }) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const chat = withTools ? OllamaChatStreamWithToolSupport : OllamaDirectChatStream
    chat.mockImplementation(async (body, setAnswer) => {
      const content = `Answer to ${JSON.parse(body).messages.at(-1).content}`
      setAnswer(content)
      return { content, answerReceived: true }
    })
    const tool = { name: 'lookup', inputSchema: { properties: {} } }
    renderGPTHome({
      answerWithoutContext: true, selectedLlm: 'gpt-oss:20b', llms: ['gpt-oss:20b'],
      ...(withTools ? { MCPTools: [tool], MCP_tools: [tool], MCPClient: {} } : {}),
    })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    const send = screen.getByRole('button', { name: 'Send question' })
    const ask = question => {
      fireEvent.change(input, { target: { value: question } })
      fireEvent.click(send)
    }
    if (priorTurn) {
      ask('Earlier question')
      await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(send).toBeEnabled())
    }
    chat.mockImplementationOnce(async (...args) => {
      args[1]('Failed partial answer')
      args[withTools ? 6 : 2]?.('Failed partial reasoning')
      throw new Error('Stream interrupted')
    })
    ask('Retry this question')
    expect(await screen.findByRole('alert')).toHaveTextContent('Stream interrupted')
    expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(priorTurn ? 1 : 0)
    expect(send).toBeDisabled()
    fireEvent.change(input, { target: { value: 'Do not queue another turn' } })
    fireEvent.keyUp(input, { key: 'Enter', keyCode: 13 })
    expect(chat).toHaveBeenCalledTimes(priorTurn ? 2 : 1)

    fireEvent.click(screen.getByRole('button', { name: 'Retry answer' }))
    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(priorTurn ? 2 : 1))
    expect(GPTHomeAPI.saveAnswer).toHaveBeenLastCalledWith(expect.objectContaining({
      question_text: 'Retry this question', answer_text: 'Answer to Retry this question',
    }), expect.anything())
    await waitFor(() => expect(send).toBeEnabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Failed partial answer')).not.toBeInTheDocument()
    expect(screen.queryByText('Failed partial reasoning')).not.toBeInTheDocument()
    ask('Following question')
    await waitFor(() => expect(chat).toHaveBeenCalledTimes(priorTurn ? 4 : 3))
    expect(JSON.parse(chat.mock.lastCall[0]).messages).toEqual([
      ...(priorTurn ? [
        { role: 'user', content: 'Earlier question', images: [] },
        { role: 'assistant', content: 'Answer to Earlier question' },
      ] : []),
      { role: 'user', content: 'Retry this question', images: [] },
      { role: 'assistant', content: 'Answer to Retry this question' },
      { role: 'user', content: 'Following question', images: [] },
    ])
  })

  it('offers recovery when a direct-chat request completes without an answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderGPTHome({ answerWithoutContext: true })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    fireEvent.change(input, { target: { value: 'A question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Model returned no answer')
    expect(screen.getByRole('button', { name: 'Retry answer' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Start a new Chat' })).toBeEnabled()
    expect(GPTHomeAPI.saveAnswer).not.toHaveBeenCalled()
  })

  it('can reset a failed first direct-chat turn and start a fresh conversation', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    OllamaDirectChatStream.mockImplementationOnce(async (_body, setAnswer) => {
      setAnswer('Failed partial answer')
      throw new Error('Stream interrupted')
    }).mockImplementation(async (_body, setAnswer) => {
      setAnswer('Fresh answer')
      return { content: 'Fresh answer', answerReceived: true }
    })
    renderGPTHome({ answerWithoutContext: true })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    const send = screen.getByRole('button', { name: 'Send question' })
    fireEvent.change(input, { target: { value: 'Failed question' } })
    fireEvent.click(send)
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Start a new Chat' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Failed question')).not.toBeInTheDocument()
    expect(send).toBeEnabled()
    fireEvent.change(input, { target: { value: 'Fresh question' } })
    fireEvent.click(send)
    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(1))
    expect(JSON.parse(OllamaDirectChatStream.mock.lastCall[0])).toMatchObject({
      new_conversation: true, messages: [{ role: 'user', content: 'Fresh question', images: [] }],
    })
    expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledWith(expect.objectContaining({
      question_text: 'Fresh question', answer_text: 'Fresh answer',
    }), expect.anything())
  })

  it('renders current library controls', () => {
    renderGPTHome()
    expect(screen.getByText(/Current library/i)).toBeInTheDocument()
  })

  it.each([
    ['GPT model', 'llms'],
    ['Current library', 'datasets'],
  ])('%s gear opens Settings on the %s panel', (label, panel) => {
    const settingsCallback = vi.fn()
    const openSettings = vi.fn()
    renderGPTHome({}, {}, { settingsCallback, openSettings })
    settingsCallback.mockClear()

    // each gear follows its label and dropdown
    const gear = screen.getByText(label).nextElementSibling.nextElementSibling
    fireEvent.click(gear)

    expect(settingsCallback).toHaveBeenCalledWith(expect.objectContaining({ selectedPanel: panel }))
    expect(openSettings).toHaveBeenCalledTimes(1)
  })

  it('renders question input with default placeholder', () => {
    renderGPTHome()
    expect(screen.getByPlaceholderText(/Type your question here/i)).toBeInTheDocument()
  })

  it.each([false, true])('blocks submission with an empty catalog until discovery recovers (direct chat=%s)', async directChat => {
    const view = renderGPTHome({ llms: [], selectedLlm: '', answerWithoutContext: directChat })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    const send = screen.getByRole('button', { name: 'Send question' })
    expect(send).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('No generation model is available')
    fireEvent.change(input, { target: { value: 'A question' } })
    fireEvent.keyUp(input, { key: 'Enter', keyCode: 13 })
    fireEvent.click(send)
    expect(GPTHomeAPI.fetchContext).not.toHaveBeenCalled()
    expect(OllamaDirectGenerateStream).not.toHaveBeenCalled()
    expect(OllamaDirectChatStream).not.toHaveBeenCalled()

    view.rerender(<GPTHome
      currentSettings={{
        ...defaultSettings, llms: ['Qwen/Test-Model'], selectedLlm: 'Qwen/Test-Model',
        answerWithoutContext: directChat,
      }}
      frontendSettings={default_frontend_settings}
      settingsCallback={vi.fn()}
      user={{ user_email: '', otherRoles: [] }}
    />)
    expect(send).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(send)
    if (directChat) {
      await waitFor(() => expect(OllamaDirectChatStream).toHaveBeenCalled())
      expect(JSON.parse(OllamaDirectChatStream.mock.calls[0][0]).model).toBe('Qwen/Test-Model')
    } else {
      await waitFor(() => expect(OllamaDirectGenerateStream).toHaveBeenCalled())
      expect(OllamaDirectGenerateStream.mock.calls.every(call => call[0] === 'Qwen/Test-Model')).toBe(true)
    }
  })

  it('shows login prompt in question area when chat requires login', () => {
    renderGPTHome(
      { loggedin: false },
      { disable_chat_without_login: true }
    )

    expect(screen.getByText(/Login to chat/i)).toBeInTheDocument()
    expect(screen.queryByPlaceholderText(/Type your question here/i)).not.toBeInTheDocument()
  })

  it('shows library login message when there are no documents and user is not logged in', () => {
    renderGPTHome({ loggedin: false })
    expect(screen.getByText(/Login to view document library/i)).toBeInTheDocument()
  })

  it.each([
    [true, 0, 42, '0%'],
    [false, 31, 0, '0%'],
    [true, 31, 42, '31%'],
    [false, 31, 42, '42%'],
  ])('shows the selected hallucination metric (equation=%s)', async (mode, equation, ml, expected) => {
    GPTHomeAPI.saveAnswer.mockResolvedValue({
      relevance_score: 78,
      hallucination_index_by_equation: equation,
      hallucination_index_by_ml: ml,
    })
    renderGPTHome({
      selectedLlm: 'llama3:latest',
      relevance_score_cutoff: { ...defaultSettings.relevance_score_cutoff, HI_by_equation: mode },
    })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    fireEvent.change(input, { target: { value: 'A question' } })
    fireEvent.keyUp(input, { key: 'Enter', keyCode: 13 })

    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledWith(
      expect.objectContaining({ HI_by_equation: mode }), expect.anything()
    ))
    await waitFor(() => expect(screen.getByText('Hallucination')).toHaveTextContent(expected))
  })

  it('answers an empty context and keeps later paper and video references aligned', async () => {
    GPTHomeAPI.fetchContext
      .mockResolvedValueOnce({ context: '', relevance_score: 64, semantic_score: 0, keyword_score: 0, rerank_score: 0, sources: [] })
      .mockResolvedValueOnce({
        context: 'Paper context', relevance_score: 80, semantic_score: 80, keyword_score: 0, rerank_score: 0,
        sources: [{ document: 'Paper title', page: 2, start: '', stop: '', context: 'Paper context', color_code: 'green' }],
      })
      .mockResolvedValueOnce({
        context: 'Video context', relevance_score: 75, semantic_score: 75, keyword_score: 0, rerank_score: 0,
        sources: [{ document: 'Video title', page: '', start: '00:01:00', stop: '00:02:00', context: 'Video context', color_code: 'green' }],
      })
    renderGPTHome({ selectedLlm: 'llama3:latest' })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    const ask = (question) => {
      fireEvent.change(input, { target: { value: question } })
      fireEvent.keyUp(input, { key: 'Enter', keyCode: 13 })
    }

    ask('First question')
    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Answer to First question')).toBeInTheDocument()
    expect(screen.getByText('64%')).toBeInTheDocument()
    expect(OllamaDirectGenerateStream).toHaveBeenCalledWith(
      'llama3:latest', 'First question', defaultSettings.system_prompt + 'None',
      false, '', defaultSettings.temperature, defaultSettings.top_k, defaultSettings.top_p, expect.any(Function), null
    )

    ask('Second question')
    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Page 2 of "Paper title"')).toBeInTheDocument()

    ask('Third question')
    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledTimes(3))
    expect(await screen.findByText('00:01:00 to 00:02:00 of "Video title"')).toBeInTheDocument()
    expect(screen.getByText('Page 2 of "Paper title"')).toBeInTheDocument()
  })

  it('generates and saves a library answer using the OpenAI default', async () => {
    GPTHomeAPI.fetchAndRegisterOllamaModels.mockResolvedValue(['gpt-6-luna'])
    renderGPTHome({ selectedLlm: 'gpt-6-luna' })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    fireEvent.change(input, { target: { value: 'OpenAI question' } })
    fireEvent.keyUp(input, { key: 'Enter', keyCode: 13 })

    await waitFor(() => expect(GPTHomeAPI.saveAnswer).toHaveBeenCalledWith(
      expect.objectContaining({ model_type: 'gpt-6-luna', answer_text: 'Answer to OpenAI question' }),
      expect.anything(),
    ))
    expect(await screen.findByText('Answer to OpenAI question')).toBeInTheDocument()
    expect(OllamaDirectGenerateStream.mock.calls.every(call => call[0] === 'gpt-6-luna')).toBe(true)
  })

  it('shows generation errors without saving them as answers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    GPTHomeAPI.fetchAndRegisterOllamaModels.mockResolvedValue(['gpt-6-luna'])
    OllamaDirectGenerateStream.mockRejectedValue(new Error('Configure OPENAI_API_KEY'))
    renderGPTHome({ selectedLlm: 'gpt-6-luna' })
    const input = screen.getByPlaceholderText(/Type your question here/i)
    fireEvent.change(input, { target: { value: 'Failing question' } })
    fireEvent.keyUp(input, { key: 'Enter', keyCode: 13 })

    expect(await screen.findByRole('alert')).toHaveTextContent('Configure OPENAI_API_KEY')
    expect(GPTHomeAPI.saveAnswer).not.toHaveBeenCalled()
    console.error.mockRestore()
  })

  it('loads desktop models through Electron instead of fetching Ollama from the renderer', async () => {
    const { fetchAndRegisterOllamaModels } = await vi.importActual('../utils/GPTHomeAPI')
    const electronAPI = window.electronAPI
    const fetch = globalThis.fetch
    window.electronAPI = {isDesktop: true, getOllamaStatus: vi.fn()}
    globalThis.fetch = vi.fn().mockResolvedValue({ok: true, json: async () => ({
      models: [{name: 'Qwen/Test-Model', size: 0, quantization_level: 'unknown', direct_chat_dataset: 'safe_direct_chat'}],
      provider: 'vllm', supports_pull: false,
    })})
    try {
      expect(await fetchAndRegisterOllamaModels(null)).toEqual(['Qwen/Test-Model'])
      expect(window.electronAPI.getOllamaStatus).not.toHaveBeenCalled()
      expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/get_ollama_models/'), expect.objectContaining({method: 'POST'}))
      expect(directChatDataset('Qwen/Test-Model')).toBe('safe_direct_chat')
      expect(translationModel('Qwen/Test-Model')).toBe('Qwen/Test-Model')
    } finally { window.electronAPI = electronAPI; globalThis.fetch = fetch }
  })

  it('does not fall back to another server when configured model discovery fails', async () => {
    const { fetchAndRegisterOllamaModels } = await vi.importActual('../utils/GPTHomeAPI')
    const fetch = globalThis.fetch
    globalThis.fetch = vi.fn().mockResolvedValue({ok: false})
    try {
      expect(await fetchAndRegisterOllamaModels(null)).toEqual([])
      expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    } finally { globalThis.fetch = fetch }
  })
})
