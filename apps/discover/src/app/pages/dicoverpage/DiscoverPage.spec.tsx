import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiClanDiscover, ApiListClanDiscover } from 'mezon-js';
import type * as ReactType from 'react';
import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { DiscoverProvider, parseVerifiedOnly, requestKey, useDiscover, type DiscoverClanRequest } from '../../context/DiscoverContext';
import DiscoverPage from './DiscoverPage';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: Array<TestInstance | string>;
	findByProps: (props: Record<string, unknown>) => TestInstance;
	findAllByProps: (props: Record<string, unknown>) => TestInstance[];
	findAllByType: (type: unknown) => TestInstance[];
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockPathname = '/clans';
let mockSearch = '';
const mockSetSearchParamsSpy = jest.fn();
const mockRouterListeners = new Set<() => void>();
const mockListClanDiscover = jest.fn<(req: DiscoverClanRequest) => Promise<ApiListClanDiscover>>();
const mockDecodeListClanDiscover = jest.fn<(bytes: Uint8Array) => ApiListClanDiscover>();
let latestMockTransport: Record<string, unknown> | null = null;
const mockScrollIntoView = jest.fn();
const mockToastError = jest.fn();

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-router-dom', () => {
	const React = jest.requireActual<typeof ReactType>('react');
	const normalizeSearch = (value: URLSearchParams | Record<string, string> | string): string => {
		if (value instanceof URLSearchParams) return value.toString();
		if (typeof value === 'string') return value.startsWith('?') ? value.slice(1) : value;
		return new URLSearchParams(value).toString();
	};
	return {
		Link: ({ to, onClick, children, ...rest }: { to: string; onClick?: (e: unknown) => void; children?: ReactNode; [key: string]: unknown }) => (
			<a href={to} onClick={onClick} {...rest}>
				{children}
			</a>
		),
		NavLink: ({
			to,
			className,
			children,
			...rest
		}: {
			to: string;
			className?: string | ((args: { isActive: boolean }) => string);
			children?: ReactNode;
			[key: string]: unknown;
		}) => (
			<a href={to} className={typeof className === 'function' ? className({ isActive: mockPathname === to }) : className} {...rest}>
				{children}
			</a>
		),
		useLocation: () => ({ pathname: mockPathname, search: mockSearch ? `?${mockSearch}` : '' }),
		useSearchParams: () => {
			const [, forceRender] = React.useReducer((count: number) => count + 1, 0);
			React.useEffect(() => {
				mockRouterListeners.add(forceRender);
				return () => {
					mockRouterListeners.delete(forceRender);
				};
			}, []);
			const params = new URLSearchParams(mockSearch);
			const setSearchParams = (nextInit: URLSearchParams | Record<string, string> | string, options?: { replace?: boolean }) => {
				mockSearch = normalizeSearch(nextInit);
				mockSetSearchParamsSpy(mockSearch, options);
				mockRouterListeners.forEach((listener) => listener());
			};
			return [params, setSearchParams] as const;
		}
	};
});

jest.mock(
	'@mezon/store',
	() => ({
		parseHashtags: (raw?: string | null) =>
			raw
				? raw
						.split(',')
						.map((tag) => tag.trim().replace(/^#/, ''))
						.filter(Boolean)
				: []
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon, className }: { icon: string; className?: string }) => <span data-icon={icon} className={className} />,
		MzIcons16: { mzVerified: 'verified-16', mzExternalLink: 'ext-16' },
		MzIcons20: { mzSearch: 'search-20', mzVerified: 'verified-20', mzExternalLink: 'ext-20' },
		MzIcons24: { mzClose: 'close-24', mzMenu: 'menu-24', mzVerified: 'verified-24' },
		MzIcons32: { mzVerified: 'verified-32' }
	}),
	{ virtual: true }
);

jest.mock('react-toastify', () => ({
	toast: {
		error: (...args: unknown[]) => mockToastError(...args)
	}
}));

jest.mock('lodash', () => ({
	throttle: <T extends (...args: unknown[]) => unknown>(fn: T) => fn
}));

jest.mock('../../constants/constants', () => ({
	NAVIGATION_LINKS: { DISCOVER: { url: '/clans', label: 'Discover' } },
	MEZON_LOGO: { ON_LIGHT: 'logo-light.png', ON_DARK: 'logo-dark.png' },
	PAGINATION: { ITEMS_PER_PAGE: 24, MAX_PAGE_NUMBERS: 5, FULL_LIST_PAGE_SIZE: 50, FULL_LIST_MAX_PAGES: 10 },
	DISCOVER_LAYOUT: { CONTENT_MAX_WIDTH: '1240px', SEARCH_DEBOUNCE_MS: 280 },
	FEATURED_CLAN_ID: 'clan-featured-unverified',
	DISCOVER_HASHTAGS: ['gaming', 'technology', 'music', 'anime', 'education', 'lifestyle'],
	Z_INDEX: { HEADER: 100, MOBILE_MENU: 100, DROPDOWN: 50 }
}));

jest.mock(
	'mezon-js',
	() => ({
		Client: jest.fn().mockImplementation(() => {
			const transport: Record<string, unknown> = {
				basePath: 'https://gw.example.test',
				buildFullUrl: (base: string, path: string, params: Map<string, unknown>) => {
					const qs = Array.from(params.entries())
						.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
						.join('&');
					return qs ? `${base}${path}?${qs}` : `${base}${path}`;
				}
			};
			latestMockTransport = transport;
			return {
				transport,
				listClanDiscover: (request: DiscoverClanRequest) => mockListClanDiscover(request)
			};
		})
	}),
	{ virtual: true }
);

jest.mock(
	'mezon-js-protobuf',
	() => ({
		ListClanDiscover: {
			decode: (bytes: Uint8Array) => mockDecodeListClanDiscover(bytes)
		}
	}),
	{ virtual: true }
);

