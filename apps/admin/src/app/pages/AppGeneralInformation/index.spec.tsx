import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { StrictMode, type ReactElement } from 'react';
import { storeCreatedAppToken } from '../../utils/appTokenBridge';
import GeneralInformation from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: Array<TestInstance | string>;
	findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
	update: (element: ReactElement) => void;
};

type TestRenderer = {
	toJSON: () => unknown;
	root: TestInstance;
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockAppId = 'app-a';
let mockAppDetail: Record<string, unknown> = {};
let mockEditResults: Array<{ token?: string }> = [];
const mockDispatch = jest.fn(() => {
	const next = mockEditResults.shift() ?? {};
	return { unwrap: () => Promise.resolve(next) };
});

jest.mock('@mezon/components', () => ({ ModalSaveChanges: () => null }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		editApplication: (args: unknown) => args,
		selectAppDetail: (state: { appDetail: unknown }) => state.appDetail,
		uploadAppLogoAdmin: (args: unknown) => args,
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ getProfileFileUrl: jest.fn(), uploadImageToMinIO: jest.fn() }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons24: { mzImageAdd: 'image-add' } }), { virtual: true });
jest.mock('@mezon/utils', () => ({ createImgproxyUrl: (url: string) => url, isHttpOrHttpsUrl: () => true }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: () => mockAppDetail }));
jest.mock('react-router-dom', () => ({ useParams: () => ({ applicationId: mockAppId }) }));
jest.mock('../applications/DeleteAppPopup', () => () => null);

let localStore: Map<string, string>;

function makeAppDetail(id: string) {
	return {
		id,
		appname: `name-${id}`,
		app_url: 'https://example.com',
		about: '',
		applogo: undefined,
		creator_id: 'creator',
		role: 0,
		is_shadow: false,
		token: undefined
	};
}

function textOf(node: unknown): string {
	if (typeof node === 'string' || typeof node === 'number') return String(node);
	if (!node || typeof node !== 'object') return '';
	if (Array.isArray(node)) return node.map(textOf).join('');
	const typed = node as { children?: unknown };
	return typed.children ? textOf(typed.children) : '';
}

function findResetTokenNode(renderer: TestRenderer): TestInstance | undefined {
	return renderer.root
		.findAll((node) => typeof node.props.onClick === 'function')
		.find((node) => textOf(node.children).trim() === 'generalInformation.buttons.resetToken');
}

beforeEach(() => {
	jest.clearAllMocks();
	mockAppId = 'app-a';
	mockAppDetail = makeAppDetail('app-a');
	mockEditResults = [];
	localStore = new Map();
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: {
			getItem: (key: string) => localStore.get(key) ?? null,
			setItem: (key: string, value: string) => localStore.set(key, value),
			removeItem: (key: string) => localStore.delete(key),
			clear: () => localStore.clear(),
			key: (index: number) => Array.from(localStore.keys())[index] ?? null,
			get length() {
				return localStore.size;
			}
		}
	});
});

describe('AppGeneralInformation Shadow Bot', () => {
	function renderBot(isShadow = false) {
		mockAppDetail = { ...makeAppDetail(mockAppId), app_url: '', is_shadow: isShadow };
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GeneralInformation />);
		});

		const checkbox = () => renderer.root.findAll((node) => node.type === 'input' && node.props.type === 'checkbox')[0];
		const toggle = () => {
			const { checked, onChange } = checkbox().props;
			act(() => {
				(onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: !checked } });
			});
		};
		const clickButton = (label: string) => {
			const button = renderer.root.findAll((node) => node.type === 'button' && textOf(node.children) === label)[0];
			act(() => {
				(button.props.onClick as () => void)();
			});
		};
		const saveBar = () => renderer.root.findAll((node) => typeof node.props.onSave === 'function')[0];
		return { renderer, checkbox, toggle, clickButton, saveBar };
	}

	it('waits for confirmation and leaves the bot unchanged on cancel', () => {
		const { renderer, checkbox, toggle, clickButton, saveBar } = renderBot();
		toggle();
		expect(textOf(renderer.toJSON())).toContain('generalInformation.form.botShadowConfirmMessage');
		expect(checkbox().props.checked).toBe(false);
		expect(saveBar()).toBeUndefined();

		clickButton('createPopup.buttons.cancel');
		expect(textOf(renderer.toJSON())).not.toContain('createPopup.shadowConfirm.title');
		expect(checkbox().props.checked).toBe(false);
		expect(saveBar()).toBeUndefined();
		expect(mockDispatch).not.toHaveBeenCalled();
		act(() => renderer.unmount());
	});

	it('only saves the confirmed change when the user saves the form', async () => {
		const { renderer, checkbox, toggle, clickButton, saveBar } = renderBot();
		toggle();
		clickButton('createPopup.buttons.confirm');
		expect(checkbox().props.checked).toBe(true);
		expect(mockDispatch).not.toHaveBeenCalled();

		await act(async () => {
			await (saveBar().props.onSave as () => Promise<void>)();
		});
		expect(mockDispatch).toHaveBeenCalledWith({ appId: mockAppId, request: { is_shadow: 'true' } });
		act(() => renderer.unmount());
	});

	it('turns off without confirmation and clears the pending change when the original value is restored', () => {
		const { renderer, checkbox, toggle, clickButton, saveBar } = renderBot(true);
		toggle();
		expect(checkbox().props.checked).toBe(false);
		expect(textOf(renderer.toJSON())).not.toContain('createPopup.shadowConfirm.title');
		expect(saveBar()).toBeDefined();

		toggle();
		clickButton('createPopup.buttons.confirm');
		expect(checkbox().props.checked).toBe(true);
		expect(saveBar()).toBeUndefined();
		act(() => renderer.unmount());
	});
});

