import { expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import RemoveFriendModal from '../components/RemoveFriendModal';
import type { RemoveFriendPayload } from './useRemoveFriendModal';
import { useRemoveFriendModal } from './useRemoveFriendModal';

type TestNode = { props: { onConfirm: () => void } };
type TestRenderer = { root: { findAllByType: (type: unknown) => TestNode[] }; unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockShown: () => ReactElement | null = () => null;

jest.mock('../components/RemoveFriendModal', () => ({ __esModule: true, default: () => null }));
jest.mock('react-modal-hook', () => {
	const { useState } = jest.requireActual<typeof import('react')>('react');
	return {
		useModal: (render: () => ReactElement | null) => {
			const [shown, setShown] = useState(false);
			mockShown = shown ? render : () => null;
			return [() => setShown(true), () => setShown(false)];
		}
	};
});

const cancel = (friend: RemoveFriendPayload) => {
	const onRemove = jest.fn();
	let open: (payload?: RemoveFriendPayload) => void = () => undefined;
	const Row = () => {
		open = useRemoveFriendModal(onRemove).openRemoveFriendModal;
		return mockShown();
	};
	let row!: TestRenderer;
	act(() => {
		row = create(<Row />);
	});
	act(() => open(friend));
	const [modal] = row.root.findAllByType(RemoveFriendModal);
	act(() => modal?.props.onConfirm());
	expect(row.root.findAllByType(RemoveFriendModal)).toHaveLength(0);
	row.unmount();
	return onRemove;
};

it('cancels the request to a hidden user, who has no username', () => {
	expect(cancel({ id: '42', username: '', displayName: 'Hidden user' }).mock.calls).toEqual([['', '42']]);
});

it('still passes the username of a user who is shown', () => {
	expect(cancel({ id: '42', username: 'bichtest' }).mock.calls).toEqual([['bichtest', '42']]);
});

it('does not open without an id', () => {
	expect(cancel({ username: 'bichtest' }).mock.calls).toEqual([]);
});
