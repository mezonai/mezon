import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import LoginDeeplinkPage from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
	findAllByType: (type: string) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockLoginId: string | undefined = '123';

jest.mock('@mezon/assets', () => ({ mezonMarkOnDark: 'mark.png' }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router-dom', () => ({ useParams: () => ({ loginId: mockLoginId }) }), { virtual: true });

describe('LoginDeeplinkPage', () => {
	beforeEach(() => {
		mockLoginId = '123';
		Object.defineProperty(globalThis, 'window', {
			value: {
				location: {
					href: 'https://mezon.ai/login'
				}
			},
			configurable: true,
			writable: true
		});
	});

	it('keeps numeric loginId unchanged when opening app', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<LoginDeeplinkPage />);
		});

		const button = renderer.root.findAllByType('button')[0];
		act(() => {
			(button.props.onClick as () => void)();
		});

		expect(window.location.href).toBe('mezon.ai://login/123');
		renderer.unmount();
	});

	it('percent-encodes reserved characters in loginId when opening app', () => {
		mockLoginId = '1/../login/2?x#y';

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<LoginDeeplinkPage />);
		});

		const button = renderer.root.findAllByType('button')[0];
		act(() => {
			(button.props.onClick as () => void)();
		});

		expect(window.location.href).toBe('mezon.ai://login/1%2F..%2Flogin%2F2%3Fx%23y');
		renderer.unmount();
	});

	it('leaves window.location.href unchanged when loginId is undefined', () => {
		mockLoginId = undefined;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<LoginDeeplinkPage />);
		});

		const button = renderer.root.findAllByType('button')[0];
		act(() => {
			(button.props.onClick as () => void)();
		});

		expect(window.location.href).toBe('https://mezon.ai/login');
		renderer.unmount();
	});
});