interface FakeElement {
	tagName: string;
	attributes: Record<string, string>;
	setAttribute: (name: string, value: string) => void;
	getAttribute: (name: string) => string | null;
	removeAttribute: (name: string) => void;
	remove: () => void;
}

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalFetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const originalGetComputedStyleDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle');

let fakeRobotsMeta: FakeElement | null = null;
const activeRenderers: TestRenderer[] = [];

const makeClan = (overrides: Partial<ApiClanDiscover>): ApiClanDiscover => ({
	clan_id: 'clan-1',
	clan_name: 'Clan One',
	short_url: 'clan-one',
	verified: true,
	total_members: 100,
	online_members: 10,
	description: 'Test clan description',
	...overrides
});

const getTextContent = (node: TestInstance | string): string => {
	if (typeof node === 'string') return node;
	return node.children.map((child) => getTextContent(child)).join('');
};

const flushMicrotasks = async () => {
	for (let i = 0; i < 6; i += 1) {
		await Promise.resolve();
	}
};

const mount = async (element: ReactElement): Promise<TestRenderer> => {
	let renderer!: TestRenderer;
	await act(async () => {
		renderer = create(element);
		await flushMicrotasks();
	});
	activeRenderers.push(renderer);
	return renderer;
};

const listedClans = (renderer: TestRenderer) =>
	renderer.root
		.findByProps({ id: 'explore-communities' })
		.findAllByType('ol')
		.flatMap((list) => list.findAllByType('h3'))
		.map((node) => getTextContent(node));

const findButton = (renderer: TestRenderer, label: string) =>
	renderer.root.findAllByType('button').find((button) => getTextContent(button) === label);

const pressButton = async (button?: TestInstance) => {
	await act(async () => {
		(button?.props.onClick as () => void)();
		await flushMicrotasks();
	});
};

const typeQuery = async (renderer: TestRenderer, value: string) => {
	const input = renderer.root.findByProps({ id: 'discover-search' });
	await act(async () => {
		(input.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
		await new Promise((resolve) => setTimeout(resolve, 320));
		await flushMicrotasks();
	});
};

beforeEach(() => {
	mockPathname = '/clans';
	mockSearch = '';
	mockSetSearchParamsSpy.mockClear();
	mockRouterListeners.clear();
	mockListClanDiscover.mockReset();
	mockDecodeListClanDiscover.mockReset();
	latestMockTransport = null;
	mockScrollIntoView.mockClear();
	mockToastError.mockClear();
	fakeRobotsMeta = null;

	const createFakeElement = (tagName: string): FakeElement => {
		const attributes: Record<string, string> = {};
		const element: FakeElement = {
			tagName: tagName.toUpperCase(),
			attributes,
			setAttribute: (name: string, value: string) => {
				attributes[name] = value;
			},
			getAttribute: (name: string) => (name in attributes ? attributes[name] : null),
			removeAttribute: (name: string) => {
				delete attributes[name];
			},
			remove: () => {
				if (fakeRobotsMeta === element) {
					fakeRobotsMeta = null;
				}
			}
		};
		return element;
	};

	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: {
			location: { pathname: '/clans', search: '' },
			scrollY: 0,
			addEventListener: jest.fn(),
			removeEventListener: jest.fn(),
			setTimeout: globalThis.setTimeout.bind(globalThis),
			clearTimeout: globalThis.clearTimeout.bind(globalThis)
		}
	});

	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: {
			title: '',
			body: { style: { overflow: '' } },
			head: {
				appendChild: jest.fn((node: FakeElement) => {
					if (node.getAttribute('name') === 'robots') {
						fakeRobotsMeta = node;
					}
					return node;
				})
			},
			querySelector: jest.fn((selector: string) => {
				if (selector === 'meta[name="robots"]') return fakeRobotsMeta;
				return null;
			}),
			createElement: jest.fn((tagName: string) => createFakeElement(tagName)),
			getElementById: jest.fn((id: string) => (id === 'explore-communities' ? { scrollIntoView: mockScrollIntoView } : null)),
			addEventListener: jest.fn(),
			removeEventListener: jest.fn()
		}
	});

	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: { getItem: () => null }
	});
});

afterEach(() => {
	while (activeRenderers.length > 0) {
		const renderer = activeRenderers.pop();
		act(() => {
			renderer?.unmount();
		});
	}

	const restoreGlobal = (
		key: 'window' | 'document' | 'localStorage' | 'fetch' | 'getComputedStyle',
		descriptor: PropertyDescriptor | undefined
	) => {
		if (descriptor) {
			Object.defineProperty(globalThis, key, descriptor);
		} else {
			delete (globalThis as Record<string, unknown>)[key];
		}
	};

	restoreGlobal('window', originalWindowDescriptor);
	restoreGlobal('document', originalDocumentDescriptor);
	restoreGlobal('localStorage', originalLocalStorageDescriptor);
	restoreGlobal('fetch', originalFetchDescriptor);
	restoreGlobal('getComputedStyle', originalGetComputedStyleDescriptor);
});

describe('parseVerifiedOnly', () => {
	it('defaults to true and only returns false for explicit opt-out values', () => {
		expect(parseVerifiedOnly(null)).toBe(true);
		expect(parseVerifiedOnly('')).toBe(true);
		expect(parseVerifiedOnly('1')).toBe(true);
		expect(parseVerifiedOnly('true')).toBe(true);
		expect(parseVerifiedOnly('0')).toBe(false);
		expect(parseVerifiedOnly('false')).toBe(false);
		expect(parseVerifiedOnly('FALSE')).toBe(false);
		expect(parseVerifiedOnly(' 0 ')).toBe(false);
	});
});

