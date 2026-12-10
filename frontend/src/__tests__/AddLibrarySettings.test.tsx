import { useState } from 'react'
import { vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import AddLibrarySettings from '../components/AddLibrarySettings'
import UploadMenu from '../components/UploadMenu'
import defaultSettings from '../utils/DefaultState'

vi.mock('../components/FlowUpload', () => ({
	default: () => <div>Advanced upload</div>,
}))

type UploadSettings = {
	libraryName?: string
	docs?: { title: string; file: File | null }[]
	languageOfDocs?: string
}

function UploadHarness() {
	const [settings, setSettings] = useState<UploadSettings>({})
	const [open, setOpen] = useState(true)
	return (
		<>
			<button onClick={() => setOpen(true)}>Open upload</button>
			{open && (
				<UploadMenu
					currentSettings={settings}
					settingsCallback={setSettings}
					closeUpload={() => setOpen(false)}
					openSettings={vi.fn()}
				/>
			)}
		</>
	)
}

const libraryNameInput = () => screen.getByPlaceholderText('Library Name')
const selectFile = (container: HTMLElement, file: File) => {
	const input = container.querySelector('input[type="file"]')
	if (!input) throw new Error('Upload file input not found')
	fireEvent.change(input, { target: { files: [file] } })
}
const reopenMenu = () => {
	fireEvent.click(screen.getByText('x'))
	fireEvent.click(screen.getByText('Open upload'))
}

describe('AddLibrarySettings draft state', () => {
	beforeEach(() => localStorage.clear())
	afterEach(() => {
		cleanup()
		vi.unstubAllGlobals()
	})

	it('retains edits and actual files through settings updates, tab changes, and reopening', () => {
		const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
		vi.stubGlobal('fetch', fetchMock)
		const { container } = render(<UploadHarness />)
		const file = new File(['document contents'], 'paper.pdf', { type: 'application/pdf' })
		fireEvent.change(libraryNameInput(), { target: { value: 'Initial name' } })
		selectFile(container, file)
		fireEvent.change(libraryNameInput(), { target: { value: 'Updated name' } })

		fireEvent.click(screen.getByText('Advanced'))
		fireEvent.click(screen.getByText('Simple'))
		reopenMenu()

		expect(libraryNameInput()).toHaveValue('Updated name')
		expect(screen.getByText('1 file selected')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Upload documents' }))
		expect(fetchMock).toHaveBeenCalledTimes(1)
		const body = fetchMock.mock.calls[0][1]?.body
		if (!(body instanceof FormData)) throw new Error('Upload request must contain FormData')
		expect(body.get('dataset_name')).toBe('Updated name')
		expect(body.get('paper_attachment')).toBe(file)
	})

	it('does not restore a deleted library name when the menu reopens', () => {
		render(<UploadHarness />)
		fireEvent.change(libraryNameInput(), { target: { value: 'Draft name' } })
		fireEvent.change(libraryNameInput(), { target: { value: '' } })
		reopenMenu()
		expect(libraryNameInput()).toHaveValue('')
		expect(localStorage.getItem('upUploadNodeState')).toBeNull()
	})

	it('posts the configured TEI model even when the saved upload selection is Ollama', () => {
		const fetchMock = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}))
		vi.stubGlobal('fetch', fetchMock)
		const file = new File(['synthetic document'], 'tei-paper.pdf', { type: 'application/pdf' })
		render(<AddLibrarySettings
			currentSettings={{
				...defaultSettings,
				configuredEmbeddingModel: 'nomic-ai/nomic-embed-text-v1',
				selectedEmbeddingModel: 'nomic-embed-text:latest',
				libraryName: 'TEI library',
				docs: [{ title: 'TEI paper', file }],
			}}
			settingsCallback={vi.fn()}
		/>)
		fireEvent.click(screen.getByRole('button', { name: 'Upload documents' }))
		expect(fetchMock).toHaveBeenCalledTimes(1)
		const body = fetchMock.mock.calls[0][1]?.body
		if (!(body instanceof FormData)) throw new Error('Upload request must contain FormData')
		expect(body.get('embedding_model')).toBe('nomic-ai/nomic-embed-text-v1')
	})

	it('clears the library name, files, native input, and stored draft permanently', () => {
		const { container } = render(<UploadHarness />)
		fireEvent.change(libraryNameInput(), { target: { value: 'Draft name' } })
		selectFile(container, new File(['document'], 'paper.pdf'))
		fireEvent.click(screen.getByRole('button', { name: 'Clear form' }))
		expect(container.querySelector('input[type="file"]')).toHaveValue('')
		reopenMenu()
		expect(libraryNameInput()).toHaveValue('')
		expect(screen.getByText('No files selected')).toBeInTheDocument()
		expect(screen.queryByRole('button', { name: 'Clear form' })).not.toBeInTheDocument()
		expect(localStorage.getItem('upUploadNodeState')).toBeNull()
	})

	it('restores saved text but not serialized file placeholders after a page reload', () => {
		localStorage.setItem('upUploadNodeState', JSON.stringify({
			libraryName: 'Saved name',
			docs: [{ title: 'paper', file: {} }],
			languageOfDocs: 'French',
		}))
		const settingsCallback = vi.fn()
		render(<AddLibrarySettings currentSettings={{}} settingsCallback={settingsCallback} />)
		expect(libraryNameInput()).toHaveValue('Saved name')
		expect(screen.getByText('No files selected')).toBeInTheDocument()
		expect(settingsCallback.mock.lastCall?.[0].languageOfDocs).toBe('French')
		expect(settingsCallback.mock.lastCall?.[0].docs.every((doc: { file: File | null }) => doc.file === null)).toBe(true)
	})

	it('prefers explicitly cleared session state over a stale stored name', () => {
		localStorage.setItem('upUploadNodeState', JSON.stringify({ libraryName: 'Stale name' }))
		render(<AddLibrarySettings currentSettings={{ libraryName: '' }} settingsCallback={vi.fn()} />)
		expect(libraryNameInput()).toHaveValue('')
		expect(localStorage.getItem('upUploadNodeState')).toBeNull()
	})
})