describe('AppGeneralInformation token handling', () => {
	it('shows a freshly created token once under StrictMode and not after remounting the page', () => {
		storeCreatedAppToken('created-app', 'created-secret');
		mockAppId = 'created-app';
		mockAppDetail = makeAppDetail('created-app');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<StrictMode>
					<GeneralInformation />
				</StrictMode>
			);
		});
		expect(textOf(renderer.toJSON())).toContain('created-secret');
		act(() => {
			renderer.unmount();
		});

		act(() => {
			renderer = create(
				<StrictMode>
					<GeneralInformation />
				</StrictMode>
			);
		});
		expect(textOf(renderer.toJSON())).not.toContain('created-secret');
		expect(localStore.size).toBe(0);
		act(() => {
			renderer.unmount();
		});
	});

	it('does not display legacy app tokens left in localStorage', () => {
		localStore.set('app_token_app-a', 'legacy-secret');
		localStore.set('app_token_other-app', 'other-legacy-secret');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GeneralInformation />);
		});
		const rendered = textOf(renderer.toJSON());
		expect(rendered).not.toContain('legacy-secret');
		expect(rendered).not.toContain('other-legacy-secret');
		expect(localStore.get('app_token_app-a')).toBe('legacy-secret');
		act(() => {
			renderer.unmount();
		});
	});

	it('hides the previous app token as soon as the route switches to another app', async () => {
		mockEditResults = [{ token: 'app-a-secret' }];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GeneralInformation />);
		});
		const resetNode = findResetTokenNode(renderer);
		expect(resetNode).toBeTruthy();
		await act(async () => {
			(resetNode?.props.onClick as () => void)();
			await Promise.resolve();
		});
		expect(textOf(renderer.toJSON())).toContain('app-a-secret');

		mockAppId = 'app-b';
		mockAppDetail = makeAppDetail('app-b');
		act(() => {
			renderer.update(<GeneralInformation />);
		});
		expect(textOf(renderer.toJSON())).not.toContain('app-a-secret');

		mockAppId = 'app-a';
		mockAppDetail = makeAppDetail('app-a');
		act(() => {
			renderer.update(<GeneralInformation />);
		});
		expect(textOf(renderer.toJSON())).not.toContain('app-a-secret');
		act(() => {
			renderer.unmount();
		});
	});

	it('ignores a token reset response for the previous app after navigating away', async () => {
		let resolveEditA!: (value: { token: string }) => void;
		mockDispatch
			.mockImplementationOnce(() => ({
				unwrap: () =>
					new Promise<{ token: string }>((resolve) => {
						resolveEditA = resolve;
					})
			}))
			.mockImplementationOnce(() => ({
				unwrap: () => Promise.resolve({ token: 'fresh-app-b-secret' })
			}));

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GeneralInformation />);
		});
		const resetNodeA = findResetTokenNode(renderer);
		expect(resetNodeA).toBeTruthy();
		act(() => {
			(resetNodeA?.props.onClick as () => void)();
		});

		mockAppId = 'app-b';
		mockAppDetail = makeAppDetail('app-b');
		act(() => {
			renderer.update(<GeneralInformation />);
		});
		const resetNodeB = findResetTokenNode(renderer);
		expect(resetNodeB).toBeTruthy();
		await act(async () => {
			(resetNodeB?.props.onClick as () => void)();
			await Promise.resolve();
		});
		expect(textOf(renderer.toJSON())).toContain('fresh-app-b-secret');

		await act(async () => {
			resolveEditA({ token: 'stale-app-a-secret' });
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(textOf(renderer.toJSON())).not.toContain('stale-app-a-secret');
		expect(textOf(renderer.toJSON())).toContain('fresh-app-b-secret');
		act(() => {
			renderer.unmount();
		});
	});
});
