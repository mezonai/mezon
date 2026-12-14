import { IMessage } from '@mezon/utils';

export type MessageProps = {
	message: IMessage;
};

function Message({ message }: MessageProps) {
	return (
		<div className="py-0.5 pr-16 pl-4 leading-[22px] bg-item-hover">
			<p className="pl-14 text-theme-message">{message.content?.t}</p>
		</div>
	);
}

export default Message;
