import { fireEvent, render, screen } from '@testing-library/react';

let mockApplicationId = '123';
let mockModalType = 'bot';

jest.mock('@mezon/assets', () => ({}), { virtual: true });
jest.mock('@mezon/core', () => ({}), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {} }), { virtual: true });
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock(
	'@mezon/store',
	() => {
		const dispatch = jest.fn();
		return {
			useAppDispatch: () => dispatch,
			useAppSelector: (selector: () => unknown) => selector(),
			getApplicationDetail: jest.fn(),
			fetchClans: jest.fn(),
			categoriesActions: { fetchCategories: jest.fn() },
			selectAppDetail: () => ({ appname: 'Team Calendar' }),
			selectAllAccount: () => ({ user: { username: 'mezon-user' } }),
			selectAllClans: () => [{ id: '1', clan_name: 'My Clan' }],
			selectAllCategories: () => [{ id: '2', category_name: 'General' }],
			selectChannelsByClanId: () => []
		};
	},
	{ virtual: true }
);
jest.mock(
	'react-router-dom',
	() => ({
		useParams: () => ({ applicationId: mockApplicationId, modalType: mockModalType }),
		useLoaderData: () => ({ isLogin: true })
	}),
	{ virtual: true }
);

const renderInstall = async (applicationId: string, modalType = 'bot') => {
	mockApplicationId = applicationId;
	mockModalType = modalType;
	Object.defineProperty(window, 'location', { value: { origin: 'https://mezon.ai', href: '' }, configurable: true });
	Object.defineProperty(window, 'matchMedia', {
		value: () => ({ matches: false, addEventListener: jest.fn(), addListener: jest.fn() }),
		configurable: true
	});
	Object.defineProperty(window.navigator, 'userAgent', { value: 'Android 14', configurable: true });
	const { TextDecoder, TextEncoder } = jest.requireActual('node:util');
	Object.assign(globalThis, { TextDecoder, TextEncoder });

	const { AppearanceProvider } = await import('../../context/AppearanceContext');
	const { default: Install } = await import('./index');
	render(
		<AppearanceProvider>
			<Install />
		</AppearanceProvider>
	);
};

describe('Install', () => {
	jest.setTimeout(60000);

	it('opens the app with a numeric application id unchanged', async () => {
		await renderInstall('123');
		expect(window.location.href).toBe('mezon.ai://bot/install/123');
	});

	it('keeps reserved characters inside the application id', async () => {
		await renderInstall('1/../login/2?x#y');
		expect(window.location.href).toBe('mezon.ai://bot/install/1%2F..%2Flogin%2F2%3Fx%23y');
	});

	it('shows one app name and only asks for a clan when adding a bot', async () => {
		await renderInstall('123');
		fireEvent.click(screen.getByRole('button', { name: 'Add to clan' }));
		expect(screen.getByText('Team Calendar').tagName).toBe('H1');
		expect(screen.getByRole('combobox', { name: 'Clan' })).toBeTruthy();
		expect(screen.queryByRole('textbox')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Authorize' }));
		expect(screen.getByRole('alert').textContent).toBe('Please select a clan.');
		fireEvent.click(screen.getByRole('button', { name: 'Back' }));
		expect(screen.getByRole('button', { name: 'Add to clan' })).toBeTruthy();
	});

	it('reveals the category after selecting a clan for an app', async () => {
		await renderInstall('123', 'app');
		fireEvent.click(screen.getByRole('button', { name: 'Add to clan' }));
		expect(screen.getByRole('textbox', { name: 'Channel name' }).getAttribute('placeholder')).toBe('Team Calendar');
		expect(screen.queryByRole('combobox', { name: 'Category' })).toBeNull();
		fireEvent.keyDown(screen.getByRole('combobox', { name: 'Clan' }), { key: 'ArrowDown' });
		fireEvent.click(screen.getByRole('option', { name: 'My Clan' }));
		expect(screen.getByRole('combobox', { name: 'Category' })).toBeTruthy();
	});
});
