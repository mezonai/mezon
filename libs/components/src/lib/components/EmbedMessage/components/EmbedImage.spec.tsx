import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { IMAGE_PREVIEW_PROXY_OPTIONS } from '../../ImagePreview';
import { EmbedImage } from './EmbedImage';

type TestRenderer = {
	root: { findByType: (type: string) => { props: Record<string, unknown> } };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let modalFactory: (() => ReactElement) | undefined;
const mockShowModal = jest.fn();
const mockCloseModal = jest.fn();

jest.mock('react-modal-hook', () => ({
	useModal: (factory: () => ReactElement) => {
		modalFactory = factory;
		return [mockShowModal, mockCloseModal];
	}
}));

jest.mock(
	'@mezon/core',
	() => ({
		useEscapeKeyClose: jest.fn(),
		useOnClickOutside: jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: jest.fn((url: string, options?: Record<string, unknown>) => `proxy:${url}:${JSON.stringify(options ?? {})}`)
	}),
	{ virtual: true }
);

beforeEach(() => {
	modalFactory = undefined;
	mockShowModal.mockClear();
	mockCloseModal.mockClear();
});

describe('EmbedImage', () => {
	it('uses the same original-size imgproxy URL in the embedded message and the opened ImagePreview', () => {
		expect(IMAGE_PREVIEW_PROXY_OPTIONS).toEqual({
			width: 0,
			height: 0,
			resizeType: 'force'
		});
		const { createImgproxyUrl } = jest.requireMock('@mezon/utils') as { createImgproxyUrl: jest.Mock };
		createImgproxyUrl.mockClear();
		const imageUrl = 'https://cdn.mezon.ai/1/embed-large.png';

		let embedRenderer!: TestRenderer;
		act(() => {
			embedRenderer = create(<EmbedImage url={imageUrl} width={2000} height={1200} />);
		});

		const embedImg = embedRenderer.root.findByType('img');
		expect(createImgproxyUrl).toHaveBeenCalledWith(imageUrl, IMAGE_PREVIEW_PROXY_OPTIONS);

		act(() => {
			(embedImg.props.onClick as () => void)();
		});
		expect(mockShowModal).toHaveBeenCalledTimes(1);
		if (!modalFactory) {
			throw new Error('Expected modalFactory to be captured');
		}
		const renderModal = modalFactory;

		createImgproxyUrl.mockClear();
		let previewRenderer!: TestRenderer;
		act(() => {
			previewRenderer = create(renderModal());
		});

		const previewImg = previewRenderer.root.findByType('img');
		expect(createImgproxyUrl).toHaveBeenCalledWith(imageUrl, IMAGE_PREVIEW_PROXY_OPTIONS);
		expect(previewImg.props.src).toBe(embedImg.props.src);

		previewRenderer.unmount();
		embedRenderer.unmount();
	});
});