describe('DiscoverProvider verifiedOnly state', () => {
	it('defaults verifiedOnly to true on /clans, resets page and preserves unrelated params on toggle and clearFilters', async () => {
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [makeClan({ clan_id: 'v1', clan_name: 'Verified Alpha', verified: true })],
			page_count: 3
		});
		mockSearch = 'q=alpha&hashtags=gaming&page=2&openChat=1';

		const contextRef: { current: ReturnType<typeof useDiscover> | null } = { current: null };
		const Harness = () => {
			const ctx = useDiscover();
			useEffect(() => {
				contextRef.current = ctx;
			});
			return null;
		};

		await mount(
			<DiscoverProvider>
				<Harness />
			</DiscoverProvider>
		);

		expect(contextRef.current?.verifiedOnly).toBe(true);
		expect(mockListClanDiscover).toHaveBeenCalledWith({
			page_number: 1,
			item_per_page: 50,
			hashtags: 'gaming',
			verified: true
		});
		expect(mockListClanDiscover).toHaveBeenLastCalledWith({
			page_number: 3,
			item_per_page: 50,
			hashtags: 'gaming',
			verified: true
		});

		await act(async () => {
			contextRef.current?.handleVerifiedOnly(false);
			await flushMicrotasks();
		});
		expect(contextRef.current?.verifiedOnly).toBe(false);
		expect(mockSearch).toBe('q=alpha&hashtags=gaming&openChat=1&verified=0');
		expect(mockListClanDiscover).toHaveBeenLastCalledWith({
			page_number: 3,
			item_per_page: 50,
			hashtags: 'gaming',
			verified: false
		});

		await act(async () => {
			contextRef.current?.handleVerifiedOnly(true);
			await flushMicrotasks();
		});
		expect(contextRef.current?.verifiedOnly).toBe(true);
		expect(mockSearch).toBe('q=alpha&hashtags=gaming&openChat=1');
		expect(mockListClanDiscover).toHaveBeenLastCalledWith({
			page_number: 3,
			item_per_page: 50,
			hashtags: 'gaming',
			verified: true
		});

		await act(async () => {
			contextRef.current?.handleSortChange('largest');
			await flushMicrotasks();
		});
		expect(mockSearch).toBe('q=alpha&hashtags=gaming&openChat=1&sort=largest');

		await act(async () => {
			contextRef.current?.clearFilters({ preserveSearch: true });
			await flushMicrotasks();
		});
		expect(contextRef.current?.verifiedOnly).toBe(false);
		expect(mockSearch).toBe('q=alpha&openChat=1&verified=0');
		expect(mockSetSearchParamsSpy).toHaveBeenLastCalledWith('q=alpha&openChat=1&verified=0', { replace: true });

		await act(async () => {
			contextRef.current?.clearFilters();
			await flushMicrotasks();
		});
		expect(contextRef.current?.verifiedOnly).toBe(false);
		expect(mockSearch).toBe('openChat=1&verified=0');
		expect(mockSetSearchParamsSpy).toHaveBeenLastCalledWith('openChat=1&verified=0', { replace: true });
	});
});

