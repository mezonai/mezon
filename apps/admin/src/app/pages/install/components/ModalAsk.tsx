import type { ApiApp } from 'mezon-js';
import type { ReactNode } from 'react';
import Button from '../../../components/controls/Button';
import FooterModal from './FooterModal';
import HeaderModal from './HeaderModal';

type ModalAskProps = {
	app: ApiApp;
	username?: string;
	isBot?: boolean;
	onBack: () => void;
	onAuthorize: () => void;
	children?: ReactNode;
};

const ModalAsk = ({ app, username, isBot, onBack, onAuthorize, children }: ModalAskProps) => {
	return (
		<>
			<div className="space-y-5 p-5 sm:p-6">
				<HeaderModal
					name={app?.appname}
					logo={app?.applogo}
					description={`This external ${isBot ? 'bot' : 'app'} wants to access your Mezon account.`}
					username={username}
				/>
				{children && <div className="space-y-4 border-t border-borderLightTabs pt-5 dark:border-borderClan">{children}</div>}
				<FooterModal createdAt={app?.create_time_seconds} />
			</div>
			<footer className="flex items-center justify-end gap-5 rounded-b-lg border-t border-borderLightTabs bg-bgLightMode px-5 py-4 text-sm font-medium dark:border-borderDivider dark:bg-bgSecondary sm:px-6">
				<button type="button" onClick={onBack} className="py-2 hover:underline">
					Back
				</button>
				<Button onClick={onAuthorize} className="min-w-28">
					Authorize
				</Button>
			</footer>
		</>
	);
};

export default ModalAsk;
