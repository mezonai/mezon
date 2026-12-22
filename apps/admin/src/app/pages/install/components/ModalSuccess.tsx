import { useAppNavigation } from '@mezon/core';
import { MezonIcon, MzIcons24 } from '@mezon/ui';
import Button from '../../../components/controls/Button';
import type { TypeSelectClan } from './types';

type ModalSuccessProps = {
	name?: string;
	isModalTry?: boolean;
	clan?: TypeSelectClan;
};

const ModalSuccess = ({ name, clan }: ModalSuccessProps) => {
	const { toChannelPage, toClanPage } = useAppNavigation();

	const handleNavigate = () => {
		if (clan?.clanId) {
			const targetPath = clan.channelId ? toChannelPage(clan.channelId, clan.clanId) : toClanPage(clan.clanId);
			window.location.href = `${process.env.NX_CHAT_APP_REDIRECT_URI}${targetPath}`;
		}
	};

	return (
		<div className="p-6 text-center">
			<div className="mx-auto flex size-12 items-center justify-center rounded-full bg-colorSuccess text-white">
				<MezonIcon icon={MzIcons24.mzCheck} />
			</div>
			<h1 className="mt-4 text-xl font-semibold">Success!</h1>
			<p className="mt-2 break-words text-sm text-textSecondary800 dark:text-textSecondary">
				<span className="font-medium text-textPrimaryLight dark:text-white">{name}</span> has been authorized
				{clan?.clanName && (
					<>
						{' '}
						and added to <span className="font-medium text-textPrimaryLight dark:text-white">{clan.clanName}</span>
					</>
				)}
				.
			</p>
			{clan?.clanId && (
				<Button onClick={handleNavigate} className="mt-6 w-full font-medium">
					<span className="block truncate">Go to {clan.clanName || 'clan'}</span>
				</Button>
			)}
			<p className="mt-4 text-sm text-textSecondary800 dark:text-textSecondary">You can now close this tab.</p>
		</div>
	);
};

export default ModalSuccess;
