import { describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ClanBadgeChip } from './ClanBadgeChip';

type NodeInstance = { type: string; props: Record<string, unknown>; children: unknown[] };
type TestRenderer = {
	root: {
		findAllByType: (type: string) => NodeInstance[];
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { create } = jest.requireActual<{
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock(
	'@mezon/utils',
	() => {
		const badgeIcons = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanBadgeIcons');
		return { ...badgeIcons };
	},
	{ virtual: true }
);

describe('ClanBadgeChip', () => {
	it('renders null when badge or badge name is missing or empty', () => {
		const missing = create(<ClanBadgeChip />);
		expect(missing.toJSON()).toBeNull();
		missing.unmount();

		const nullBadge = create(<ClanBadgeChip badge={null} />);
		expect(nullBadge.toJSON()).toBeNull();
		nullBadge.unmount();

		const empty = create(<ClanBadgeChip badge={{ name: '', icon: 8, color: 1 }} />);
		expect(empty.toJSON()).toBeNull();
		empty.unmount();
	});

	it('renders flat chip with 11px masked icon, 10px bold name, 160px max width, ellipsis, and catalog colors', () => {
		const renderer = create(<ClanBadgeChip badge={{ name: 'NCC-rẻ', icon: 8, color: 1 }} className="ml-1" />);
		const spans = renderer.root.findAllByType('span');
		const root = spans[0];
		expect(root.props.title).toBe('NCC-rẻ');
		expect(root.props['aria-label']).toBe('NCC-rẻ');
		expect(String(root.props.className)).toContain('h-[16px]');
		expect(String(root.props.className)).toContain('px-[4px]');
		expect(String(root.props.className)).toContain('gap-[3px]');
		expect(String(root.props.className)).toContain('rounded-[4px]');
		expect(String(root.props.className)).toContain('max-w-[160px]');
		expect(String(root.props.className)).toContain('text-[10px]');
		expect(String(root.props.className)).toContain('font-bold');
		expect(String(root.props.className)).toContain('ml-1');
		expect(root.props.style).toEqual({
			backgroundColor: '#1B1B20',
			color: '#FF6B6B',
			borderColor: '#4A262B'
		});

		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		const iconSpan = spans[1];
		expect(String(iconSpan.props.className)).toContain('w-[11px]');
		expect(String(iconSpan.props.className)).toContain('h-[11px]');
		expect(iconSpan.props.style).toMatchObject({
			backgroundColor: 'currentColor',
			mask: 'url("/assets/images/clan-badges/lightning.svg") center / contain no-repeat',
			WebkitMask: 'url("/assets/images/clan-badges/lightning.svg") center / contain no-repeat'
		});

		expect(String(spans[2].props.className)).toContain('truncate');
		expect(String(spans[2].props.className)).toContain('leading-[14px]');
		expect(spans[2].children).toEqual(['NCC-rẻ']);
		renderer.unmount();
	});

	it('uses neutral theme classes when color is 0, undefined, or unknown and omits icon span when icon is absent', () => {
		for (const color of [0, undefined, 99, -1]) {
			const renderer = create(<ClanBadgeChip badge={{ name: 'KOMU', icon: 0, color }} />);
			const spans = renderer.root.findAllByType('span');
			expect(spans).toHaveLength(2);
			expect(String(spans[0].props.className)).toContain('bg-item-theme');
			expect(String(spans[0].props.className)).toContain('text-theme-primary-active');
			expect(spans[0].props.style).toBeUndefined();
			expect(spans[1].children).toEqual(['KOMU']);
			expect(renderer.root.findAllByType('img')).toHaveLength(0);
			renderer.unmount();
		}
	});

	it('renders name as plain text without HTML interpretation', () => {
		const renderer = create(<ClanBadgeChip badge={{ name: '<img src=x>', icon: 0, color: 2 }} />);
		const spans = renderer.root.findAllByType('span');
		expect(spans[1].children).toEqual(['<img src=x>']);
		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		renderer.unmount();
	});
});