describe('DiscoverPage verifiedOnly default behavior', () => {
	const sampleClans: ApiClanDiscover[] = [
		makeClan({ clan_id: 'clan-featured-unverified', clan_name: 'Featured Unverified', short_url: 'featured-unverified', verified: false }),
		makeClan({ clan_id: 'clan-verified-1', clan_name: 'Verified One', short_url: 'verified-one', verified: true }),
		makeClan({ clan_id: 'clan-verified-2', clan_name: 'Verified Two', short_url: 'verified-two', verified: true }),
		makeClan({ clan_id: 'clan-unverified-2', clan_name: 'Unverified Two', short_url: 'unverified-two', verified: false })
	];

	it('ticks verified by default, filters ClanIndex and ClanOrbit to verified clans only, skips mount scrollIntoView, and sets index,follow robots meta', async () => {
		mockListClanDiscover.mockResolvedValue({
			clan_discover: sampleClans,
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const checkboxes = renderer.root.findAllByProps({ type: 'checkbox' });
		expect(checkboxes).toHaveLength(1);
		expect(checkboxes[0].props.checked).toBe(true);

		const orbitSection = renderer.root.findByProps({ 'aria-labelledby': 'orbit-heading' });
		const orbitHrefs = orbitSection
			.findAllByType('a')
			.filter((node) => node.props['data-orbit-node'])
			.map((node) => node.props.href);
		expect(orbitHrefs).toEqual(['/clans/verified-one', '/clans/verified-two']);

		const exploreSection = renderer.root.findByProps({ id: 'explore-communities' });
		const indexHeadings = exploreSection.findAllByType('h3').map((node) => getTextContent(node));
		expect(indexHeadings).toEqual(['Verified One', 'Verified Two']);

		expect(mockScrollIntoView).not.toHaveBeenCalled();
		expect(fakeRobotsMeta?.getAttribute('content')).toBe('index,follow');
	});

	it('uses clan logos or initials for avatars in the list and orbit, even when banners are available', async () => {
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [
				makeClan({ clan_logo: 'logo.png', banner: 'banner.jpg' }),
				makeClan({ clan_id: 'clan-2', short_url: 'pixel-art', clan_name: 'Pixel Art', banner: 'art.jpg' })
			],
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const list = renderer.root.findByProps({ id: 'explore-communities' });
		const orbit = renderer.root.findByProps({ 'aria-labelledby': 'orbit-heading' });
		for (const section of [list, orbit]) {
			expect(section.findAllByType('img').map((img) => img.props.src)).toEqual(['logo.png']);
			expect(getTextContent(section)).toContain('PA');
		}
	});

	it('renders checkbox unchecked, shows verified and unverified clans, and sets noindex,follow when verified=0', async () => {
		mockSearch = 'verified=0';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: sampleClans,
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const checkboxes = renderer.root.findAllByProps({ type: 'checkbox' });
		expect(checkboxes).toHaveLength(1);
		expect(checkboxes[0].props.checked).toBe(false);

		const exploreSection = renderer.root.findByProps({ id: 'explore-communities' });
		const indexHeadings = exploreSection.findAllByType('h3').map((node) => getTextContent(node));
		expect(indexHeadings).toEqual(['Featured Unverified', 'Verified One', 'Verified Two', 'Unverified Two']);

		expect(fakeRobotsMeta?.getAttribute('content')).toBe('noindex,follow');
	});

	it('shows EmptyDiscoverState with Clear filters when no verified clans exist and recovers all clans on click', async () => {
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [
				makeClan({ clan_id: 'clan-unverified-only', clan_name: 'Unverified Only', short_url: 'unverified-only', verified: false })
			],
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const clearButton = renderer.root.findAllByType('button').find((btn) => getTextContent(btn) === 'empty.clearFilters');
		expect(clearButton).toBeTruthy();

		await act(async () => {
			(clearButton?.props.onClick as () => void)();
			await flushMicrotasks();
		});

		expect(mockSearch).toBe('verified=0');
		const exploreSection = renderer.root.findByProps({ id: 'explore-communities' });
		const indexHeadings = exploreSection.findAllByType('h3').map((node) => getTextContent(node));
		expect(indexHeadings).toEqual(['Unverified Only']);
	});

	it('toggles desktop FilterBar checkbox end-to-end and updates URL, clans, and robots meta', async () => {
		mockListClanDiscover.mockResolvedValue({
			clan_discover: sampleClans,
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const getCheckbox = () => renderer.root.findAllByProps({ type: 'checkbox' })[0];
		expect(getCheckbox().props.checked).toBe(true);

		await act(async () => {
			(getCheckbox().props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: false } });
			await flushMicrotasks();
		});

		expect(getCheckbox().props.checked).toBe(false);
		expect(mockSearch).toBe('verified=0');
		expect(fakeRobotsMeta?.getAttribute('content')).toBe('noindex,follow');
		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Featured Unverified', 'Verified One', 'Verified Two', 'Unverified Two']);

		await act(async () => {
			(getCheckbox().props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: true } });
			await flushMicrotasks();
		});

		expect(getCheckbox().props.checked).toBe(true);
		expect(mockSearch).toBe('');
		expect(fakeRobotsMeta?.getAttribute('content')).toBe('index,follow');
		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Verified One', 'Verified Two']);
	});

	it('opens mobile FilterSheet with verified checkbox checked by default and toggles verifiedOnly', async () => {
		mockListClanDiscover.mockResolvedValue({
			clan_discover: sampleClans,
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const mobileFiltersButton = renderer.root.findAllByType('button').find((btn) => getTextContent(btn).startsWith('filters.open'));
		expect(mobileFiltersButton).toBeTruthy();

		await act(async () => {
			(mobileFiltersButton?.props.onClick as () => void)();
			await flushMicrotasks();
		});

		const dialog = renderer.root.findByProps({ role: 'dialog' });
		const verifiedLabel = dialog.findAllByType('label').find((label) => getTextContent(label).includes('filters.verifiedOnly'));
		const mobileVerifiedCheckbox = verifiedLabel?.findAllByProps({ type: 'checkbox' })[0];
		expect(mobileVerifiedCheckbox?.props.checked).toBe(true);

		await act(async () => {
			(mobileVerifiedCheckbox?.props.onChange as (event: { target: { checked: boolean } }) => void)({
				target: { checked: false }
			});
			await flushMicrotasks();
		});

		expect(mockSearch).toBe('verified=0');
		const updatedMobileCheckbox = renderer.root
			.findByProps({ role: 'dialog' })
			.findAllByType('label')
			.find((label) => getTextContent(label).includes('filters.verifiedOnly'))
			?.findAllByProps({ type: 'checkbox' })[0];
		expect(updatedMobileCheckbox?.props.checked).toBe(false);
	});

	it('shows Clear filters in search empty state and preserves search query when clearing filters', async () => {
		mockSearch = 'q=unverified';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: sampleClans,
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const buttons = renderer.root.findAllByType('button');
		const clearSearchButton = buttons.find((btn) => getTextContent(btn) === 'empty.clearSearch');
		const clearFiltersButton = buttons.find((btn) => getTextContent(btn) === 'empty.clearFilters');
		expect(clearSearchButton).toBeTruthy();
		expect(clearFiltersButton).toBeTruthy();

		await act(async () => {
			(clearFiltersButton?.props.onClick as () => void)();
			await flushMicrotasks();
		});

		expect(mockSearch).toBe('q=unverified&verified=0');
		const exploreSection = renderer.root.findByProps({ id: 'explore-communities' });
		const indexHeadings = exploreSection.findAllByType('h3').map((node) => getTextContent(node));
		expect(indexHeadings).toEqual(['Unverified Two', 'Featured Unverified']);
	});

	it('keeps ClanPager rendered on page 2+ when page has zero verified clans', async () => {
		mockSearch = 'page=2';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [
				makeClan({ clan_id: 'clan-p2-unverified', clan_name: 'Page Two Unverified', short_url: 'page-two-unverified', verified: false })
			],
			page_count: 3
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const clearButton = renderer.root.findAllByType('button').find((btn) => getTextContent(btn) === 'empty.clearFilters');
		const pager = renderer.root.findByProps({ 'aria-label': 'Pagination' });
		expect(clearButton).toBeTruthy();
		expect(pager).toBeTruthy();
	});

	it('includes verified in requestKey and treats undefined as false', () => {
		const verifiedKey = requestKey({ page_number: 1, item_per_page: 24, hashtags: 'gaming', verified: true });
		const unfilteredKey = requestKey({ page_number: 1, item_per_page: 24, hashtags: 'gaming', verified: false });
		const omittedKey = requestKey({ page_number: 1, item_per_page: 24, hashtags: 'gaming' });

		expect(verifiedKey).not.toBe(unfilteredKey);
		expect(unfilteredKey).toBe(omittedKey);
	});

	it('does not deduplicate concurrent verified=true and verified=false requests and ignores stale responses', async () => {
		let resolveVerifiedTrue!: (value: ApiListClanDiscover) => void;
		const verifiedTruePromise = new Promise<ApiListClanDiscover>((resolve) => {
			resolveVerifiedTrue = resolve;
		});

		const verifiedClan = makeClan({ clan_id: 'clan-v', clan_name: 'Verified Late', short_url: 'verified-late', verified: true });
		const unverifiedClan = makeClan({ clan_id: 'clan-u', clan_name: 'Unverified Fresh', short_url: 'unverified-fresh', verified: false });

		mockListClanDiscover
			.mockImplementationOnce(() => verifiedTruePromise)
			.mockResolvedValueOnce({ clan_discover: [unverifiedClan], page_count: 1 });

		const contextRef: { current: ReturnType<typeof useDiscover> | null } = { current: null };
		const Harness = () => {
			const ctx = useDiscover();
			useEffect(() => {
				contextRef.current = ctx;
			});
			return null;
		};

		await mount(
			<DiscoverProvider>
				<Harness />
			</DiscoverProvider>
		);

		expect(mockListClanDiscover).toHaveBeenCalledTimes(1);
		expect(mockListClanDiscover).toHaveBeenNthCalledWith(1, {
			page_number: 1,
			item_per_page: 24,
			hashtags: undefined,
			verified: true
		});

		await act(async () => {
			contextRef.current?.handleVerifiedOnly(false);
			await flushMicrotasks();
		});

		expect(mockListClanDiscover).toHaveBeenCalledTimes(2);
		expect(mockListClanDiscover).toHaveBeenNthCalledWith(2, {
			page_number: 1,
			item_per_page: 24,
			hashtags: undefined,
			verified: false
		});
		expect(contextRef.current?.clans.map((clan) => clan.clan_id)).toEqual(['clan-u']);

		await act(async () => {
			resolveVerifiedTrue({ clan_discover: [verifiedClan], page_count: 1 });
			await flushMicrotasks();
		});

		expect(contextRef.current?.clans.map((clan) => clan.clan_id)).toEqual(['clan-u']);
	});

	it('forwards verified in query params and POST body in patched transport.clanDiscover while omitting it for single-clan lookups', async () => {
		mockListClanDiscover.mockResolvedValue({ clan_discover: [], page_count: 1 });

		const Harness = () => {
			useDiscover();
			return null;
		};

		await mount(
			<DiscoverProvider>
				<Harness />
			</DiscoverProvider>
		);

		const fetchMock = jest.fn(async () => ({
			ok: true,
			arrayBuffer: async () => new ArrayBuffer(0)
		}));
		Object.defineProperty(globalThis, 'fetch', {
			configurable: true,
			writable: true,
			value: fetchMock
		});
		mockDecodeListClanDiscover.mockReturnValue({ clan_discover: [], page_count: 1 });

		const transport = latestMockTransport as {
			clanDiscover: (serverKey: string, pass: string, body: Record<string, unknown>) => Promise<ApiListClanDiscover>;
		};

		await transport.clanDiscover('', '', { page_number: 1, item_per_page: 24, verified: true });
		expect(fetchMock).toHaveBeenLastCalledWith(
			'https://gw.example.test/v2/clan/discover?page_number=1&item_per_page=24&verified=true',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ page_number: 1, item_per_page: 24, verified: true })
			})
		);

		await transport.clanDiscover('', '', { page_number: 1, item_per_page: 24, verified: false });
		expect(fetchMock).toHaveBeenLastCalledWith(
			'https://gw.example.test/v2/clan/discover?page_number=1&item_per_page=24&verified=false',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ page_number: 1, item_per_page: 24, verified: false })
			})
		);

		await transport.clanDiscover('', '', { clan_id: 'clan-1' });
		expect(fetchMock).toHaveBeenLastCalledWith(
			'https://gw.example.test/v2/clan/discover?clan_id=clan-1',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ clan_id: 'clan-1' })
			})
		);
	});

	it('searches every page of clans, so a match from a later page shows on page 1 without a pager', async () => {
		mockSearch = 'q=later';
		mockListClanDiscover.mockImplementation(async (req) => {
			if (req.page_number === 2) {
				return {
					clan_discover: [
						makeClan({ clan_id: 'clan-p2', clan_name: 'Later Unverified Match', short_url: 'later-unverified', verified: false })
					],
					page_count: 3
				};
			}
			return {
				clan_discover: [
					makeClan({
						clan_id: `clan-p${req.page_number}`,
						clan_name: `Alpha Clan ${req.page_number}`,
						short_url: `alpha-clan-${req.page_number}`,
						verified: req.verified ? true : false
					})
				],
				page_count: 3
			};
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		expect(mockListClanDiscover).toHaveBeenCalledTimes(3);
		expect(mockListClanDiscover).toHaveBeenLastCalledWith({
			page_number: 3,
			item_per_page: 50,
			hashtags: undefined,
			verified: true
		});
		const clearFiltersButton = renderer.root.findAllByType('button').find((btn) => getTextContent(btn) === 'empty.clearFilters');
		expect(clearFiltersButton).toBeTruthy();

		await act(async () => {
			(clearFiltersButton?.props.onClick as () => void)();
			await flushMicrotasks();
		});

		expect(mockSearch).toBe('q=later&verified=0');
		expect(mockListClanDiscover).toHaveBeenLastCalledWith({
			page_number: 3,
			item_per_page: 50,
			hashtags: undefined,
			verified: false
		});
		const exploreSection = renderer.root.findByProps({ id: 'explore-communities' });
		expect(exploreSection.findAllByType('h3').map((node) => getTextContent(node))).toEqual(['Later Unverified Match']);
		expect(renderer.root.findAllByProps({ 'aria-label': 'Pagination' })).toHaveLength(0);
	});

	it('sorts newest across all pages and pages through the sorted list locally', async () => {
		mockSearch = 'sort=newest&verified=0';
		const pageOne = Array.from({ length: 24 }, (_, index) =>
			makeClan({ clan_id: `old-${index}`, clan_name: `Old ${index}`, short_url: `old-${index}`, create_time_seconds: 100 + index })
		);
		const pageTwo = [makeClan({ clan_id: 'fresh', clan_name: 'Fresh Clan', short_url: 'fresh', create_time_seconds: 9999 })];
		mockListClanDiscover.mockImplementation(async (req) => ({
			clan_discover: req.page_number === 1 ? pageOne : pageTwo,
			page_count: 2
		}));

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		const headings = renderer.root
			.findByProps({ id: 'explore-communities' })
			.findAllByType('h3')
			.map((node) => getTextContent(node));
		expect(headings).toHaveLength(24);
		expect(headings[0]).toBe('Fresh Clan');
		expect(headings[1]).toBe('Old 23');
		expect(renderer.root.findByProps({ 'aria-label': 'Pagination' })).toBeTruthy();
		expect(mockListClanDiscover.mock.calls.every(([req]) => req.item_per_page === 50)).toBe(true);
	});

	it('scrolls to the list once when a search starts and not again while the query changes', async () => {
		mockSearch = 'verified=0';
		mockListClanDiscover.mockResolvedValue({ clan_discover: sampleClans, page_count: 1 });
		const section = {
			top: 500,
			getBoundingClientRect: () => ({ top: section.top }),
			scrollIntoView: () => {
				section.top = 80;
				mockScrollIntoView();
			}
		};
		(document.getElementById as jest.Mock).mockImplementation((id: unknown) => (id === 'explore-communities' ? section : null));
		Object.defineProperty(globalThis, 'getComputedStyle', {
			configurable: true,
			writable: true,
			value: () => ({ scrollMarginTop: '80px' })
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		expect(mockScrollIntoView).not.toHaveBeenCalled();

		const typeQuery = async (value: string) => {
			const input = renderer.root.findByProps({ id: 'discover-search' });
			await act(async () => {
				(input.props.onChange as (event: { target: { value: string } }) => void)({ target: { value } });
				await new Promise((resolve) => setTimeout(resolve, 320));
				await flushMicrotasks();
			});
		};

		await typeQuery('ve');
		expect(mockScrollIntoView).toHaveBeenCalledTimes(1);
		await typeQuery('ver');
		await typeQuery('verified t');
		await typeQuery('v');
		await typeQuery('ve');
		expect(mockScrollIntoView).toHaveBeenCalledTimes(1);
		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Verified One', 'Verified Two', 'Featured Unverified', 'Unverified Two']);
	});

	it('clears the error after Retry when the first full-list load of a ?q= link fails', async () => {
		mockSearch = 'q=alpha&verified=0';
		mockListClanDiscover.mockRejectedValueOnce(new Error('offline'));
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [makeClan({ clan_id: 'alpha-1', clan_name: 'Alpha Found', short_url: 'alpha-found' })],
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		const retryButton = renderer.root.findAllByType('button').find((btn) => getTextContent(btn) === 'error.retry');
		expect(retryButton).toBeTruthy();

		await act(async () => {
			(retryButton?.props.onClick as () => void)();
			await flushMicrotasks();
		});

		expect(renderer.root.findAllByType('button').some((btn) => getTextContent(btn) === 'error.retry')).toBe(false);
		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Alpha Found']);
	});

	it('shows the last page of results for an old link whose page is past the results', async () => {
		mockSearch = 'q=alpha&page=2&verified=0';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [
				makeClan({ clan_id: 'alpha-1', clan_name: 'Alpha Only', short_url: 'alpha-only' }),
				makeClan({ clan_id: 'beta-1', clan_name: 'Beta', short_url: 'beta' })
			],
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);

		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Alpha Only']);
		expect(renderer.root.findAllByProps({ 'aria-label': 'Pagination' })).toHaveLength(0);
	});

	it('shows loading rows instead of the empty state while the full list loads for a search with no match on the page', async () => {
		mockSearch = 'verified=0';
		let resolveFull!: (value: ApiListClanDiscover) => void;
		mockListClanDiscover.mockImplementation((req) =>
			req.item_per_page === 50
				? new Promise<ApiListClanDiscover>((resolve) => {
						resolveFull = resolve;
					})
				: Promise.resolve({ clan_discover: sampleClans, page_count: 2 })
		);

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		const input = renderer.root.findByProps({ id: 'discover-search' });
		await act(async () => {
			(input.props.onChange as (event: { target: { value: string } }) => void)({ target: { value: 'zeta' } });
			await new Promise((resolve) => setTimeout(resolve, 320));
			await flushMicrotasks();
		});

		const section = renderer.root.findByProps({ id: 'explore-communities' });
		expect(renderer.root.findAllByType('button').some((btn) => getTextContent(btn) === 'empty.clearSearch')).toBe(false);
		expect(section.findAllByType('h3')).toHaveLength(0);
		expect(section.findAllByProps({ 'aria-hidden': true }).length).toBeGreaterThan(0);
		expect(getTextContent(renderer.root.findByProps({ id: 'explore-heading' }))).toBe('heading.matching');

		await act(async () => {
			resolveFull({
				clan_discover: [...sampleClans, makeClan({ clan_id: 'zeta', clan_name: 'Zeta Later', short_url: 'zeta' })],
				page_count: 1
			});
			await flushMicrotasks();
		});
		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Zeta Later']);
		expect(getTextContent(renderer.root.findByProps({ id: 'explore-heading' }))).toBe('heading.search');
	});

	it('does not show the previous clans under a new hashtag while Newest reloads the full list', async () => {
		mockSearch = 'sort=newest&verified=0';
		let resolveTagged!: (value: ApiListClanDiscover) => void;
		mockListClanDiscover.mockImplementation((req) =>
			req.hashtags
				? new Promise<ApiListClanDiscover>((resolve) => {
						resolveTagged = resolve;
					})
				: Promise.resolve({ clan_discover: sampleClans, page_count: 1 })
		);

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		expect(renderer.root.findByProps({ id: 'explore-communities' }).findAllByType('h3')).toHaveLength(4);

		const gamingChip = renderer.root.findAllByType('button').find((btn) => getTextContent(btn).includes('hashtags.items.gaming'));
		await act(async () => {
			(gamingChip?.props.onClick as () => void)();
			await flushMicrotasks();
		});
		expect(renderer.root.findByProps({ id: 'explore-communities' }).findAllByType('h3')).toHaveLength(0);

		await act(async () => {
			resolveTagged({ clan_discover: [makeClan({ clan_id: 'gamer', clan_name: 'Gamer Clan', short_url: 'gamer' })], page_count: 1 });
			await flushMicrotasks();
		});
		expect(
			renderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Gamer Clan']);
	});

	it('fills the clan list from the full list when a ?q= or ?sort= link is opened directly', async () => {
		mockSearch = 'sort=largest&verified=0';
		mockListClanDiscover.mockResolvedValue({ clan_discover: sampleClans, page_count: 1 });
		const contextRef: { current: ReturnType<typeof useDiscover> | null } = { current: null };
		const Harness = () => {
			const ctx = useDiscover();
			useEffect(() => {
				contextRef.current = ctx;
			});
			return null;
		};

		await mount(
			<DiscoverProvider>
				<Harness />
			</DiscoverProvider>
		);

		expect(contextRef.current?.clans.map((clan) => clan.clan_id)).toEqual(sampleClans.map((clan) => clan.clan_id));
	});

	it('shows the error screen, not the empty one, when the full list fails with page 1 shown, and Retry loads it', async () => {
		mockSearch = 'verified=0';
		let offline = true;
		mockListClanDiscover.mockImplementation(async (req) => {
			if (req.item_per_page !== 50) return { clan_discover: sampleClans, page_count: 2 };
			if (offline) throw new Error('offline');
			return { clan_discover: [...sampleClans, makeClan({ clan_id: 'zeta', clan_name: 'Zeta Later', short_url: 'zeta' })], page_count: 1 };
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		await typeQuery(renderer, 'zeta');
		expect(findButton(renderer, 'empty.clearSearch')).toBeUndefined();
		expect(findButton(renderer, 'error.retry')).toBeTruthy();

		offline = false;
		await pressButton(findButton(renderer, 'error.retry'));
		expect(findButton(renderer, 'error.retry')).toBeUndefined();
		expect(listedClans(renderer)).toEqual(['Zeta Later']);
	});

	it('loads the full list again on the next search or sort after it failed', async () => {
		mockSearch = 'verified=0';
		let offline = true;
		mockListClanDiscover.mockImplementation(async (req) => {
			if (req.item_per_page !== 50) return { clan_discover: sampleClans, page_count: 2 };
			if (offline) throw new Error('offline');
			return { clan_discover: [...sampleClans, makeClan({ clan_id: 'zeta', clan_name: 'Zeta Later', short_url: 'zeta' })], page_count: 1 };
		});
		const fullListRequests = () => mockListClanDiscover.mock.calls.filter(([req]) => req.item_per_page === 50).length;
		const contextRef: { current: ReturnType<typeof useDiscover> | null } = { current: null };
		const Harness = () => {
			const ctx = useDiscover();
			useEffect(() => {
				contextRef.current = ctx;
			});
			return <DiscoverPage />;
		};

		const renderer = await mount(
			<DiscoverProvider>
				<Harness />
			</DiscoverProvider>
		);
		await typeQuery(renderer, 'zet');
		expect(fullListRequests()).toBe(1);

		await act(async () => {
			contextRef.current?.handleSortChange('newest');
			await flushMicrotasks();
		});
		expect(fullListRequests()).toBe(2);

		offline = false;
		await typeQuery(renderer, 'zeta');
		expect(fullListRequests()).toBe(3);
		expect(listedClans(renderer)).toEqual(['Zeta Later']);

		await typeQuery(renderer, 'zeta l');
		expect(fullListRequests()).toBe(3);
	});

	it('keeps the matches of the open page and offers Retry under them when the full list fails', async () => {
		mockSearch = 'verified=0';
		let offline = true;
		mockListClanDiscover.mockImplementation(async (req) => {
			if (req.item_per_page !== 50) return { clan_discover: sampleClans, page_count: 2 };
			if (offline) throw new Error('offline');
			return {
				clan_discover: [...sampleClans, makeClan({ clan_id: 'clan-verified-3', clan_name: 'Verified Three', short_url: 'verified-three' })],
				page_count: 1
			};
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		await typeQuery(renderer, 'verified');
		expect(listedClans(renderer)).toEqual(['Verified One', 'Verified Two', 'Featured Unverified', 'Unverified Two']);
		expect(findButton(renderer, 'error.retry')).toBeTruthy();

		offline = false;
		await pressButton(findButton(renderer, 'error.retry'));
		expect(listedClans(renderer)).toEqual(['Verified One', 'Verified Two', 'Verified Three', 'Featured Unverified', 'Unverified Two']);
		expect(findButton(renderer, 'error.retry')).toBeUndefined();
	});

	it('keeps the pages of the plain list when Newest with a hashtag is cleared', async () => {
		mockSearch = 'verified=0';
		mockListClanDiscover.mockImplementation(async (req) =>
			req.hashtags
				? { clan_discover: [makeClan({ clan_id: 'gamer', clan_name: 'Gamer Clan', short_url: 'gamer' })], page_count: 1 }
				: { clan_discover: sampleClans, page_count: 3 }
		);
		const contextRef: { current: ReturnType<typeof useDiscover> | null } = { current: null };
		const Harness = () => {
			const ctx = useDiscover();
			useEffect(() => {
				contextRef.current = ctx;
			});
			return <DiscoverPage />;
		};
		const change = async (action: (context: ReturnType<typeof useDiscover>) => void) => {
			await act(async () => {
				if (contextRef.current) action(contextRef.current);
				await flushMicrotasks();
			});
		};

		const renderer = await mount(
			<DiscoverProvider>
				<Harness />
			</DiscoverProvider>
		);
		expect(renderer.root.findAllByProps({ 'aria-label': 'Pagination' })).toHaveLength(1);

		await change((context) => context.handleSortChange('newest'));
		await change((context) => context.handleToggleHashtag('gaming'));
		expect(listedClans(renderer)).toEqual(['Gamer Clan']);
		expect(renderer.root.findAllByProps({ 'aria-label': 'Pagination' })).toHaveLength(0);

		await change((context) => context.clearFilters());
		expect(mockSearch).toBe('verified=0');
		expect(renderer.root.findAllByProps({ 'aria-label': 'Pagination' })).toHaveLength(1);
		await change((context) => context.goToPage(3));
		expect(mockSearch).toBe('verified=0&page=3');
	});

	it('keeps a hashtag without clans empty when the full list of a cleared search arrives after it', async () => {
		mockSearch = 'q=zeta&verified=0';
		let resolveFull!: (value: ApiListClanDiscover) => void;
		mockListClanDiscover.mockImplementation((req) =>
			req.item_per_page === 50
				? new Promise<ApiListClanDiscover>((resolve) => {
						resolveFull = resolve;
					})
				: Promise.resolve({ clan_discover: req.hashtags ? [] : sampleClans, page_count: 1 })
		);

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		await typeQuery(renderer, '');
		await pressButton(renderer.root.findAllByType('button').find((btn) => getTextContent(btn).includes('hashtags.items.gaming')));
		expect(mockSearch).toBe('verified=0&hashtags=gaming');

		await act(async () => {
			resolveFull({
				clan_discover: [...sampleClans, makeClan({ clan_id: 'zeta', clan_name: 'Zeta Later', short_url: 'zeta' })],
				page_count: 1
			});
			await flushMicrotasks();
		});
		expect(listedClans(renderer)).toEqual([]);
		expect(findButton(renderer, 'empty.clearFilters')).toBeTruthy();

		await pressButton(findButton(renderer, 'empty.clearFilters'));
		await typeQuery(renderer, 'zeta');
		expect(listedClans(renderer)).toEqual(['Zeta Later']);
	});

	it('does not report a full list that fails after its search was cleared, and loads it on the next search', async () => {
		mockSearch = 'q=zeta&verified=0';
		let rejectFull: ((reason: Error) => void) | undefined;
		mockListClanDiscover.mockImplementation((req) => {
			if (req.item_per_page !== 50) return Promise.resolve({ clan_discover: req.hashtags ? [] : sampleClans, page_count: 1 });
			if (rejectFull) {
				return Promise.resolve({ clan_discover: [makeClan({ clan_id: 'zeta', clan_name: 'Zeta Later', short_url: 'zeta' })], page_count: 1 });
			}
			return new Promise<ApiListClanDiscover>((_, reject) => {
				rejectFull = reject;
			});
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		await typeQuery(renderer, '');
		await pressButton(renderer.root.findAllByType('button').find((btn) => getTextContent(btn).includes('hashtags.items.gaming')));

		await act(async () => {
			rejectFull?.(new Error('offline'));
			await flushMicrotasks();
		});
		expect(mockToastError).not.toHaveBeenCalled();
		expect(findButton(renderer, 'error.retry')).toBeUndefined();
		expect(findButton(renderer, 'empty.clearFilters')).toBeTruthy();

		await pressButton(findButton(renderer, 'empty.clearFilters'));
		await typeQuery(renderer, 'zeta');
		expect(listedClans(renderer)).toEqual(['Zeta Later']);
	});

	it('opens page 2 of a sorted list from a direct link, although the plain list was never loaded', async () => {
		mockSearch = 'sort=newest&verified=0';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: Array.from({ length: 25 }, (_, index) =>
				makeClan({ clan_id: `clan-${index}`, clan_name: `Clan ${index}`, short_url: `clan-${index}`, create_time_seconds: 100 + index })
			),
			page_count: 1
		});

		const renderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		await pressButton(renderer.root.findByProps({ 'aria-label': 'Next page' }));
		expect(mockSearch).toBe('sort=newest&verified=0&page=2');
		expect(listedClans(renderer)).toEqual(['Clan 0']);
	});

	it('only pins the featured clan for recommended sort and not for newest or largest', async () => {
		const newest = makeClan({
			clan_id: 'clan-newest',
			clan_name: 'Newest Clan',
			short_url: 'newest-clan',
			verified: true,
			total_members: 50,
			create_time_seconds: 3000
		});
		const largest = makeClan({
			clan_id: 'clan-largest',
			clan_name: 'Largest Clan',
			short_url: 'largest-clan',
			verified: true,
			total_members: 500,
			create_time_seconds: 2000
		});
		const featured = makeClan({
			clan_id: 'clan-featured-unverified',
			clan_name: 'Featured Old Clan',
			short_url: 'featured-old',
			verified: true,
			total_members: 200,
			create_time_seconds: 1000
		});

		mockListClanDiscover.mockResolvedValue({
			clan_discover: [newest, largest, featured],
			page_count: 1
		});

		const recommendedRenderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		expect(
			recommendedRenderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Featured Old Clan', 'Newest Clan', 'Largest Clan']);

		mockSearch = 'sort=newest';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [featured, largest, newest],
			page_count: 1
		});
		const newestRenderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		expect(
			newestRenderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Newest Clan', 'Largest Clan', 'Featured Old Clan']);

		mockSearch = 'sort=largest';
		mockListClanDiscover.mockResolvedValue({
			clan_discover: [featured, newest, largest],
			page_count: 1
		});
		const largestRenderer = await mount(
			<DiscoverProvider>
				<DiscoverPage />
			</DiscoverProvider>
		);
		expect(
			largestRenderer.root
				.findByProps({ id: 'explore-communities' })
				.findAllByType('h3')
				.map((node) => getTextContent(node))
		).toEqual(['Largest Clan', 'Featured Old Clan', 'Newest Clan']);
	});
});
