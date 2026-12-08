import { describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { createRef } from 'react';
import ModalPanel from './ModalPanel';

type ButtonElement = {
	type: string;
	props: {
		disabled?: boolean;
		onClick?: () => void;
	};
	findAllByType: (type: string) => Array<{ props: { children?: unknown } }>;
};

type RenderResult = {
	root: { findAllByType: (type: string) => ButtonElement[] };
	unmount: () => void;
};

const { create } = jest.requireActual<{
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

jest.mock(
	'@mezon/core',
	() => ({
		useEscapeKeyClose: jest.fn(),
		useMarkAsRead: () => ({ handleMarkAsReadClan: jest.fn(), statusMarkAsReadClan: 'idle' }),
		useOnClickOutside: jest.fn(),
		usePermissionChecker: () => [false]
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		selectCurrentClanId: () => 'clan-1'
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: {
			mzFolderAdd: 'folderAdd',
			mzMarkRead: 'markRead',
			mzUserPlus: 'userPlus',
			mzSettings: 'settings',
			mzBell: 'bell',
			mzLeave: 'leave'
		},
		MzIcons24: {
			mzProFill: 'proFill'
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: { manageClan: 'manageClan' },
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: () => unknown) => selector()
}));

const renderModalPanel = (isClanPro: boolean, handleShowClanBenefits = jest.fn()) =>
	create(
		<ModalPanel
			handleShowCreateCategory={jest.fn()}
			handleShowClanBenefits={handleShowClanBenefits}
			showClanBenefits
			isClanPro={isClanPro}
			handleShowInviteClanModal={jest.fn()}
			handleShowServerSettings={jest.fn()}
			handleShowNotificationSetting={jest.fn()}
			toggleShowEmptyCategory={jest.fn()}
			toggleLeaveClanPopup={jest.fn()}
			isShowEmptyCategory={false}
			isClanOwner
			setIsShowModalPanelClan={jest.fn()}
			rootRef={createRef<HTMLDivElement>()}
		/>
	);

const getTextLabels = (rendered: RenderResult) =>
	rendered.root.findAllByType('li').map((li) => (li as unknown as { props: { children?: unknown } }).props.children);

const findButtonByLabel = (rendered: RenderResult, label: string) =>
	rendered.root.findAllByType('button').find((button) => button.findAllByType('li').some((li) => li.props.children === label));

describe('ClanHeader ModalPanel Clan Pro item', () => {
	it('shows locked clanIsPro label when clan is already Pro', () => {
		const handleShowClanBenefits = jest.fn();
		const r = renderModalPanel(true, handleShowClanBenefits);
		const labels = getTextLabels(r);
		expect(labels).toContain('modalPanel.clanIsPro');
		expect(labels).not.toContain('modalPanel.clanBenefits');
		const proButton = findButtonByLabel(r, 'modalPanel.clanIsPro');
		expect(proButton).toBeDefined();
		expect(proButton?.props.disabled).toBe(true);
		expect(proButton?.props.onClick).toBeUndefined();
		r.unmount();
	});

	it('shows clickable clanBenefits label when clan is not Pro', () => {
		const handleShowClanBenefits = jest.fn();
		const r = renderModalPanel(false, handleShowClanBenefits);
		const labels = getTextLabels(r);
		expect(labels).toContain('modalPanel.clanBenefits');
		expect(labels).not.toContain('modalPanel.clanIsPro');
		const proButton = findButtonByLabel(r, 'modalPanel.clanBenefits');
		expect(proButton).toBeDefined();
		expect(proButton?.props.disabled).toBe(false);
		proButton?.props.onClick?.();
		expect(handleShowClanBenefits).toHaveBeenCalledTimes(1);
		r.unmount();
	});
});
