import { describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ImagePreview } from './index';

type TestRenderer = {
	root: { findByType: (type: string) => { props: Record<string, unknown> } };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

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
		createImgproxyUrl: jest.fn((url: string) => `proxy:${url}`)
	}),
	{ virtual: true }
);

describe('ImagePreview', () => {
	it('requests bounded 1600x1600 fit imgproxy options without enlarging', () => {
		const { createImgproxyUrl } = jest.requireMock('@mezon/utils') as { createImgproxyUrl: jest.Mock };
		createImgproxyUrl.mockClear();
		const imageUrl = 'https://cdn.mezon.ai/1/embed-large.png';

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<ImagePreview imageUrl={imageUrl} onClose={jest.fn()} />);
		});

		expect(createImgproxyUrl).toHaveBeenCalledWith(imageUrl, {
			width: 1600,
			height: 1600,
			resizeType: 'fit',
			enlarge: false
		});
		expect(renderer.root.findByType('img').props.src).toBe(`proxy:${imageUrl}`);
		renderer.unmount();
	});
});
