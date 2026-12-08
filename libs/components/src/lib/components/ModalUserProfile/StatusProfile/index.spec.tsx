import { describe, expect, it, jest } from '@jest/globals';
import type { ComponentProps, ReactElement } from 'react';
import ItemModal from '../../ClanHeader/ItemModal';
import StatusProfile from './index';

const { create } = jest.requireActual<{
	create: (element: ReactElement) => {
		root: { findByType: (type: typeof ItemModal) => { props: ComponentProps<typeof ItemModal> } };
		update: (element: ReactElement) => void;
		unmount: () => void;
	};
}>('react-test-renderer');

let mockUserProfile: { pro_plan?: boolean; user?: { pro_plan: boolean } };
const mockOpenBenefits = jest.fn();

jest.mock('@mezon/core', () => ({ useAuth: () => ({ userProfile: mockUserProfile }), useMemberStatus: () => ({}) }), { virtual: true });
jest.mock('@mezon/store', () => ({ useAppDispatch: () => jest.fn(), useWallet: () => ({}) }), { virtual: true });
jest.mock('@mezon/ui', () => ({ Menu: () => null, MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({ CURRENCY: {}, EUserStatus: { ONLINE: 'online' }, formatBalanceToString: String, generateE2eId: String, useAppLayout: () => ({}) }),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [mockOpenBenefits, jest.fn()] }));
jest.mock('../../../components', () => ({ ButtonCopy: () => null }));
jest.mock('../../BenefitModal', () => () => null);
jest.mock('../../TransactionHistory', () => () => null);
jest.mock('./ItemStatus', () => () => null);
jest.mock('./ItemStatusUpdate', () => () => null);

const profile = () => <StatusProfile userById={null} modalRef={{ current: false }} onClose={jest.fn()} />;

describe('User Pro profile menu', () => {
	it.each([{ pro_plan: true }, { user: { pro_plan: true } }])('replaces the upgrade action when Pro becomes active (%o)', (active) => {
		mockUserProfile = { pro_plan: false };
		const rendered = create(profile());
		const item = () => rendered.root.findByType(ItemModal).props;
		expect(item().children).toBe('statusProfile.userProPlan.enable');
		expect(item().disabled).toBe(false);
		expect(item().onClick).toBe(mockOpenBenefits);

		mockUserProfile = active;
		rendered.update(profile());
		expect(item().children).toBe('statusProfile.userProPlan.active');
		expect(item().disabled).toBe(true);
		expect(item().onClick).toBeUndefined();
		rendered.unmount();
	});
});
